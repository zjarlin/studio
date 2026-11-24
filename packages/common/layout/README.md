# 应用壳

壳按「一个文件只表达一件事」拆开，`AdminLayout.vue` 只做装配：

| 文件 | 职责 |
| --- | --- |
| `SessionLayout.vue` | 登录后装配一次授权导航，根据路由页面选择业务壳或后台壳；装配占位页不挂后台 |
| `frontend/mobile/MobileLayout.vue` | 独立移动业务壳：正文 + 可选顶栏 / 导航区 / 底栏；不挂后台侧栏、页签或设置抽屉，不遍历导航树 |
| `AdminLayout.vue` | 装配：导航数据、页签状态、缓存 key、`openSettings` 注入、KeepAlive、把四块拼起来 |
| `ShellSidebar.vue` | 侧栏：Logo + `NavigationMenu`，只渲染，跳转 / 排序 / 右键都可由上层 emit |
| `ShellHeader.vue` | 顶栏：折叠按钮 + 面包屑 + 租户 / 主题 / 全屏 / 设置 / 页面助手 / 头像（除租户下拉与头像，其余一律 38px 图标按钮，页面助手传 `ChatDotRound`） |
| `ShellFooter.vue` | 页脚：`footer · © 年份 站点名` |
| `useShellLayout.ts` | 折叠 / 移动端抽屉 / 全屏状态与三个监听器（组件不各自 addEventListener） |
| `TagsView.vue` | 页签条（独立的 DOM 结构与滚动逻辑，保持单独文件） |
| `SettingsDrawer.vue` | 设置抽屉（表单较长，保持单独文件） |
| `pageTabs.mjs` / `usePageTabs.ts` | 页签纯函数与状态（见下节） |
| `menuItems.ts` / `menuIcons.ts` | 导航树 → 菜单项映射、图标名 → 组件 |

状态与渲染的边界：`collapsed` / `isMobile` / `mobileMenuOpen` / `fullscreen` 只在 `useShellLayout` 里；
`ShellHeader` / `ShellSidebar` 不持有任何布局状态，只收 props + emit，所以移动端与桌面端可以给同一个按钮不同语义。

样式归属：令牌与页面骨架在 `../ui-kit/frontend/styles/`（`tokens` / `base` / `element` / `shell` / `page`），聚合入口是
`../ui-kit/frontend/styles/theme.css`（16 行，只做 `@import`，顺序不可调）。`shell.css` 里的类名只允许壳组件产出，
业务页面用 `page.css` 的公共类或自己的 `<style scoped>`。

`Logo.vue` 从应用设置读取名称与图标；`LogoPicker.vue` 支持选择本机 SVG / PNG / JPEG / WebP / ICO 并预览、
恢复默认（图标校验与解码的唯一实现在 `@ui-kit/utils/logoFile`，1 MB 上限）。`AppIcon.vue` 是左上图标与
设置预览共用的默认图标回退；`settingsSaveState` 把存储失败展示为「当前页面临时生效」。

页面用 `inject<() => void>('openSettings')` 打开设置。导航元数据由宿主路由随页面文件装配，
本包不拥有业务菜单，也不依赖后端账号。

布局沿用「单列可折叠暗侧栏 + 顶栏 + 页签」，**不是** `ui-convention` 里的「导航导轨 + 树」两栏形态：
本仓一级菜单数量少、层级不超过 3 级，折叠后靠悬浮子菜单即可覆盖；换形态会同时改动宿主与模板，
且与既有站点的视觉基线不一致。这是有意的偏离，不是遗漏。

## 自动装配

布局不使用独立的 Cordis 根，注册表挂在宿主同一棵 `Context` 上，由三个宿主插件按序装配：

