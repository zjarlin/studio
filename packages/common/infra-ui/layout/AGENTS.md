# `@zjarlin/layout`

管理后台的通用布局包。这里提供侧栏、顶栏、页签、设置抽屉、首页装配态和页面缓存；业务页面、系统页面和宿主路由不属于本包。

## 使用边界

- `frontend/` 分为 `shell/` 与 `page/` 两个内聚切片，目录与导入边界遵循 [Studio 约束](../../../../AGENTS.md#目录与导入边界)；DI 入口仍是 `frontend/di.ts`（`@zjarlin/layout/di`）。
- 布局通过 `@zjarlin/config-center/host` 读取宿主配置，通过 `@ui-kit/host` 读取会话、权限、词条和路由端口，不 import 宿主 `ui/src`。
- 租户选择器、**顶栏菜单搜索 / 主题切换**、菜单管理层和菜单排序能力通过 `extensions.ts` 的**抽象类 token** 贡献（继承 `@zjarlin/cordis-ext` 的 `Contribution`）；顶栏 token 本体是 `@zjarlin/ui-ports/host` 的 `HeaderContribution`，`extensions.ts` 导出同引用别名 `LayoutHeaderContribution`。本包不依赖 `system-tenant` 或 `system-user`。顶栏的主题按钮也必须走该贡献点（`shell/theme-header.ts` + `di.ts` 的 `LayoutHeaderThemeCompiletimePlugin`），**不要再写回 `ShellHeader.vue` 的模板**：壳里只留需要窗口状态或 emit 的三个按钮（全屏 / 设置 / 头像），其余入口一律是贡献项。
- 插件从当前 Fiber 用 `ctx.di.contribute(Token, contribution)` 注册，消费侧一律 `useAll(Token)`。**不建注册表对象、不写 `Map<slot, items>`、不自己 `subscribe`** —— 容器就是那张表，`page-runtime.ts` 早就是这个读法。窄屏后台仍用后台 token；`route.meta.layout === 'mobile'`（源码同文件 `defineOptions({ layout: 'mobile' })`，兼容别名 `v-meta` 的 `layout` / 旧写法 `mobileScreen: true`）或 `defineOptions({ layout: 'mobile' })` 的页面使用独立 `MobileLayout`；`layout: 'fullscreen'` 的页面（大屏驾驶舱）不挂任何壳，只消费 `MobileHeaderContribution`、`MobileNavContribution`、`MobileFooterContribution`。移动页底栏默认关闭：只有 `route.meta.mobileFooter === true`（源码 `defineOptions({ mobileFooter: true })`）才渲染注册型底栏，或在无贡献且宿主已注册 `van-tabbar` 时渲染"主页 / 我的"两个固定项（按路由名 `MobileHome` / `MyPageMobile` 现取地址，目录 URL 由运行期菜单配置决定）—— 两个固定入口、不读导航树，所以不是第二套菜单；有贡献时以贡献的为准。`mobileFooter` 未声明与 `false` 都隐藏。不按屏宽切壳或重复注册。

- **设备身份不写进 URL。** 选壳的三个判据互不重叠：页面形状看 `meta.layout`（源码 `v-meta`）、
  后台壳的窄屏形态看视口断点（`shell/viewport.ts` 的 `MOBILE_QUERY`，唯一一处定义）、
  登录页排版看同一个断点（`/login` 一条地址两套排版，`/m/login` 只是兼容跳转）。新增
  「移动端走这条路」的分支时先问：这是**页面形状**（写 `layout`）还是**设备形态**
  （读断点）？把设备编进地址是旧做法，已退役。
- **入口门按断点挑首页，但壳不按断点变。** `/` 的落点规则是纯函数
  `shell/entry-target.mjs`（窄屏且 `MobileHome` 路由已装配 → 它的地址；否则授权菜单首页；
  都没有 → `/user/profile`），用例在 `tests/shell/entry-target.test.mjs`。页面形状仍只由
  `meta.layout` 决定 —— 手机上打开后台页就是「抽屉 + 后台壳」，不是换一套壳。
- **`?mode=run` 优先于 `meta.layout`。** 运行态呈现（画面 / 大屏投屏）与设备无关，必须在
  `shellOf` 里判成 `fullscreen`；布局包只认 `query.mode === 'run'` 这个参数名，不 import
  `scada-ui`（契约本体在那里，反向引用会成环）。
- **菜单项只算一次。** `useAppShell` 算好 `MENU_ITEMS`（`ComputedRef<NavigationItem[]>`）再注入；`AdminLayout` 与移动端任何导航条都读它。无认证底座可以预先绑定一份 `MENU_ITEMS`，`useAppShell` 在未登录/无认证时保留它，登录后改用会话菜单。禁止在别处再遍历一次导航树 —— 那会多出一个「哪份数据说了算」的问题。显隐唯一判据是后端行的 `visible`（源码 `hidden`），没有 `mobileHidden` 这类字段，也没有按屏宽过滤菜单的写法；守卫是 `feature-package-check` 第十四条。
- **菜单形态是壳的形态，不是第二份菜单。** 桌面三选一（`settings.menuMode`：`side` / `columns` / `top`，实现在 `menuMode.ts` + `ShellSidebar` / `ShellColumnsSidebar` / `ShellHeader` 顶部菜单分支），窄屏一律 `side` 抽屉（`menuModeForViewport`）。新增形态时：切分逻辑写成纯函数并放 `tests/shell/`，不要在三个组件里各写一遍「哪一支是当前项」；默认值必须是 `side`，保证升级前后视觉不变。
- 侧栏菜单右键管理在本包**只有扩展点抽象类**（`extensions.ts` 的 `SidebarMenuAdminContribution` / `SidebarMenuSortContribution` 与 `SidebarMenuSort`）。通用弹层在 `@ui-kit/components/context-menu`，菜单域状态机与装配件在 `@zjarlin/system-user-ui`；本包不 import 系统包，也不复制其中任何一层。
- 主题样式仍由 `@ui-kit/styles/theme.css` 提供，本包只产出布局结构与行为。

## 页面抽象

`frontend/page/page.ts` 提供统一的 `Page` 抽象和四种适配：`ComponentPage`、`MountPage`、`MetadataPage`、`CanvasPage`。
页面身份使用稳定的 `key`，页面来源不再由路由判断。`ComponentPage` 兼容页面包的 `pages.ts` loader；
低代码元数据和画布文档分别交给自己的 renderer，最终都解析成同一个 `PageView`。

`Page` 是 Inversify 的多绑定 token。静态实现用 `@Single(Page)`，宿主构建期页面在路由插件当前 Fiber
里用 `bindInstance(Page, page)`；不要再建模块级页面数组或 `configurePages()` setter。`frontend/di.ts`
会同时装载布局服务和 `ctx.page` 查询接缝，读取时始终从当前容器取值，所以插件卸载后不会残留页面。

`pages.ts` 仍是 `pageCatalog()` 的构建期兼容出口，负责 `v-meta` 采集与菜单同步；它不是第二个运行期页面
注册表。宿主路由会把它的 loader 包装为 `ComponentPage`，元数据页面和画布页面可以走同一条路由宿主。

## 内核插件（`frontend/di.ts`）

本包的内核插件全部住在这里，宿主只写一句 `import '@zjarlin/layout/di'`（宿主注册模块 `ui/src/host/registrations.ts` 会显式 import 它）：

| 插件 | 做什么 |
| --- | --- |
| `布局运行时` | 只发布 `ctx.page` 页面查询接缝（`pageRuntime`）；扩展点不需要运行时服务 |
| `布局扩展` | 把依赖包导出的 `./layout-plugin`（宿主真实注册模块（`ui/src/host/registrations.ts`））投影成市场条目 |
| `顶栏菜单搜索` | `contribute()` 一条 `LayoutHeaderContribution`（`MenuSearchHeader`，`order: 90`）；`MenuSearch` 组件此前全仓 0 处挂载，`Ctrl/Cmd+K` 从未生效 |
| `顶栏主题切换` | `contribute()` 一条 `LayoutHeaderContribution`（`ThemeToggle`，`order: 130`）；这条以前写死在 `ShellHeader.vue` 模板里 |

三条硬约束：

1. **顶栏槽位 token 下沉到 `@zjarlin/ui-ports/host` 的 `HeaderContribution`。** 壳消费它，插件市场入口
   也向它贡献图标（`plugin-market/frontend/header-entry.ts`），因此市场不必 import 布局包；布局仍保留
   对市场的 peer 依赖用于投影 `./layout-plugin`，但不形成包级环。
2. **宿主真实注册模块（`ui/src/host/registrations.ts`） 用动态 `await import()`。** 虚拟模块只存在于 Vite 构建期；顶层 import
   会让 `@zjarlin/layout/di` 在单测 / SSR / 别的构建器里一加载就 `Cannot find module`。
   生成物里只有那个数组，拆成独立 chunk 反而让首屏少几个插件的静态权重。
3. **`vant` 是 peer，不是 dependency。** 组件库必须与页面共用同一份实例，本包自己再装一份会造出
   两套组件注册与两份 CSS（`feature-package-check` 也禁止包写 `dependencies`）。

`布局扩展` 的 `dependsOn` 指向 `@zjarlin/plugin-market/di` 的 `PluginMarketCompiletimePlugin`：
它 `await` 的是 `inject: ['plugin-market']` 的子 Fiber，市场缺席时会变成死等；写成类引用，
缺包时是「缺少依赖」的响亮报错。

## 生命周期

宿主先初始化配置中心，再发现各功能包的 Cordis 服务和布局扩展。`useAppShell`（宿主根组件调用）装配导航并算出 `shellOf`；宿主 `ui/src/App.vue` 按它选 `AdminLayout` / `MobileLayout` / 不挂壳。公开页显式 `layout` 优先于登录态；没有认证端口的底座默认挂后台壳，有认证时公开页/未登录瞬间才默认无壳，受保护页未登录仍先无壳。会话变更销毁旧壳与监听器，后台与业务页互跳不重复装配导航。

布局贡献是容器里的多绑定：`ctx.di.contribute(Token, value)` 把绑定挂在**调用方** Fiber 上，
卸载即摘除；`useAll(Token)` 读全部实现（已按 `Contribution.order` 升序、引用稳定）。
`frontend/di.ts` 不再有 `Single(LayoutRegistry)` 这类登记 —— 没有注册表单例可登记。
应用级服务统一通过项目 DI 解析（`useService(token)` 必选，可选能力传 `{ optional: true }`），
不再逐个 `app.provide` 或在业务组件判空。`MENU_ITEMS`、`OPEN_SETTINGS` 等只属于当前布局树的值保留 Vue 作用域。

## 验证

宿主工作目录执行 `bun run test` 与 `bun run test:catalog`；后者覆盖贡献点的 Fiber 装载/卸载、
`order` 排序与重复 `id` 报错、移动壳和 `expectedIds` 里的布局插件（`布局运行时` / `布局扩展` /
`顶栏菜单搜索` / `顶栏主题切换`）。插件市场入口已迁回市场包，作为默认启用的可卸插件登记。
类型检查和构建按宿主 `ui/AGENTS.md` 的验证环境执行。
