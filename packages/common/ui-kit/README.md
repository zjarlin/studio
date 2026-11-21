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
| [`Icon`](./frontend/components/Icon/README.md) | `@ui-kit/components/Icon` | 图标组件；图标集与解析在 `@ui-kit/components/Icon/icons` |
| [`IconSelect`](./frontend/components/IconSelect/README.md) | `@zjarlin/ui-kit/components/IconSelect` | 图标选择器 |
| [`ImageViewer`](./frontend/components/ImageViewer/README.md) | `@ui-kit/components/ImageViewer` | `createImageViewer` 全屏预览 |
| [`InputPassword`](./frontend/components/InputPassword/README.md) | `@zjarlin/ui-kit/components/InputPassword` | 密码输入，可切明文，`strength` 打开强度打分 |
| [`Map`](./frontend/components/Map/README.md) | `@zjarlin/ui-kit/components/Map` | 高德选点 |
| [`NavigationMenu`](./frontend/components/NavigationMenu/README.md) | `@ui-kit/components/NavigationMenu` | 菜单树、菜单项与搜索 |
| [`Pagination`](./frontend/components/Pagination/README.md) | `@zjarlin/ui-kit/components/Pagination` | 分页 |
| [`Qrcode`](./frontend/components/Qrcode/README.md) | `@zjarlin/ui-kit/components/Qrcode` | 二维码渲染（canvas / img、中心 logo、过期遮罩） |
| [`Search`](./frontend/components/Search/README.md) | `@zjarlin/ui-kit/components/Search` | 基于 Form 的查询表单 |
| [`Table`](./frontend/components/Table/README.md) | `@ui-kit/components/Table` | 声明式表格 + 分页 |
| [`Tooltip`](./frontend/components/Tooltip/README.md) | `@zjarlin/ui-kit/components/Tooltip` | 提示 |
| [`TreeCascader`](./frontend/components/TreeCascader/README.md) | `@zjarlin/ui-kit/components/TreeCascader` | 树形下拉（级联）：点名字＝选中该级、点箭头＝展开 |
| [`UploadFile`](./frontend/components/UploadFile/README.md) | `@ui-kit/components/UploadFile` | `UploadFile`/`UploadImg`/`UploadImgs` + `useUpload` |
| [`Verify`](./frontend/components/Verify/README.md) | `@ui-kit/components/Verify` | 滑块 / 点选验证码 |
| [`XButton`](./frontend/components/XButton/README.md) | `@ui-kit/components/XButton` | 带前后图标的按钮与 `XTextButton` |（点组件名进各自 README：props、用法与真实渲染截图都在组件目录里。）

另含 `utils/*`（`is`、`propTypes`、`id`、`tree`、`download`、`blob`、`design`、`tsxHelper`、`format-time`、`file-path`、`constants`、`json`）、
`hooks/useForm`、`hooks/useTable`（壳只保留同名转发入口）、
`types/*`（含 `types/crud` 与 schema）、`http`（可注入门面的请求客户端）与 `host`（宿主端口）。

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
旧页面仍可读 `@ui-kit/host` 的兼容端口。配置由 `config-center/di` 先行初始化，会话由
`system-auth/di` 提供；权限、字典、用户资料与登录设置分别由各功能包注册，没有统一安装函数。

| 注入函数 | 提供的能力 |
|---|---|
| `configureHostConfig` | `appConfig`、`settings`、`settingsSaveState`、`resetSettings`、`resolveAssetUrl` |
| `configureHostAuth` | `getAccessToken`、`getRefreshToken`、`getTenantId`、`hasSession`、`sessionRevision` |
| `configureHostDict` | `getDictOptions`、`getDictMap`、`loadDictOptions`、`resetDict` |
| `configureHostI18n` | `t(key)`：包内 `useI18n()` 的兜底文案来源 |
| `configureHostLocale` | `getLocale()`：宿主当前语言（富文本编辑器初始化用） |
| `configureHostPermission` | `checkPermi`、`checkRole` |
| `configureHostUser` | `useUserStore` |
| `configureHostStorage` | `useCache`、`CACHE_KEY` |
| `configureHostViewport` | `mobile`：宿主移动端状态的响应式引用，供 `Descriptions` 等切换排版 |
| `configureHostComponents` | `Icon`、`DictTag`、`InputPassword`、`CropperAvatar`（页面用 `hostComponent(name)` 取） |
| `configureHostMessage` | 可选；不注入时 `useMessage()` 直接落到 Element Plus |
| `configureHttpClient` | `@ui-kit/http` 的传输实现（axios 或宿主自有 fetch 客户端） |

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
| `utils/logoFile` | 应用/头像图标选择的格式与体积校验（≤1 MB）＋解码；错误以 i18n key 返回，前缀由宿主用 `configureLogoFileMessages('setting' \| 'settings')` 指定 |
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

- 判定走宿主端口 `checkPermi` / `checkRole`（`configureHostPermission` 注入），读的是响应式会话，权限刷新后自动重算。
- `permi` 与 `role` 都写时**两者都要满足**；写多个值时**任一命中**即可。
- 判定为假时默认插槽的函数不会被调用，子组件不会创建 —— 这是它与运行期指令的本质区别。

脚本里需要布尔值时：

```ts
import { usePermission } from '@ui-kit/host'

const { hasPermi, hasRole, can } = usePermission() // 等价写法：useRole()
const canEdit = hasPermi('system:user:update') // ComputedRef<boolean>，模板里直接 v-if="canEdit"
```

`can({ permi: 'a', role: 'admin' })` 与 `<Auth>` 用同一套规则（见 `allows()`）。