| 插件（定义在宿主 `ui/src/cordis-plugins/layout.ts`） | 作用 |
| --- | --- |
| `layout/runtime` | 装载 `LayoutRegistry` 服务，提供 `ctx.layout` |
| `layout/contributions` | 把 `virtual:layout-plugins` 的每项注册成市场条目并装载，注册动作落在各自 Fiber 上 |
| `layout/vue-host` | 把 `ctx.get('layout')` 通过 `app.provide(LAYOUT_REGISTRY_KEY)` 交给 Vue |

三者都是继承 `CompiletimePlugin` 的类，`manifest` 就写在类上；市场卡片直接读这份清单。
存量 `./layout-plugin` 由 `layout/contributions` 装载。新的业务扩展采用下面的注解类，两者都直接调用 `ctx.layout.register(SLOT, contribution)`。`AdminLayout` 不接收业务组件 props。

宿主不得另起 `new Context()` 装载布局插件：那样会得到第二个注册表，`inject` 拿到哪一个取决于时序。

### 给右上角加一个组件

在功能包的 `./di` 入口声明或导出下面的类，让 UI 宿主直接依赖该包。不动 `AdminLayout.vue` 或 `main.ts`：

```ts
import { Single } from '@zjarlin/cordis-ext/frontend'
import { MarketPluginStarter, type PluginContext } from '@zjarlin/plugin-market/shared'
import { LAYOUT_HEADER_SLOT } from '@zjarlin/layout'
import MyButton from './MyButton.vue'

@Single(MarketPluginStarter)
export class ExampleHeader extends MarketPluginStarter {
  readonly manifest = { id: 'example/header', name: '快捷入口', description: '在顶栏显示快捷入口。', builtIn: true }
  override readonly inject = ['layout']

  apply(ctx: PluginContext): void {
    ctx.layout.register(LAYOUT_HEADER_SLOT, { id: this.manifest.id, order: 120, component: MyButton })
  }
}
```

同一个 `apply(ctx)` 还可以调用 `ctx.layout.register(LAYOUT_SETTINGS_SLOT, tab)`。按钮和页签归同一个 Fiber，释放时一起消失。`AdminLayout` 用 `useLayoutSlot()` 订阅变化，不需要刷新。`builtIn: true` 随宿主启动和释放；省略时由用户在市场安装、卸载。完整例子见[数据库设置插件](../../biz/database-settings/frontend/starter.ts)。

### 移动端插槽

**由页面选壳，不由设备选壳。** 普通后台页在手机上仍是窄屏 `AdminLayout`，保留后台的设置和抽屉。现场业务页面在自己的页面锚点上声明（菜单页面必须走这条路，因为它的路由是运行期按数据库行动态挂载的）：

```vue
<div v-meta="{ parentName: '现场作业', name: '现场任务', mobileScreen: true, mobileFooter: true }">
```

不进菜单的独立页面（手写路由、没有构建期声明）仍可用组件选项：

```vue
<script setup lang="ts">
defineOptions({ name: 'ExampleFieldTask', layout: 'mobile' })
</script>
```

两条路的优先级：`route.meta.mobileScreen === true` 优先，其次看组件选项，都没有就是 `AdminLayout`。移动壳不挂管理侧栏、页签、设置或租户切换器，不默认加标题或返回按钮。布局选择不改变当前 URL；可分享的业务状态仍由页面从 `params/query/hash` 读取。
移动页底栏默认关闭；页面需要注册型底栏时，也要在页面锚点显式声明 `mobileFooter: true`。

在上面的 `@Single(MarketPluginStarter)` 类的 `apply(ctx)` 内直接注册移动壳专用槽。两端共用同一个 Cordis 注册表，但不混用槽；`visible` 不匹配时连组件都不创建：

```ts
ctx.layout.register(MOBILE_FOOTER_SLOT, {
  id: 'example/field-actions', component: FieldActions, order: 10,
  visible: route => route.name === 'ExampleFieldTask',
})
```

