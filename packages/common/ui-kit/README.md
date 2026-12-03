# ui-kit

跨应用复用的基础 UI、类型与宿主端口层，**唯一实现**在 `studio/packages/common/ui-kit`。
应用壳与 CLI 模板都只消费本包，不再各自维护 `src/components/` 副本。

## 命名与二次封装

本包只放与业务数据源无关的通用组件。组件名描述能力，不描述数据来源：`OptionSelect`（选项下拉）、`TagList` / `EnumTag`（标签列表），而不是 `DictSelect`、`DictTag`。业务特化接口（字典、用户、部门、租户等）必须放在 `system` / `biz` / 功能包，以薄包装复用本包组件，并按 [`vue-component-convention.md`](../../vue-component-convention.md) 的 `h(Generic, mergeProps(useAttrs(), derived), useSlots())` 格式透传 attrs 与 slots。

`DictTag` 与 `DictSelect` 已按这条规范落到业务层：它们都读字典 store，所以现在住在
`@zjarlin/system-dict-ui`（`/DictTag.vue`、`/DictSelect.vue`），本包不再导出。
通用下拉 `OptionSelect` 仍待补；在那之前，本包不提供任何以 `dictType` 为参数的组件。

## 组件分层

`frontend/components/` 只有两档，目录就是分档：

| 目录 | 放什么 | 判据 |
|---|---|---|
| `components/high-level/<component-name>/` | 高阶组合件 | 换一个业务，模板里除了插槽与结构就什么都不剩：只决定是否创建子树（`Auth`）、只给外壳（`ContentWrap` / `ContentCard` / `CardMatrix`）、只按注册表解析渲染者（`DetailWorkspacePanel`）、或整页级兜底（`RouteFallback`） |
| `components/<component-name>/` | 基础件与控件 | 自带像素与交互：`Dialog`、`Drawer`、`Pagination`、`NavigationMenu`、`Table`、`Editor` … |

`Dialog` 也全是插槽，但它自带标题栏、全屏与关闭动作，是能直接用起来的控件；`Auth` 没有自己的 DOM，只把子树创建权交给调用方。分组规则与迁移检查清单见 [`high-level/README.md`](./frontend/components/high-level/README.md)。分组只有一层，`high-level/` 自身不是组件。

## 组件

### 高阶组合件（`high-level/`）

| 组件 | 入口 | 说明 |
|---|---|---|
| [`Auth`](./frontend/components/high-level/auth/README.md) | `@zjarlin/ui-kit/components/high-level/auth` | 权限门，不满足时**不创建**插槽内容 |
| [`CardMatrix`](./frontend/components/high-level/card-matrix/README.md) | `@zjarlin/ui-kit/components/high-level/card-matrix` | 自适应集合矩阵，渲染交给作用域插槽 |
| [`ContentCard`](./frontend/components/high-level/content-card/README.md) | `@zjarlin/ui-kit/components/high-level/content-card` | 统一卡片外壳：预览 / 正文 / 操作栏 |
| [`ContentWrap`](./frontend/components/high-level/content-wrap/README.md) | `@zjarlin/ui-kit/components/high-level/content-wrap` | 内容卡片 |
| [`DetailWorkspacePanel`](./frontend/components/high-level/detail-workspace-panel/README.md) | `@zjarlin/ui-kit/components/high-level/detail-workspace-panel` | 详情面板注册表；按 `componentKey` 解析面板 |
| [`RouteFallback`](./frontend/components/high-level/route-fallback/README.md) | `@zjarlin/ui-kit/components/high-level/route-fallback` | 兜底路由：404 / 菜单装配中 / 装配失败 |

### 基础件与控件

