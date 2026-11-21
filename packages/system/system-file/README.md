# 文件管理页面包

包名 `@zjarlin/system-file-ui`：文件记录（上传/下载/预签名地址）与存储配置两个页面。

## 页面

| 页面 | 组件路径 | 后端 component |
| --- | --- | --- |
| 文件管理（列表页） | [frontend/views/infra/file/index.vue](frontend/views/infra/file/index.vue) | `infra/file/index` |
| 文件表单（上传/编辑弹窗） | [frontend/views/infra/file/FileForm.vue](frontend/views/infra/file/FileForm.vue) | 无（由列表页引用） |
| 文件配置（列表页） | [frontend/views/infra/fileConfig/index.vue](frontend/views/infra/fileConfig/index.vue) | `infra/fileConfig/index` |
| 文件配置表单（新增/编辑弹窗） | [frontend/views/infra/fileConfig/FileConfigForm.vue](frontend/views/infra/fileConfig/FileConfigForm.vue) | 无（由列表页引用） |

- `InfraFile` 支持按文件路径筛选、上传（`upload`/`upload-folder`）、删除单条与批量删除，
  下载走 `presigned-url` + `/infra/file/download`，不把文件内容塞进页面内存。
- `InfraFileConfig` 是本包**唯一有争议的页面**：接口为 `GET /infra/file-config/page` 等，
  但后端没有 `infra/file-config` 控制器，点进去必然 404。
  应用侧已在 `V20261105_120000__disable_file_config_menu.sql` 停用其菜单；
  对象存储实际由配置项 `app.objectStorage.type`（local / minio / pg）选定，平台没有多存储热切换模型。

## 入口与依赖

[pages.ts](pages.ts)：

```ts
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
```

`peerDependencies`：`vue@^3.5`、`element-plus@^2.9`、`@ui-kit/system-services`、`@zjarlin/ui-kit`
（`@ui-kit/host` 的 `useMessage`，`@ui-kit/utils/file-path`，`@ui-kit/utils/format-time`）。

接口按子路径引入：`@ui-kit/system-services/infra/file`（`/infra/file/*`）、
`@ui-kit/system-services/infra/fileConfig`（`/infra/file-config/*`）。
后端 `studio/lib/system/file` 的 `StoredFileController.routeKey = "/infra/file"`。

## 装配方式

由后端菜单 `component` 解析到本包页面；宿主只安装依赖，不写第二份路由表，
`InfraFileForm` / `InfraFileConfigForm` 是页面私有弹窗，不进 `pages` 的菜单锚点。

## 验证

```bash
cd ui && npm run typecheck
```

本仓构建与测试在 182 TeamCity 执行，本机不做构建。