`MOBILE_HEADER_SLOT` / `MOBILE_NAV_SLOT` / `MOBILE_FOOTER_SLOT` 从 `@zjarlin/layout` 导入；按 `order` 升序排列，卸载 starter 自动回收。空槽不占高度。自建宿主直接组合 `MobileLayout` 时可用 Vue 的 `#header`、`#nav`、默认槽、`#footer` 替换对应区域；路由模式下默认槽就是 `RouterView`。未附移动端实机截图：业务内容由页面与插件提供，真实浏览器截图需在 182 验收。

#### 移动端没有第二套菜单，也没有第二套显隐

这是本包最容易做错的一处，所以写成硬约定：

- **移动壳默认不挂菜单。** `MobileLayout` 只有四个位置：可选顶栏 `MOBILE_HEADER_SLOT`、可选导航区 `MOBILE_NAV_SLOT`、正文、可选底栏 `MOBILE_FOOTER_SLOT`。现场页多数只有一个任务，多一条菜单就是多一层「点错」的机会。
- **底栏默认关闭。** 页面在自己的 `v-meta` 显式声明 `mobileFooter: true` 才显示底栏；没有注册型贡献时，若宿主已注册 `van-tabbar`，则显示“主页 / 我的”两个固定项（`/m/home`、`/m/me`）。它只有两个固定入口、不读导航树，因此不是“第二套菜单”；有注册型底栏贡献时以注册的为准，两者不会同时出现。
- `mobileFooter` 未声明与 `false` 都隐藏该页的默认 Tabbar 和注册型底栏；需要底栏的页面必须显式写 `true`。
- **要菜单就读同一份。** `SessionLayout` 把导航树 → 菜单项算**一次**，经 `MENU_ITEMS` 注入。后台侧栏（`AdminLayout` → `ShellSidebar`）与移动端任何导航条读的都是这同一个 `ComputedRef<NavigationItem[]>`；插件里 `inject(MENU_ITEMS)` 即可，不需要、也不允许自己再遍历一次菜单树。
- **显隐只有一个判据：后端菜单行的 `visible`（源码 `v-meta` 的 `hidden`）。** 不存在 `mobileHidden` / `hideOnMobile` / `desktopOnly` 这类字段：同一行在两端有两种含义时，源码里看着「手机不显示」、库里却是 `visible = true`，管理员改它没有效果，排查必然误判成采集器漏字段。守卫在 `feature-package-check` 第十四条（`checkSingleMenuVisibility`）。
- 移动端想少一个入口：不注册 `MOBILE_NAV_SLOT`，或注册的组件里不渲染那一条。**不要**给菜单行加字段，也**不要**在菜单渲染处按屏宽过滤 —— 屏宽决定「这个壳长什么样」，不决定「这条菜单存不存在」。

```ts
// 现场导航条：注册进 MOBILE_NAV_SLOT，菜单数据 inject MENU_ITEMS（与后台侧栏同一份）
ctx.layout.register(MOBILE_NAV_SLOT, { id: 'field/nav', component: FieldNav })
```

```ts
// FieldNav.vue 里
const items = inject(MENU_ITEMS, undefined)   // 就是后台侧栏读的那一份
```

## 多页签与页面缓存

页签身份是 `route.path`（`pageTabs.mjs` 的 `tabKeyOf`），不是 `route.fullPath`：同一个页面里的 query 变化（组态工作台的 `tool` / `view` / `dash`）只更新该页签的落点，不新开页签。`upsertTab / withPinnedHome / applyTabCommand / closeTab` 都是纯函数，`pageTabs.test.mjs` 覆盖。

`KeepAlive` 的缓存 key 同样按页面身份算（`cacheKeyOf`），**不能**用 `fullPath`：组态工作台每切一次工具就换一个 `fullPath`，会在 `KeepAlive` 里堆出多个同名实例，每个实例各持一份 `tool` / 选中画面，路由一变它们全部 `onActivated`，各自把「自己那份」写回 URL，形成乒乓（点一下「大屏」会连着在 `drawing → dashboards → workshop` 之间跳）。