| 组件 | 入口 | 说明 |
|---|---|---|
| [`Backtop`](./frontend/components/backtop/README.md) | `@zjarlin/ui-kit/components/backtop` | 回到顶部（绑定应用壳滚动容器） |
| [`BrandIcon`](./frontend/components/brand-icon/README.md) | `@zjarlin/ui-kit/components/brand-icon` | 品牌标识；候选图全失败时回落占位图标 |
| [`ContextMenu`](./frontend/components/context-menu/README.md) | `@ui-kit/components/context-menu` | 指针处的右键菜单：夹边定位、Esc 关闭、命令键回传 |
| [`Cropper`](./frontend/components/cropper/README.md) | `@ui-kit/components/cropper` | `CropperImage`/`CropperAvatar` 头像裁剪与上传 |
| [`Descriptions`](./frontend/components/descriptions/README.md) | `@ui-kit/components/descriptions` | 描述列表；按宿主移动端状态切换纵向排版 |
| [`Dialog`](./frontend/components/dialog/README.md) | `@zjarlin/ui-kit/components/dialog` | 受控弹窗 |
| [`Drawer`](./frontend/components/drawer/README.md) | `@zjarlin/ui-kit/components/drawer` | 抽屉 |
| [`Editor`](./frontend/components/editor/README.md) | `@ui-kit/components/editor` | 富文本编辑器（wangEditor）；语言与上传令牌走宿主端口 |
| [`Error`](./frontend/components/error/README.md) | `@zjarlin/ui-kit/components/error` | 403/404/500 错误页视觉 |
| [`Form`](./frontend/components/form/README.md) | `@ui-kit/components/form` | 声明式表单容器（schema → Element Plus） |
| [`FormCreate`](./frontend/components/form-create/README.md) | `@ui-kit/components/form-create` | form-create 接口字段 `useApiSelect`（字典字段在 `system-dict`） |
| [`FormDialog`](./frontend/components/form-dialog/README.md) | `@ui-kit/components/form-dialog/FormDialog.vue` | 弹窗 + schema 表单 + 校验 + 增改提交 |
| [`Icon`](./frontend/components/icon/README.md) | `@ui-kit/components/icon` | 图标组件；图标集与解析在 `@ui-kit/components/icon/icons` |
| [`IconSelect`](./frontend/components/icon-select/README.md) | `@zjarlin/ui-kit/components/icon-select` | 图标选择器 |
| [`ImageViewer`](./frontend/components/image-viewer/README.md) | `@ui-kit/components/image-viewer` | `createImageViewer` 全屏预览 |
| [`InputPassword`](./frontend/components/input-password/README.md) | `@zjarlin/ui-kit/components/input-password` | 密码输入，可切明文，`strength` 打开强度打分 |
| [`Map`](./frontend/components/map/README.md) | `@zjarlin/ui-kit/components/map` | 高德选点 |
| [`NavigationMenu`](./frontend/components/navigation-menu/README.md) | `@ui-kit/components/navigation-menu` | 菜单树、菜单项与搜索 |
| [`Pagination`](./frontend/components/pagination/README.md) | `@zjarlin/ui-kit/components/pagination` | 分页 |
| [`Qrcode`](./frontend/components/qrcode/README.md) | `@zjarlin/ui-kit/components/qrcode` | 二维码渲染（canvas / img、中心 logo、过期遮罩） |
| [`Search`](./frontend/components/search/README.md) | `@zjarlin/ui-kit/components/search` | 基于 Form 的查询表单 |
| [`Table`](./frontend/components/table/README.md) | `@ui-kit/components/table` | 声明式表格 + 分页 |
| [`Tooltip`](./frontend/components/tooltip/README.md) | `@zjarlin/ui-kit/components/tooltip` | 提示 |
| [`TreeCascader`](./frontend/components/tree-cascader/README.md) | `@zjarlin/ui-kit/components/tree-cascader` | 树形下拉（级联）：点名字＝选中该级、点箭头＝展开 |
| [`UploadFile`](./frontend/components/upload-file/README.md) | `@ui-kit/components/upload-file` | `UploadFile`/`UploadImg`/`UploadImgs` + `useUpload` |
| [`XButton`](./frontend/components/x-button/README.md) | `@ui-kit/components/x-button` | 带前后图标的按钮与 `XTextButton` |（点组件名进各自 README：props、用法与真实渲染截图都在组件目录里。）

另含 `host`（宿主端口：配置、请求、存储、图标、消息、路由、视口）。

`hooks/` 目录已不存在 —— 按「是不是 hook」这一后缀分组，会把同一个功能的组件与操作句柄
拆到两棵树下。`useForm` 现在与 `Form.vue` 同住 [`components/form/src/useForm.ts`](./frontend/components/form/src/useForm.ts)，
由 `@ui-kit/components/form` 一并导出；`useCache` 跟着它服务的端口走，落到
[`host/storage-cache.ts`](./frontend/host/storage-cache.ts)。

`http` 已独立成 [`@zjarlin/http`](../infra-ui/http/README.md)（端口契约、axios 策略实现、
请求配置面板）。`ui-kit/frontend/http` 与 `infra-ui/axios-configuration` 都不再存在：
请求层的三件事（请求怎么发、认证与重试策略、面板长什么样）以前分居两个包，改一处要跳两棵树。

