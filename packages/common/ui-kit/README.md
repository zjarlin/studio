# ui-kit

跨应用复用的基础 UI、类型与宿主端口层，**唯一实现**在 `studio/packages/common/ui-kit`。
应用壳与 CLI 模板都只消费本包，不再各自维护 `src/components/` 副本。

## 命名与二次封装

本包只放与业务数据源无关的通用组件。组件名描述能力，不描述数据来源：`OptionSelect`（选项下拉）、`TagList` / `EnumTag`（标签列表），而不是 `DictSelect`、`DictTag`。业务特化接口（字典、用户、部门、租户等）必须放在 `system` / `biz` / 功能包，以薄包装复用本包组件，并按 [`vue-component-convention.md`](../../vue-component-convention.md) 的 `h(Generic, mergeProps(useAttrs(), derived), useSlots())` 格式透传 attrs 与 slots。

存量 `DictSelect`、`DictTag` 是历史特化名，当前保留兼容导出；新增代码不得再在 `common` 层引入业务名，触碰这两个组件时按规范拆为 `OptionSelect` / `TagList` + 业务层包装，不保留第二套实现。

## 组件

| 组件 | 入口 | 说明 |
|---|---|---|
| [`Auth`](./frontend/components/Auth/README.md) | `@zjarlin/ui-kit/components/Auth` | 权限门，不满足时**不创建**插槽内容 |
| [`Backtop`](./frontend/components/Backtop/README.md) | `@zjarlin/ui-kit/components/Backtop` | 回到顶部（绑定应用壳滚动容器） |
| [`BrandIcon`](./frontend/components/BrandIcon/README.md) | `@zjarlin/ui-kit/components/BrandIcon` | 品牌标识；候选图全失败时回落占位图标 |
| [`CardMatrix`](./frontend/components/CardMatrix/README.md) | `@zjarlin/ui-kit/components/CardMatrix` | 自适应集合矩阵，渲染交给作用域插槽 |
| [`ContentCard`](./frontend/components/ContentCard/README.md) | `@zjarlin/ui-kit/components/ContentCard` | 统一卡片外壳：预览 / 正文 / 操作栏 |
| [`ContentWrap`](./frontend/components/ContentWrap/README.md) | `@zjarlin/ui-kit/components/ContentWrap` | 内容卡片 |
| [`ContextMenu`](./frontend/components/ContextMenu/README.md) | `@ui-kit/components/ContextMenu` | 指针处的右键菜单：夹边定位、Esc 关闭、命令键回传 |
| [`Cropper`](./frontend/components/Cropper/README.md) | `@ui-kit/components/Cropper` | `CropperImage`/`CropperAvatar` 头像裁剪与上传 |
| [`Descriptions`](./frontend/components/Descriptions/README.md) | `@ui-kit/components/Descriptions` | 描述列表；按宿主移动端状态切换纵向排版 |
| [`DetailWorkspacePanel`](./frontend/components/DetailWorkspacePanel/README.md) | `@zjarlin/ui-kit/components/DetailWorkspacePanel` | 详情面板注册表；按 `componentKey` 解析面板 |
| [`Dialog`](./frontend/components/Dialog/README.md) | `@zjarlin/ui-kit/components/Dialog` | 受控弹窗 |
| [`DictTag`](./frontend/components/DictTag/README.md) | `@zjarlin/ui-kit/components/DictTag` | 字典标签（历史特化名，迁移中；通用目标 `TagList` / `EnumTag`） |
| [`Drawer`](./frontend/components/Drawer/README.md) | `@zjarlin/ui-kit/components/Drawer` | 抽屉 |
| [`Editor`](./frontend/components/Editor/README.md) | `@ui-kit/components/Editor` | 富文本编辑器（wangEditor）；语言与上传令牌走宿主端口 |
| [`Error`](./frontend/components/Error/README.md) | `@zjarlin/ui-kit/components/Error` | 403/404/500 错误页视觉 |
| [`Form`](./frontend/components/Form/README.md) | `@ui-kit/components/Form` | 声明式表单容器（schema → Element Plus） |
| [`FormCreate`](./frontend/components/FormCreate/README.md) | `@ui-kit/components/FormCreate` | form-create 自定义字段：`useApiSelect` 与 `DictSelect` |
| [`FormDialog`](./frontend/components/FormDialog/README.md) | `@ui-kit/components/FormDialog/FormDialog.vue` | 弹窗 + schema 表单 + 校验 + 增改提交 |
| [`Icon`](./frontend/components/Icon/README.md) | `@ui-kit/components/Icon` | 图标组件；图标集与解析在 `@ui-kit/components/Icon/icons` |
| [`IconSelect`](./frontend/components/IconSelect/README.md) | `@zjarlin/ui-kit/components/IconSelect` | 图标选择器 |
| [`ImageViewer`](./frontend/components/ImageViewer/README.md) | `@ui-kit/components/ImageViewer` | `createImageViewer` 全屏预览 |
| [`InputPassword`](./frontend/components/InputPassword/README.md) | `@zjarlin/ui-kit/components/InputPassword` | 密码输入，可切明文，`strength` 打开强度打分 |
| [`Map`](./frontend/components/Map/README.md) | `@zjarlin/ui-kit/components/Map` | 高德选点 |
| [`NavigationMenu`](./frontend/components/NavigationMenu/README.md) | `@ui-kit/components/NavigationMenu` | 菜单树、菜单项与搜索 |
| [`Pagination`](./frontend/components/Pagination/README.md) | `@zjarlin/ui-kit/components/Pagination` | 分页 |
| [`Qrcode`](./frontend/components/Qrcode/README.md) | `@zjarlin/ui-kit/components/Qrcode` | 二维码渲染（canvas / img、中心 logo、过期遮罩） |
| [`RouteFallback`](./frontend/components/RouteFallback/README.md) | `@zjarlin/ui-kit/components/RouteFallback` | 兜底路由：404 / 菜单装配中 / 装配失败 |
| [`Search`](./frontend/components/Search/README.md) | `@zjarlin/ui-kit/components/Search` | 基于 Form 的查询表单 |
| [`Table`](./frontend/components/Table/README.md) | `@ui-kit/components/Table` | 声明式表格 + 分页 |
| [`Tooltip`](./frontend/components/Tooltip/README.md) | `@zjarlin/ui-kit/components/Tooltip` | 提示 |
| [`TreeCascader`](./frontend/components/TreeCascader/README.md) | `@zjarlin/ui-kit/components/TreeCascader` | 树形下拉（级联）：点名字＝选中该级、点箭头＝展开 |
| [`UploadFile`](./frontend/components/UploadFile/README.md) | `@ui-kit/components/UploadFile` | `UploadFile`/`UploadImg`/`UploadImgs` + `useUpload` |
| [`XButton`](./frontend/components/XButton/README.md) | `@ui-kit/components/XButton` | 带前后图标的按钮与 `XTextButton` |（点组件名进各自 README：props、用法与真实渲染截图都在组件目录里。）

