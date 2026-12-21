# @zjarlin/ui-kit

通用 UI 的装配壳。这里只提供 Element Plus 与通用宿主端口的编译期装配，以及宿主共用的全局类型声明；组件像素、组件交互、主题令牌和领域能力都在各自功能包。

## 功能包

| 包 | 责任 |
| --- | --- |
| [`@zjarlin/ui-ports`](../infra-ui/ui-ports/README.md) | 消息、权限、存储、视口、图标端口与通用上传契约；注册对应编译期插件 |
| [`@zjarlin/ui-foundation`](../components/ui-foundation/README.md) | 纯函数、通用类型、Vue 辅助与可见性轮询 |
| [`@zjarlin/ui-theme`](../infra-ui/ui-theme/README.md) | 设计令牌、Element Plus 变量覆盖与页面样式聚合 |
| [`@zjarlin/ui-icon`](../components/ui-icon/README.md) | `Icon` 与 `IconSelect` |
| [`@zjarlin/ui-overlay`](../components/ui-overlay/README.md) | `Dialog`、`Drawer`、`Tooltip`、右键菜单、回到顶部、品牌标识与按钮 |
| [`@zjarlin/ui-data-view`](../infra-ui/ui-data-view/README.md) | 表格、分页、描述列表、二维码、图片预览与错误页 |
| [`@zjarlin/ui-form-kit`](../infra-ui/ui-form-kit/README.md) | 声明式表单、表单弹窗、搜索栏、密码强度与树级联 |
| [`@zjarlin/ui-uploader`](../components/ui-uploader/README.md) | 文件、单图、多图上传、上传门面与裁剪器 |
| [`@zjarlin/ui-editor`](../components/ui-editor/README.md) | wangEditor 富文本编辑器 |
| [`@zjarlin/ui-map-picker`](../components/ui-map-picker/README.md) | 高德地图选点 |
| [`@zjarlin/ui-compose`](../components/ui-compose/README.md) | 权限门、内容外壳、卡片矩阵、详情面板注册表与全局组件安装 |
| [`@zjarlin/navigation`](../infra-ui/navigation/README.md) | 导航领域模型、路由规格与菜单展示控件 |
| [`@zjarlin/layout`](../infra-ui/layout/README.md) | 布局扩展契约（token）；壳实现已合入 std-studio 底座 |

## 入口

```ts
import '@zjarlin/ui-theme/theme.css'
import '@zjarlin/ui-kit/di'
```

`./di` 是副作用入口：汇总 `@zjarlin/ui-ports/di` 的存储、视口与图标渲染插件，并安装 Element Plus。应用生命周期由 `@zjarlin/cordis-ext` 的 `runApplication()` 统一执行，宿主入口只写一次 `void runApplication()`。请求、账号、导航和系统服务由各自功能包装配。

## 全局类型

`frontend/types/` 只放由宿主统一 `include` 的声明增强：

- `auto-imports.d.ts`：自动导入的 Vue、路由、消息与 i18n 符号。
- `global.d.ts`：`Nullable`、`Recordable`、`PageParam` 与模板全局组件。
- `router-meta.d.ts`：宿主实际读取的路由 `meta` 字段。
- `vue-shims.d.ts`：`virtual:page-catalog` 与普通 `tsc` 下 `.vue`（含页面包）的兜底声明；`vue-tsc` 解析到真实 SFC 时不会覆盖真实类型。

组件实现不再从这里转发。新代码按功能包公开入口导入，禁止恢复 `@ui-kit/components/*`、`ui-kit/page-components`、`ui-kit/shared/*` 或 `ui-kit/host/*`。