与组件无关的纯函数与类型（`is`、`propTypes`、`id`、`download`、`blob`、`design`、`tsxHelper`、
`format-time`、`constants`、`json`、`css`、`color`、`logger`、`logoFile`、`insecure-asset`、
`Table`/`Form`/`Crud` 类型与 `EntityId`/`PageResult`）已整体拆到
[`@zjarlin/ui-foundation`](../components/ui-foundation/README.md)：那边是纯函数、零组件像素，
后端 `di.ts` 引它的类型不会连带整个组件库的 peer 依赖集。本包只留四个**宿主端口**工具
（需要宿主注入才跑得起来的那些）。

树工具（`listToTree` / `eachTree` / `filterTree` / `treeMap` / `withoutSubtree` / `defaultTreeProps`）
已拆到零依赖的 [`@zjarlin/tree-kit`](../tree-kit/README.md)，本包不再提供 `utils/tree`。

单组件入口直接导出 `.vue`，用默认导入；聚合组件和工具仍按名导入。宿主源码别名 `@ui-kit` 不读取包的 `exports`，使用 `@ui-kit/components/<component-name>/<ComponentName>.vue`（kebab 目录 + Pascal 文件）；高阶组合件多一层分组目录，即 `@ui-kit/components/high-level/<component-name>/<ComponentName>.vue`：

```ts
import { UploadImg } from '@ui-kit/components/upload-file'
import ContentWrap from '@zjarlin/ui-kit/components/high-level/content-wrap'
import Pagination from '@zjarlin/ui-kit/components/pagination'
import Tooltip from '@zjarlin/ui-kit/components/tooltip'
import { Icon, resolveIcon } from '@ui-kit/components/icon'
import { NavigationMenu, type NavigationItem } from '@ui-kit/components/navigation-menu'
import AMap from '@ui-kit/components/map/Map.vue'
import Drawer from '@ui-kit/components/drawer/Drawer.vue'
```

## 宿主端口

包内代码**不 import 宿主模块**（没有 `@/config`、`@/store`、`@/utils/*`、`@/hooks/*`）。
端口读的是**唯一注册表**——Inversify 容器：宿主在自己的 CompiletimePlugin 里
`root.di.bindInstance(HOST_X, 实现)`；无 Cordis 的宿主（独立预览、截图夹具、验收脚本）
用 `@zjarlin/cordis-ext/container` 的 `createHostContainer()`，页面图元沙箱用
`@zjarlin/cordis-ext/resolver` 的 `createStaticResolver()`——同一个接缝，同一份绑定语义。

**没有 `configureHostXxx()` 这类注入函数**。以前每个端口一套模块级 setter，等于第二个真相源：
没有卸载语义，且与容器里的绑定各自漂移（同一张页面在两种入口下读到不同实现）。

配置、认证、权限、字典和用户契约分别由 `@zjarlin/config-center/shared`、`@zjarlin/system-auth/shared`、`@zjarlin/system-permission/shared`、`@zjarlin/system-dict-ui/shared`、`@zjarlin/system-user-ui/shared` 导出。其余 UI 能力从 `@zjarlin/ui-kit/shared/<能力>`（`storage`、`viewport`、`router`、`message`、`icon-renderer`、`http`）导入。导入契约不会安装实现。

**i18n 不在本包**：端口键、词条表与 vue-i18n 适配已独立成 `@zjarlin/i18n`（`/shared`、`/host`、`/messages`、`/vue`、`/di`）。本包不保留转发层 —— 同一个符号有两条 import 路径时，两处会各自演进，最后症状是「页面的 `t` 与宿主绑定的 `t` 是两份表」。