另含 `utils/*`（`is`、`propTypes`、`id`、`download`、`blob`、`design`、`tsxHelper`、`format-time`、`file-path`、`constants`、`json`）、
`hooks/useForm`、`hooks/useTable`（壳只保留同名转发入口）、
`types/*`（含 `types/crud` 与 schema）、`http`（可注入门面的请求客户端）与 `host`（宿主端口）。

树工具（`listToTree` / `eachTree` / `filterTree` / `treeMap` / `withoutSubtree` / `defaultTreeProps`）
已拆到零依赖的 [`@zjarlin/tree-kit`](../tree-kit/README.md)，本包不再提供 `utils/tree`。

单组件入口直接导出 `.vue`，用默认导入；聚合组件和工具仍按名导入。宿主源码别名 `@ui-kit` 不读取包的 `exports`，使用 `@ui-kit/components/<Name>/<Name>.vue`：

```ts
import { UploadImg } from '@ui-kit/components/UploadFile'
import ContentWrap from '@zjarlin/ui-kit/components/ContentWrap'
import Pagination from '@zjarlin/ui-kit/components/Pagination'
import Tooltip from '@zjarlin/ui-kit/components/Tooltip'
import { Icon, resolveIcon } from '@ui-kit/components/Icon'
import { NavigationMenu, type NavigationItem } from '@ui-kit/components/NavigationMenu'
import AMap from '@ui-kit/components/Map/Map.vue'
import Drawer from '@ui-kit/components/Drawer/Drawer.vue'
```

## 宿主端口

包内代码**不 import 宿主模块**（没有 `@/config`、`@/store`、`@/utils/*`、`@/hooks/*`）。
端口读的是**唯一注册表**——Inversify 容器：宿主在自己的 CompiletimePlugin 里
`root.di.bindInstance(HOST_X, 实现)`；无 Cordis 的宿主（独立预览、截图夹具、验收脚本）
用 `@zjarlin/cordis-ext/container` 的 `createHostContainer()`，页面图元沙箱用
`@zjarlin/cordis-ext/resolver` 的 `createStaticResolver()`——同一个接缝，同一份绑定语义。