页面若确实以 query 区分「另一条记录」（典型是同类目下的不同详情，例如 `?id=`），在组件里声明即可：

```ts
defineOptions({ name: 'InfraJobLog', cacheQueryKeys: ['id'] })
```

也可以在路由 `meta.cacheQuery` 里声明（优先级更高）。默认不声明 = query 完全不参与缓存身份。路由名同样参与 key，且 `not-found` / `login` 不入缓存 —— 菜单路由是异步装配的，首帧可能先命中兜底路由，与真实页面同 path。

## 顶栏租户切换器

数据隔离只有租户一个维度（业务「项目」`iot_project` 已退役）。`system-tenant` 通过 `./layout-plugin` 自动注册顶栏租户组件，`AdminLayout` 只读取布局注册表，不接收业务组件参数。宿主不存第二份当前租户状态 —— 真相源是会话里的 `visitTenantId`（没写过时等于会话租户 `tenantId`）。

- 只在后台壳的顶栏渲染；组件自己再按 `GET:/system/tenant/**` 或超管收敛，没权限时整个下拉不出现。
- 切换只调 `setVisitTenantId(id)` 写会话：它递增 `sessionRevision`，组态画布的 `identityRevision` 随之重连，`KeepAlive` 里的旧实例也一并退场。
- `pageCacheKey` 里带上了 `getVisitTenantId()`：切租户后页面按新租户重新取数。只加 `watch` 不够——列表、选中项、草稿都是实例级状态，复用实例必串。
- URL 不再承载项目：组态工作台只在 query 里保留 `tool` / `view` / `dash` / `mode` / `standalone`，租户走请求头 `tenant-id` / `visit-tenant-id`。

## 侧栏右键菜单管理

侧栏能力通过 `LAYOUT_SIDEBAR_MENU_ADMIN_SLOT` 与 `LAYOUT_SIDEBAR_MENU_SORT_SLOT` 两个 Symbol 扩展点注册。`system-user` 通过 `./layout-plugin` 自动注册右键管理层（`SidebarMenuAdminLayer`，接视图管理同一张 `MenuForm`）和排序工厂；`AdminLayout` 不 import 系统页面，没有插件时导航保持只读。导航树到菜单项的映射（含 `data.menuId/menuType/menuParentId` 透传）仍在 `menuItems.ts`。

本包只定义两个扩展点**接口**（`LayoutSidebarMenuAdminContribution` / `LayoutSidebarMenuSortContribution` / `SidebarMenuSort`，在 `extensions.ts`），不承载实现：

- 定位、关闭与命令回传这类与业务无关的弹层在 `@ui-kit/components/ContextMenu`；
- 「哪条菜单、能不能改、点的是哪个命令」在 `@zjarlin/system-user-ui` 的 `frontend/components/sidebar-menu-host/`（目录名带 `host`：它是接宿主的装配件，不是另一份弹层实现）；
- 表单与刷新数据通道在系统页面包，本包不 import 它们。

这样 `layout` 既不需要知道菜单语义，也不会因为系统包而挡住「不装系统包也能用导航」这件事。

## 页签状态

多页签状态（身份、固定首页、批量关闭、刷新计数）收在 `usePageTabs.ts`，纯函数仍在 `pageTabs.mjs`；布局只渲染并转发命令。

## 设置中心扩展

设置页签通过 `SettingsTabContribution` 注册到 `LAYOUT_SETTINGS_SLOT`，配置数据本身通过设置中心的
`CustomConfig<T>` 注册；两者分离，页签只负责 UI，配置只负责默认值、归一化和用户偏好持久化。
在插件的 `apply(ctx)` 中调用 `ctx.layout.register(LAYOUT_SETTINGS_SLOT, contribution)`，卸载插件时页签自动回收。