| 端口键 | 提供的能力 | 宿主绑定处 |
|---|---|---|
| `HOST_CONFIG` | `appConfig`、`settings`、`settingsSaveState`、`resetSettings`、`resolveAssetUrl` | `@zjarlin/config-center/di` |
| `HOST_CONFIGURATION` | Cordis 侧设置中心服务（`registerCustomConfig`） | `@zjarlin/config-center/di` |
| `HOST_AUTH` | `getAccessToken`、`getRefreshToken`、`getTenantId`、`hasSession`、`sessionRevision` | `@zjarlin/system-auth/di` |
| `HOST_PERMISSION` | `checkPermi`、`checkRole` | `@zjarlin/system-permission/cordis-plugin` |
| `HOST_DICT` | `getDictOptions`、`getDictMap`、`loadDictOptions`、`resetDict` | `@zjarlin/system-dict-ui/cordis-plugin` |
| `HOST_USER` | `useUserStore` | `@zjarlin/system-user-ui/cordis-plugin` |
| `HOST_STORAGE` | `useCache`、`CACHE_KEY` | 本包 `./di` 的 `PageCacheCompiletimePlugin`（`host/storage`，`provide` 阶段） |
| `HOST_VIEWPORT` | `mobile`：宿主移动端状态的响应式引用，供 `Descriptions` 等切换排版 | 本包 `./di` 的 `HostViewportCompiletimePlugin`（`host/viewport`，`provide` 阶段）：`matchMedia('(max-width: 767.9px)')`，与 UnoCSS `lt-md:` 逐字一致；卸载 Fiber 时一起摘掉监听 |
| `HOST_ROUTER` | `router`、`homePage`、`availablePagePaths`、`installMenuRoutes` | 宿主 `RouterCompiletimePlugin` |
| `HOST_MESSAGE` | 可选；不绑定 `useMessage()` 直接落到 Element Plus | 宿主 |
| `HOST_ICON_RENDERER` | `renderSVG(icon)`：iconify 集合怎么变 SVG | 本包 `./di` 的 `IconRendererCompiletimePlugin`（`host/icon-renderer`，`provide` 阶段）：值来自 `@purge-icons/generated`，宿主装了 `vite-plugin-purge-icons` 就由它构建期把用到的集合内联进来，没装时退化成 `@iconify/iconify` 的再导出（`renderSVG()` 返回 `null`，`Icon.vue` 保留空 span 等宿主 SVG 管线接管） |
| `HOST_REQUEST_CLIENT` | `@zjarlin/http` 的传输实现（axios 或宿主自有 fetch 客户端） | 本包 `./di` 的 `HostRequestCompiletimePlugin`（`host/request`，`provide` 阶段） |
| `HOST_PLUGIN_MENUS` | `hiddenPageComponents()`：当前该从侧栏/路由里摘掉的页面组件名（可装卸插件被卸载时） | `@zjarlin/plugin-market` 的 `pluginMarketRuntime`（`after-app`）：市场是那张归属表的唯一所有者。**读的是函数而不是快照** —— 装卸发生在运行期，快照会停在上一代（症状正是「卸载了，侧栏还在」）。没绑定时返回空集合（= 全部照常显示），单测与独立预览不需要伪造一份 |

上表里 `HOST_STORAGE` / `HOST_REQUEST_CLIENT` / 旧系统服务 / `HOST_ICON_RENDERER` 以及
`CONFIGURATION_CENTER_INPUT` 的绑定由**本包自己**提供：`exports['./di']` 汇合 `shared/api.ts`
（服务端验证码的 HTTP 默认实现，也是 `./di` 的另一半）与 `frontend/di.ts`（七个内核插件），宿主自己不写一句
（`virtual:cordis-plugins` 会为每个直接依赖包导入 `exports['./di']`）。判据是「绑的 token、实现、
消费方是否全在同一个包里」——这几条都在，留在宿主只会逼下一个宿主抄一遍，抄漏的症状还很隐蔽
（页签刷新即丢、`useService(..., { optional: true })` 拿到 `undefined`、「未装配服务」、整排图标空白、配置中心构造期抛
「没有绑定」）。端口绑定都在 `provide` 阶段：配置中心（`before-app`）构造时就要解析
`SettingsPersistencePort`，晚一个阶段整条装配就抛
「没有绑定」。`HostRequestCompiletimePlugin` 里对策略层 `@zjarlin/http/client` 用的是**动态 import**，
因为那份实现静态读了宿主虚拟模块 `virtual:page-catalog`，顶层 import 会让本包在 vite 之外
（单测、独立预览、别的宿主）一加载就 `Cannot find package 'virtual:page-catalog'`。

另外两个插件解决的是「本包自己的前提条件」，不是端口：

| 插件 | 阶段 | 为什么跟着本包走 |
| --- | --- | --- |
| `ElementPlusCompiletimePlugin` | `after-app` | 本包每个组件都写 `<el-*>`：「Element Plus 已 `app.use`」是本包的**前提**。语言包取运行期配置的 `appConfig.locale`（`zh-CN` / `en-US` 两套静态 import，其余语言在这里加一行），不再由某个宿主硬编码 `zhCn` |
| `DevToolsCompiletimePlugin` | `before-app`（`dependsOn` 配置中心） | 开关判定 `devtoolsEnabled()` 就在本包 `utils/devtools.ts`（读 `infra_config` 的 `devtools` 段 + 超级管理员角色）。判定与安装必须同包，否则宿主又要把「读哪个配置、认哪个角色」抄一遍。`installDevTools()` 用动态 import：未授权时连那个 chunk 都不下载 |