**没有 `configureHostXxx()` 这类注入函数**。以前每个端口一套模块级 setter，等于第二个真相源：
没有卸载语义，且与容器里的绑定各自漂移（同一张页面在两种入口下读到不同实现）。

配置、认证、权限、字典和用户契约分别由 `@zjarlin/config-center/shared`、`@zjarlin/system-auth/shared`、`@zjarlin/system-permission/shared`、`@zjarlin/system-dict-ui/shared`、`@zjarlin/system-user-ui/shared` 导出。其余 UI 能力从 `@zjarlin/ui-kit/shared/<能力>`（`storage`、`viewport`、`i18n`、`router`、`message`、`icon-renderer`、`http`）导入。导入契约不会安装实现。

| 端口键 | 提供的能力 | 宿主绑定处 |
|---|---|---|
| `HOST_CONFIG` | `appConfig`、`settings`、`settingsSaveState`、`resetSettings`、`resolveAssetUrl` | `@zjarlin/config-center/di` |
| `HOST_CONFIGURATION` | Cordis 侧设置中心服务（`registerCustomConfig`） | `@zjarlin/config-center/di` |
| `HOST_AUTH` | `getAccessToken`、`getRefreshToken`、`getTenantId`、`hasSession`、`sessionRevision` | `@zjarlin/system-auth/di` |
| `HOST_PERMISSION` | `checkPermi`、`checkRole` | `@zjarlin/system-permission/cordis-plugin` |
| `HOST_DICT` | `getDictOptions`、`getDictMap`、`loadDictOptions`、`resetDict` | `@zjarlin/system-dict-ui/cordis-plugin` |
| `HOST_USER` | `useUserStore` | `@zjarlin/system-user-ui/cordis-plugin` |
| `HOST_STORAGE` | `useCache`、`CACHE_KEY` | 宿主 `ui/src/cordis-plugins/providers.ts` 的 `host/page-cache` 插件 |
| `HOST_VIEWPORT` | `mobile`：宿主移动端状态的响应式引用，供 `Descriptions` 等切换排版 | 宿主 |
| `HOST_I18N` | `t(key)` / `locale()`：包内 `useI18n()` 与 `getLocale()` 的来源 | 宿主 `VueCompiletimePlugin` |
| `HOST_ROUTER` | `router`、`homePage`、`availablePagePaths`、`installMenuRoutes` | 宿主 `RouterCompiletimePlugin` |
| `HOST_MESSAGE` | 可选；不绑定 `useMessage()` 直接落到 Element Plus | 宿主 |
| `HOST_ICON_RENDERER` | `renderSVG(icon)`：iconify 集合怎么变 SVG | 宿主 `01-icon-renderer.ts` |
| `HOST_REQUEST_CLIENT` | `@ui-kit/http` 的传输实现（axios 或宿主自有 fetch 客户端） | 宿主 `HostRequestCompiletimePlugin` |

`InputPassword`、`CropperAvatar` 这类**没有端口对象语义的组件**不再走组件注册表：
页面直接 `import` 包内实现（`hostComponent(name)` 已删除）。需要「宿主替换实现」的组件才值得建键。

端口模块只做「从容器取 → 维护 live binding」（`resolveService` + `onResolverChange`），
所以绑定顺序无关：先绑后绑都能读到，解绑即回落包内默认值。

服务契约（与端口键不同：它没有 `HOST_` 前缀，因为实现是本包自己的 HTTP 默认实现，不是宿主能力）：

| 服务 | 契约 | 默认实现 |
|---|---|---|
| 服务端验证码（取配置 / 取挑战 / 交作答） | `@zjarlin/ui-kit/shared/captcha` 的 `ServerCaptchaService` | 本包 `./di` 的 `HttpServerCaptchaService`（`@inject(HOST_REQUEST_CLIENT)`） |
| 文件上传 | `@zjarlin/ui-kit/shared/upload` 的 `UploadFileApi` | `@zjarlin/system-file-ui/di` 的 `HttpFileUpload` |

登录页的验证码走第一条：页面 `requireService(ServerCaptchaService)`，端点与超时都在
`backend/di.ts`，Anji 协议的 `repCode` / `repData` 校验仍留在 `features/account/captcha.mjs`
的纯函数里。页面不再 `import request from '@ui-kit/config/axios'`，独立预览换一个
`@Single(ServerCaptchaService)` 实现即可换数据源。

