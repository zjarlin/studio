# 文件管理页面包

包名 `@zjarlin/system-file-ui`：文件记录（上传/下载/预签名地址）与存储配置两个页面。

## 页面

| 页面 | 组件路径 | 后端 component |
| --- | --- | --- |
| 文件管理（列表页） | [frontend/views/infra/file/index.vue](frontend/views/infra/file/index.vue) | `infra/file/index` |
| 文件表单（上传/编辑弹窗） | [frontend/views/infra/file/FileForm.vue](frontend/views/infra/file/FileForm.vue) | 无（由列表页引用） |
| 文件配置（列表页） | [frontend/views/infra/file-config/index.vue](frontend/views/infra/file-config/index.vue) | `infra/file-config/index` |
| 文件配置表单（新增/编辑弹窗） | [frontend/views/infra/file-config/FileConfigForm.vue](frontend/views/infra/file-config/FileConfigForm.vue) | 无（由列表页引用） |

- `InfraFile` 支持按文件路径筛选、上传、删除单条与批量删除。预览和下载使用文件记录返回的内容地址，不把文件内容塞进页面内存。
- 「复制链接」复制的是**绝对地址**（`absoluteApiFileUrl()`），不是页内用的相对路径；写入剪贴板走
  `copyTextToClipboard()`，`navigator.clipboard` 不可用时兜到 `execCommand`，两条都失败才提示
  「请手动复制」。两个理由（复制出去要能直接打开 / 内网 http 是非安全上下文）见
  [frontend/file/file-path.ts](frontend/file/file-path.ts) 与
  [frontend/file/clipboard.ts](frontend/file/clipboard.ts) 的文件头，回归用例在
  [tests/copy-link.test.mjs](tests/copy-link.test.mjs)。
- `InfraFileConfig` 是本包**唯一有争议的页面**：接口为 `GET /infra/file-config/page` 等，
  但后端没有 `infra/file-config` 控制器，点进去必然 404。
  应用侧已在 `V20261105_120000__disable_file_config_menu.sql` 停用其菜单；
  对象存储实际由配置项 `app.objectStorage.type`（local / minio / pg）选定，平台没有多存储热切换模型。

## 入口与依赖

[pages.ts](pages.ts)：

```ts
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
```

页面通过 `useService` 读取 [共享契约](shared/index.ts)：`FileLibraryService` 管文件列表、删除和目录上传，`FileConfigService` 管存储配置。通用上传控件单独消费 `@zjarlin/ui-kit/shared/upload` 的 `UploadFileApi`，无需依赖管理页面。

本包的 [`./di` 入口](shared/api.ts) 注册这三个实现；由宿主依赖发现装载，每个实现使用所在容器的 `HOST_REQUEST_CLIENT`。`/infra/file/*` 和 `/infra/file-config/*` 不暴露给页面；单文件和目录上传均发送 multipart 表单。

## 装配方式

由后端菜单 `component` 解析到本包页面；宿主只安装依赖，不写第二份路由表，
`InfraFileForm` / `InfraFileConfigForm` 是页面私有弹窗，不进 `pages` 的菜单锚点。

后端半边（`/infra/file` 的 8 条旧协议 + 两个服务）走两个出口：

| 出口 | 谁用 | 装的是什么 |
| --- | --- | --- |
| `./controllers` | 宿主 `bundle:controllers` 的副作用 import | `StoredFileController`（`@Single(ApiController)`） |
| `./backend` | 想按名字取服务的调用方与用例 | `FileApplicationServiceImpl` / `PlatformFileStorageServiceImpl` / 参数与归一函数 |

`./backend` 与 `system-user` / `system-post` / `system-foundation` / `system-tenant` 同形
（这几个包一直都有，本包先前漏了）。宿主 `scripts/bundle-controllers.ts` **只看
`./controllers`**，所以补这个出口不会改变 Controller 清单。

## 验证

```bash
# 包内（快循环）：sql.js + 手写 DDL 夹具，验判据
cd studio/packages/system/system-file && bun test tests        # 130 pass / 0 fail
cd studio && tsc --noEmit -p packages/system/system-file/tsconfig.json

# 宿主（接线 + 真方言）：八条协议的 HTTP 回路，以及**真 PostgreSQL** 上的对拍
cd backend-ts
bun test tests/contracts/file.test.ts                          # 接线：信封 / 两条字节通道 / HEAD
bun test tests/database/file-postgres.test.ts                  # 方言：真迁移链建库，20 pass
```

方言对拍的**表结构来自迁移链**（`MIGRATION_BUNDLES.postgres` 跑完 422 条），`Db` 由
`registerGrmModels()` 装配 —— 与 `createApp()` 同一份实体与命名，不是第二份手写 DDL。
为什么放在宿主侧、以及 PG 与 sql.js 夹具的九处差异，见
`docs/features/ts-backend-migration/migration-ledger.md` 的「之五」。