装进 Vue 应用的一步用 Cordis 原生 `inject: ['vue-app']`，不用 `createVuePlugin()`：后者在
`@zjarlin/cordis-ext/frontend/vue-app`，而本包 import 市场会成环（市场 peer 本包的 `page-components`）。
`Element Plus` 的**样式**不在这里，而在 `frontend/styles/theme.css` 聚合入口的第 0 层
（组件库基座 → 本包的 `--el-*` 覆盖 → 壳与页面骨架），宿主只写一句 `import '@ui-kit/styles/theme.css'`。

`InputPassword`、`CropperAvatar` 这类**没有端口对象语义的组件**不再走组件注册表：
页面直接 `import` 包内实现（`hostComponent(name)` 已删除）。需要「宿主替换实现」的组件才值得建键。

端口模块只做「从容器取 → 维护 live binding」（`resolveService` + `onResolverChange`），
所以绑定顺序无关：先绑后绑都能读到，解绑即回落包内默认值。

服务契约（与端口键不同：它没有 `HOST_` 前缀，因为实现是本包自己的 HTTP 默认实现，不是宿主能力）：

| 服务 | 契约 | 默认实现 |
|---|---|---|
| 服务端验证码（取配置 / 取挑战 / 交作答） | `@zjarlin/ui-kit/shared/captcha` 的 `ServerCaptchaService` | 本包 `shared/api.ts` 的 `HttpServerCaptchaService`（`@inject(HOST_REQUEST_CLIENT)`，经 `./di` 汇合导出） |
| 文件上传 | `@zjarlin/ui-kit/shared/upload` 的 `UploadFileApi` | `@zjarlin/system-file-ui/di` 的 `HttpFileUpload` |

登录页的验证码走第一条：页面 `useService(ServerCaptchaService)`，端点与超时都在
`shared/api.ts`，Anji 协议的 `repCode` / `repData` 校验仍留在 `features/account/captcha.mjs`
的纯函数里。页面不再 `import request from '@zjarlin/http'`，独立预览换一个
`@Single(ServerCaptchaService)` 实现即可换数据源。

上传组件只依赖 `@zjarlin/ui-kit/shared/upload` 的 `UploadFileApi`。安装 `@zjarlin/system-file-ui` 的宿主从其 `./di` 入口自动获得实现，无需在启动代码中再接一次文件接口。无 Cordis 的独立预览仍可用 `di.bindInstance(UploadFileApi, previewUploadApi)` 显式覆盖。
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

## 工具：只有四个宿主端口留在本包

纯函数与类型全部在 [`@zjarlin/ui-foundation`](../components/ui-foundation/README.md)
（`value` / `style` / `time` / `file` / `log` / `vue` / `enum` / `types` 八组）。
本包**一条都不留**：`utils/` 目录已经删掉，四个入口各有更合适的归属。

| 原入口 | 现在在哪 | 为什么它属于那里 |
| --- | --- | --- |
| `utils/file-path` | `@zjarlin/system-file-ui/shared` | `resolveApiFileUrl` / `formatStorageObjectPath` 只回答「这条文件地址怎么落到本部署的 API 上」，是文件领域知识 |
| `utils/devtools` | `@zjarlin/devtools`（`./di`、`./visibility`） | 开关与可见性由排查工具自己判，宿主不再持有这段判断 |
| `utils/permission` | `@zjarlin/system-auth/permission` | 判定要读会话（`system-auth` 的事实）；判定规则本身在零依赖的 `@zjarlin/ui-foundation/value/permission` |
| `utils/dict` | `@zjarlin/system-dict-ui/dict`（store）、`/shared`（契约）、`/DictTag.vue`、`/DictSelect.vue` | 字典的读模型、协议常量、标签与下拉字段、取数插件现在是同一个包 |

判据只有一条：**这段知识属于谁**。`ui-kit` 只留下与领域无关的组件像素；
「要不要文件」「要不要权限」「要不要字典」因此成为三个独立的安装决定。

原来 `utils/` 下的其余文件（`is`、`json`、`blob`、`id`、`paging`、`css`、`color`、`design`、
`insecure-asset`、`format-time`、`download`、`logoFile`、`logger`、`tsxHelper`、`propTypes`、
`constants`）与 `types/*` 已迁到 `@zjarlin/ui-foundation`，旧说明符**不保留转发层**
（与 `@ui-kit/utils/tree` → `@zjarlin/tree-kit` 同一条政策）：同一符号有两条 import 路径，
两处各自演进后的症状是「页面用的 `formatDate` 与表格列用的不是同一份」。

`types/*.d.ts`（`auto-imports` / `global` / `cordis-host` / `router-meta` / `vue-shims`）
仍留在本包：它们是全局声明增强，只由宿主 `include`。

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