上传组件只依赖 `@zjarlin/ui-kit/shared/upload` 的 `UploadFileApi`。安装 `@zjarlin/system-file-ui` 的宿主从其 `./di` 入口自动获得实现，无需在启动代码中再接一次文件接口。无 Cordis 的独立预览仍可用 `app.provide(UPLOAD_FILE_API, previewUploadApi)` 显式覆盖。
`Form` 的 `labelMessage` 使用 `v-dompurify-html`，宿主需安装 `vue-dompurify-html` 插件（iot-platform 在 `main.ts` 已安装）。

提示消息直接使用 `element-plus`，按钮文案优先复用宿主安装的 `vue-i18n` 词条、缺失时用组件内置中文文案。
`useMessage()` 比 Element Plus 多 `alertSuccess`/`alertError`/`alertWarning` 三个便捷方法。

导航组件独立消费 props/slots 并发出 `select(id)`，不依赖以上宿主接口、store、路由或国际化实例：

```vue
<NavigationMenu
  :items="items"
  :active-id="route.path"
  :collapsed="collapsed"
  :unique-opened="settings.uniqueOpened"
  @select="(id: string) => router.push(id)"
>
  <template #icon="{ item }"><Icon :icon="item.icon" /></template>
</NavigationMenu>
```

宿主负责把路由/菜单模型映射成 `NavigationItem { id, label, icon, children }`（`label` 已翻译），
并在传入前过滤隐藏与无权限节点。

## 工具：`@ui-kit/utils/*`

| 入口 | 作用 |
| --- | --- |
| `utils/json` | `jsonParse`：字符串不是 JSON 时原样返回，避免表单配置缺省抛错 |
| `utils/logoFile` | 应用/头像图标选择的格式与体积校验（≤1 MB）＋解码；错误以 i18n key 返回，前缀固定 `settings.`（唯一位于 `locales` 的图标词条），需要另一套文案的宿主按 `LogoFileError.messageKey` 自行映射 |
| `utils/design` | `getPrefixCls`：组件模板类名前缀（`v-*`）；宿主要改前缀用 `configureDesignVariables()`，主题已无 SCSS 变量层 |
| `utils/blob` | `dataURLtoBlob` |

`utils/logoFile` 是全仓唯一实现，`@zjarlin/layout/LogoPicker.vue` 只保留选择界面，宿主不再各存一份规则代码。

管理后台布局已独立为 `@zjarlin/layout`，本包只提供布局依赖的基础组件、工具和宿主端口；不要再从
旧的 `@ui-kit/layout/*` 路径已移除，布局组件统一从 `@zjarlin/layout/*` 引用。

## 权限门：`<Auth>` 与 `usePermission()`

运行期指令（`v-hasPermi`）只能 `display: none`：Vue 先挂载子组件、后跑指令钩子，
所以被隐藏的组件照样 `setup()`、照样在 `onMounted` 里发接口。**要真正阻断请求，只有「不创建」。**
本仓 142 处存量已在 2026-11-16 全部改写成 `v-if="$hasPermi([...])"`，新代码用本节的 `<Auth>` 或 `v-if`。

```html
<!-- 全局注册为 <Auth>（宿主 compat 里 app.component('Auth', Auth)） -->
<Auth permi="system:user:create"><el-button>新增</el-button></Auth>
<Auth :permi="['a', 'b']">任一命中即显示</Auth>
<Auth role="super_admin">按角色</Auth>
<Auth permi="x"><template #fallback>无权限</template></Auth>
```

- 判定走宿主端口 `checkPermi` / `checkRole`（容器键 `HOST_PERMISSION`），读的是响应式会话，权限刷新后自动重算。
- `permi` 与 `role` 都写时**两者都要满足**；写多个值时**任一命中**即可。
- 判定为假时默认插槽的函数不会被调用，子组件不会创建 —— 这是它与运行期指令的本质区别。

脚本里需要布尔值时：

```ts
import { usePermission } from '@ui-kit/host'

const { hasPermi, hasRole, can } = usePermission() // 等价写法：useRole()
const canEdit = hasPermi('system:user:update') // ComputedRef<boolean>，模板里直接 v-if="canEdit"
```

`can({ permi: 'a', role: 'admin' })` 与 `<Auth>` 用同一套规则（见 `allows()`）。
