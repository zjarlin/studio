# 应用壳

壳按「一个文件只表达一件事」拆开，`AdminLayout.vue` 只做装配：

## 目录切片

本包遵循 [Studio 目录与导入边界](../../../../AGENTS.md#目录与导入边界)；`frontend/` 只保留两个内聚切片：

| 目录 | 职责 |
| --- | --- |
| `frontend/shell/` | 布局壳：会话选壳、后台壳、移动壳、侧栏、顶栏、页脚、页签条与页签状态、设置抽屉、Logo 与菜单映射 |
| `frontend/page/` | 页面运行期：`Page` 抽象、`PageHost`、`ctx.page` 接缝 |

跨包只使用 `package.json` 声明的公开子路径（例如 `@zjarlin/layout/shell`），
包内组件优先同目录相对引用；不要从外部直接引用 `frontend/shell/` 或 `frontend/page/` 的内部文件。

下表文件均位于 `frontend/shell/`：

| 文件 | 职责 |
| --- | --- |
| `useAppShell.ts` | 选壳 + 会话装配：`shellOf` 决定这一页挂 `AdminLayout` / `MobileLayout` / 不挂壳；宿主 `ui/src/App.vue` 只写这三个分支 |
| `shell/MobileLayout.vue` | 独立移动业务壳：正文 + 可选顶栏 / 导航区 / 底栏（底栏需页面声明 `mobileFooter: true`）；不挂后台侧栏、页签或设置抽屉，不遍历导航树 |
| `AdminLayout.vue` | 装配：导航数据、页签状态、缓存 key、`openSettings` 注入、KeepAlive、把四块拼起来 |
| `ShellSidebar.vue` | 单列侧栏：Logo + `NavigationMenu`，只渲染，跳转 / 排序 / 右键都可由上层 emit |
| `ShellColumnsSidebar.vue` | 双栏侧栏：左栏一级菜单 + 右栏当前一级的子项；`collapsed` 只留左栏 |
| `ShellMenuRail.vue` | 双栏左栏：一级菜单按钮，只 emit 选中项 |
| `menuMode.ts` | 菜单形态与树切分纯函数（形态收敛、一级命中、双栏右列、叶级判定） |
| `ShellHeader.vue` | 顶栏：折叠按钮 + 面包屑 + 贡献块（菜单搜索 / 租户 / 插件市场 / 主题）+ 全屏 / 设置 / 页面助手 / 头像。**壳里只写死三个按钮**：全屏（要 `useShellLayout` 的窗口状态）、设置（`emit('openSettings')` 归 `AdminLayout`）、头像（`UserMenu`）；其余入口一律是贡献项（除租户下拉与头像，其余一律 38px 图标按钮；助手只在 `LayoutHeaderAgentContribution` 有贡献时出现，组件与图标都由贡献方给，壳不引图标库） |
| `ThemeToggle.vue` / `theme-header.ts` | 顶栏主题按钮的组件与它的 `LayoutHeaderContribution`（`id: layout/theme-toggle`，`order: 130`），由 `di.ts` 的内核插件登记（见下节） |
| `MenuSearchHeader.vue` / `menu-search-header.ts` | 顶栏菜单搜索的宿主半边（读 `MENU_ITEMS`、`router.push`、外链兜底）与它的贡献（`id: layout/menu-search`，`order: 90`），同样由 `di.ts` 的内核插件登记；纯展示组件仍是 `@ui-kit/components/navigation-menu` 的 `MenuSearch` |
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
恢复默认（图标校验与解码的唯一实现在 `@zjarlin/ui-foundation/file/logoFile`，1 MB 上限）。`AppIcon.vue` 是左上图标与
设置预览共用的默认图标回退；`settingsSaveState` 把存储失败展示为「当前页面临时生效」。

页面用 `inject<() => void>('openSettings')` 打开设置。导航元数据由宿主路由随页面文件装配，
本包不拥有业务菜单，也不依赖后端账号。

## 菜单形态

桌面壳的菜单形态是**用户偏好** `settings.menuMode`（`@zjarlin/config-center/host`），三选一：

| 值 | 形态 | 组件 |
| --- | --- | --- |
| `side`（默认） | 单列可折叠暗侧栏树 + 顶栏 + 页签 | `ShellSidebar` |
| `columns` | 双栏：左栏一级菜单、右栏当前一级的子项 | `ShellColumnsSidebar` + `ShellMenuRail` |
| `top` | 顶栏「标识 + 一级菜单 + 下拉子树」，无侧栏 | `ShellHeader` 的顶部菜单分支 |

三条约束：

1. **一份菜单数据。** 三种形态读的都是 `MENU_ITEMS`（`useAppShell` 算一次的那份）；形态只决定
   「在哪画」，不决定「哪条菜单可见」。显隐仍然只认后端行的 `visible`（`feature-package-check` 第十四条）。
2. **窄屏只认单列抽屉。** `menuModeForViewport()` 在 `isMobile` 时把三种形态统一成 `side`：
   抽屉里放不下双栏，顶栏也排不开一排一级菜单。这是壳的响应式，不是第二套菜单显隐。
3. **默认值保持原样。** `menuMode` 默认 `side`，历史缓存里没有这个键（或存了未知值）时由
   `normalizeShellMenuMode()` 收敛回 `side`，升级不会改变既有站点的样子。

点击策略在 `menuMode.ts` 的纯函数里：目录节点（有子项）只切列 / 展开浮层，不跳转 ——
它们的 id 是目录路径，直接 `push` 会落 404；`/iot` 也不会误命中 `/iot-x`（按路径段比较）。

## 自动装配

布局扩展点**就是容器里的多绑定 token**，没有第二个注册表对象。每个槽位是一个抽象类
（`extensions.ts` 的 `LayoutHeaderContribution` / `LayoutHeaderAgentContribution` / `SettingsTabContribution` …），继承
`@zjarlin/cordis-ext` 的 `Contribution`：

| 环节 | 写法 |
| --- | --- |
| 声明 | 抽象类（`abstract class X extends Contribution`） |
| 注册 | `ctx.di.contribute(Token, value)`（插件 Fiber 内，随卸载回收）或 `@Single(Token)`（模块求值期，随进程） |
| 消费 | `useAll(Token)`（`@zjarlin/cordis-ext/frontend/vue`），返回已按 `order` 升序的 `ComputedRef` |

这样做是为了「一张表」：`frontend/page/page-runtime.ts` 早就在用 `ctx.di.getAll(Page)`，布局若再自建
`Map<slot, items>` + `add/getAll/subscribe`，同一个容器就有两套读写方式，装卸语义要各自维护一遍。
现在装卸全由 Cordis Fiber 负责，布局包不再持有任何可变状态集合。

| 插件 | 定义在 | 作用 |
| --- | --- | --- |
| `布局运行时` | **本包** `frontend/di.ts` | 只提供 `ctx.page` 页面查询接缝（`Page` 的 `getAll` 视图） |
| `布局扩展` | **本包** `frontend/di.ts` | 把 宿主真实注册模块（`ui/src/host/registrations.ts`） 的每项注册成市场条目并装载，注册动作落在各自 Fiber 上 |
| `顶栏菜单搜索` | **本包** `frontend/di.ts` | 把 `MenuSearchHeader` 作为一条 `LayoutHeaderContribution`（`order: 90`）`contribute()` 进容器；`MenuSearch` 组件以前在 ui-kit 里但全仓 0 处挂载，`Ctrl/Cmd+K` 从来没生效过 |
| `顶栏主题切换` | **本包** `frontend/di.ts` | 把 `ThemeToggle` 作为一条 `LayoutHeaderContribution`（`order: 130`）`contribute()` 进容器；这条以前是 `ShellHeader.vue` 模板里写死的 `<button>` |

五个插件都继承 `CompiletimePlugin`，市场卡片直接读类上的 `manifest`。`Vant` 曾在这里，现已迁到真正消费它的
`@zjarlin/mobile-ui/di`（那时属于「主包替业务包装依赖」，桌面宿主也被迫挂上整套移动组件库）。**宿主一行都不用写** ——
`@zjarlin/layout/di` 被 import 就全部生效（宿主真实注册模块（`ui/src/host/registrations.ts`）会显式 import 它）。

顶栏槽位 token 统一在 `@zjarlin/ui-ports/host` 的 `HeaderContribution`，`LayoutHeaderContribution` 是同一类引用的兼容别名。
`@zjarlin/plugin-market` 仍是本包 peer（`布局扩展` 用它投影 `./layout-plugin`），但插件市场入口本身已迁回市场包：
它通过中性槽位贡献 `PluginMarketLauncher`，不再需要壳替它接线，也不形成 `layout ↔ plugin-market` 的包级环。
宿主真实注册模块（`ui/src/host/registrations.ts`）用动态 `await import()`：虚拟模块只存在于 Vite 构建期，
顶层 import 会让本包的 DI 入口在单测 / SSR / 别的构建器里一加载就 `Cannot find module`。`vant` 同理是
peer 不是 dependency —— 组件库必须与页面共用同一份实例。

存量 `./layout-plugin` 由 `布局扩展` 装载。新旧两种扩展都只做一件事：`ctx.di.contribute(Token, contribution)`。
`AdminLayout` 不接收业务组件 props。

注册布局贡献的插件必须使用当前宿主的 Cordis 根与容器；`contribute()` 挂在**调用方** Fiber 上，
所以插件卸载后顶栏按钮、设置页签都会跟着消失，不需要手工反注册。

### 给右上角加一个组件

在功能包的 `./di` 入口声明或导出下面的类，让 UI 宿主直接依赖该包。不动 `AdminLayout.vue` 或 `main.ts`：

```ts
import { Single } from '@zjarlin/cordis-ext/frontend'
import { MarketPluginStarter, type PluginContext } from '@zjarlin/plugin-market/shared'
import { HeaderContribution } from '@zjarlin/ui-ports/host'
import MyButton from './MyButton.vue'

class ExampleHeaderContribution extends HeaderContribution {
  readonly id = 'example/header'
  readonly component = MyButton
  override readonly order = 120
}

@Single(MarketPluginStarter)
export class ExampleHeader extends MarketPluginStarter {
  readonly manifest = { id: 'example/header', name: '快捷入口', description: '在顶栏显示快捷入口。', builtIn: true }
  override readonly inject = ['di']

  apply(ctx: PluginContext): void {
    ctx.di.contribute(HeaderContribution, new ExampleHeaderContribution())
  }
}
```

同一个 `apply(ctx)` 还可以 `ctx.di.contribute(SettingsTabContribution, tab)`。按钮和页签归同一个
Fiber，释放时一起消失。`AdminLayout` / `ShellHeader` 用 `useAll(...)` 订阅容器变化，不需要刷新，
也不需要谁去 `provide` 一个注册表。`builtIn: true` 随宿主启动和释放；省略时由用户在市场安装、卸载。
存量例子见 [system-tenant 的顶栏贡献](../../system/system-tenant/frontend/layout-plugin.ts)（`./layout-plugin`
形态）与[插件市场入口](../plugin-market/frontend/header-entry.ts)（`HeaderContribution`，`order: 120`，默认启用但可卸载）。

**顶栏图标位按「目的地」分配，不按「功能」分配。** 一个目的地只有一个入口：设置中心已经由壳的
齿轮按钮打开，「某个设置页签」就**不要**再贡献一个顶栏按钮 —— 两个图标点开同一个抽屉的同一个页签，
用户只会以为系统里有两份设置（真实缺陷见 `ui/test/settings-tabs.test.ts` 头部；设置页签现在由 `frontend/shell/settings-tabs.ts` 注册）。
要缩短路径就改页签标题/顺序，或在页面内用 `useService(OPEN_SETTINGS)` 打开它（页面内动作不是壳的入口）。

**不要用 `@Single(Token)` 写运行期贡献。** `InversifyUi` 构造时会把当时的 `@Single` 注册表
一次性装进容器，之后再求值的模块不会补登记（实测：bridge 之后 import 的 `@Single` 既不在容器里、
也不出现在 Cordis 服务名上）。市场插件、`./cordis-plugin`、`./layout-plugin` 都是运行期装载的，
只能用 `contribute()`；写错的症状是「装上了但界面不出现」，类型检查全绿。

### 移动端插槽

**由页面选壳，不由设备选壳。** 普通后台页在手机上仍是窄屏 `AdminLayout`，保留后台的设置和抽屉。
现场业务页面在**同文件的 `defineOptions`** 里声明（菜单页面的路由是运行期按数据库行动态挂载的，
采集器会把这份声明写进 `route.meta`，所以这是唯一的落点）：

```vue
<script setup lang="ts">
defineOptions({ name: 'FieldTask', layout: 'mobile' })
</script>
<template>
  <FieldTaskView v-meta="{ parentName: '现场作业', name: '现场任务' }" />
</template>
```

旧写法 `v-meta="{ mobileScreen: true }"`（或 `v-meta` 里的 `layout`）采集期仍然读，但
`feature-package-check` 第九条会报错 —— 别让兼容别名变成事实源。

两条路的优先级：`route.meta.layout`（旧写法 `mobileScreen === true`）优先，其次看页面组件的
`layout` 选项（只有手写路由的裸组件读得到），都没有就是 `AdminLayout`。公开页的显式形状
优先于登录态：明确写 `layout: 'admin'`，未登录也保留顶栏、侧栏与设置入口；受保护页在未登录
瞬间仍先无壳，等宿主守卫跳登录，不提前闪出一副可操作的导航。
移动壳不挂管理侧栏、页签、设置或租户切换器，不默认加标题或返回按钮。布局选择不改变当前 URL；可分享的业务状态仍由页面从 `params/query/hash` 读取。

### 无认证底座

`ui-ports` 在宿主没装 `system-auth` 时会给出恒为 `false` 的 `hasSession()`；那是
「没有认证能力」，不是「必须去登录」。`shellSelection.ts` 用 `isHostAuthConfigured()` 区分
两者：无认证底座的路由（包括可停留的入口门）默认挂 `AdminLayout`，宿主可绑定静态
`MENU_ITEMS`，设置中心仍从顶栏打开；有认证的入口门仍先无壳，等 `HomeEntry` 跳首页，避免闪壳。
有认证端口的宿主才把未登录与公开页默认判成 `fullscreen`。公开页也可以在路由
`meta.layout` 中显式声明 `admin`，把带壳意图写清楚，而不用伪造一个已登录会话。

### 三件不同的事，别混着理解

| 问题 | 判据 | 落点 |
| --- | --- | --- |
| 这一页的**形状**是后台还是单列 | 页面自己的 `defineOptions({ layout })`（`admin` / `mobile` / `fullscreen`；`v-meta` 是兼容别名） | 路由 `meta.layout` → `useAppShell` 的 `shellOf` |
| 后台壳在窄屏长什么样 | 视口断点 `MOBILE_QUERY`（`< md`，即 `<= 767.9px`） | `AdminLayout` 把侧栏变抽屉、菜单固定单列 |
| **登录页**用哪套排版 | 同一个视口断点 | `/login` 一条地址，`LoginRoute.vue` 选双栏或单列 |
| 进站先落到**哪一页** | 同一个视口断点 + 授权 | `HomeEntry.vue` → `entry-target.mjs`：窄屏且授权里有 `/m/home` 就先看它，否则看授权菜单首页 |

前两行是「页面自己说了算」，后两行是「设备说了算」。**「落在哪一页」与「这一页长什么样」
是两件事**：手机上也可能要打开后台页（侧栏收抽屉、能正常用），所以 `layout` 绝不按屏宽变，
只有入口门在挑首页时读取断点。落点规则是纯函数 `entry-target.mjs`，用例在
`tests/shell/entry-target.test.mjs`；没有移动首页（未装 `mobile-ui` 或该角色未授权）时退回
授权菜单首页，不会把人送进 404。**设备身份不写进 URL**：旧的 `/m/login`
把「你在手机上」编码进地址前缀，于是手机上打开别人转发的桌面链接就落错一屏，桌面打开
`/m/login` 又是单列纵排。现在 `/login` 一条地址、两套排版，`/m/login` 只做兼容跳转
（保住历史书签里的 `redirect`）。

断点常量只有一处定义：**`@zjarlin/ui-kit/shared/viewport`** 的 `MOBILE_QUERY`
（`(max-width: 767.9px)`）与 `createViewportMobile()`。本包的 `frontend/shell/viewport.ts`
只是转发 + 一个 `useIsMobile()` 生命周期适配；`useShellLayout`（壳内）、登录页（壳外）、
入口门（`HomeEntry`）、以及 ui-kit 的 `Descriptions`（读宿主视口端口 `HOST_VIEWPORT`）
读的都是它 —— 各写一份 `matchMedia('(max-width: 767px)')` 时改一处漏一处不会报错，
症状是「手机进了壳、登录页却还是双栏」。

`767.9` 不是凑数：它与 UnoCSS `presetWind3` 的 `md` 断点（768）逐字互补。

| 写法 | 生成的媒体查询 | 语义 |
| --- | --- | --- |
| `md:grid-cols-2` | `@media (min-width: 768px)` | 宽屏（≥ 768） |
| `lt-md:hidden` / `max-md:hidden` | `@media (max-width: 767.9px)` | 窄屏（< 768） |
| `MOBILE_QUERY`（JS） | `matchMedia('(max-width: 767.9px)')` | 必须与上一行完全一致 |

写成 `767` 会让 `767 < w <= 767.9` 出现「CSS 说是桌面、JS 说是手机」的分裂结论
（分数 DPR、浏览器缩放、Windows 显示缩放下真实存在），症状是壳按手机排版而组件仍按桌面。
`tests/shell/viewport.test.mjs` 对着仓库里的字面量断言守着这条；**新代码不要写 `@media`
像素值**，一律用 UnoCSS 变体（`md:` / `lt-md:` / `max-md:` / `sm:` / `lg:` …）。确有非标准
断点（容器查询、第三方容器的固有宽度）时加 `/* breakpoint-ok: <原因> */` 豁免，
`bun run --cwd ui check:breakpoints` 会在基线之外拦住新增的私货。

### 运行态：`mode=run` 不挂壳

运行态呈现（组态画面 / 大屏投屏）由 `?mode=run` 表达，它是**与设备无关**的：同一条链接在
手机上和大屏上打开都不挂壳，整页吃满视口。判据在 `shellOf` 里（`useAppShell`）优先于
`meta.layout` —— 这一页在设计态是后台壳里的一页，在运行态是「正在被播放的那一张画面」。

布局包只认 `query.mode === 'run'` 这一个参数名，不 import `scada-ui` 的
`runtime-presentation.mjs`（那是契约的本体，反向引用会造出 `layout ← 业务包` 的上行边）。

在上面的 `@Single(MarketPluginStarter)` 类的 `apply(ctx)` 内直接贡献移动壳专用的 token。两端共用同一个 Cordis 容器，但不混用 token；`visible` 不匹配时连组件都不创建：

```ts
class FieldActionsContribution extends MobileFooterContribution {
  readonly id = 'example/field-actions'
  readonly component = FieldActions
  override readonly order = 10
  readonly visible = (route: RouteLocationNormalizedLoaded) => route.name === 'ExampleFieldTask'
}

ctx.di.contribute(MobileFooterContribution, new FieldActionsContribution())
```

`MobileHeaderContribution` / `MobileNavContribution` / `MobileFooterContribution` 从
`@zjarlin/layout` 导入。三个是**三个独立 token**而不是「一个 token + 字段区分」：注册时的类型就
决定了它落在哪个区域，不存在「注册到导航区却渲染在底栏」的错位。`useAll` 已按 `order` 升序，
卸载 starter 自动回收。空区域不占高度。自建宿主直接组合 `MobileLayout` 时可用 Vue 的 `#header`、`#nav`、默认槽、`#footer` 替换对应区域；路由模式下默认槽就是 `RouterView`。未附移动端实机截图：业务内容由页面与插件提供，真实浏览器截图需在 182 验收。

#### 移动端没有第二套菜单，也没有第二套显隐

这是本包最容易做错的一处，所以写成硬约定：

- **移动壳默认不挂菜单。** `MobileLayout` 只有四个位置：可选顶栏 `MobileHeaderContribution`、可选导航区 `MobileNavContribution`、正文、可选底栏 `MobileFooterContribution`。现场页多数只有一个任务，多一条菜单就是多一层「点错」的机会。
- **底栏默认关闭。** 页面在自己的 `defineOptions` 显式声明 `mobileFooter: true` 才显示底栏；没有注册型贡献时，若宿主已注册 `van-tabbar`，则渲染“主页 / 我的”两个固定项（`/m/home`、`/m/me`）。它只有两个固定入口、不读导航树，因此不是“第二套菜单”；有注册型底栏贡献时以注册的为准，两者不会同时出现。
- `mobileFooter` 未声明与 `false` 都隐藏该页的默认 Tabbar 和注册型底栏；需要底栏的页面必须显式写 `true`。
- **要菜单就读同一份。** `useAppShell` 把导航树 → 菜单项算**一次**，经 `MENU_ITEMS` 注入。后台侧栏（`AdminLayout` → `ShellSidebar`）与移动端任何导航条读的都是这同一个 `ComputedRef<NavigationItem[]>`；插件里 `useService(MENU_ITEMS, { optional: true })` 即可，不需要、也不允许自己再遍历一次菜单树。
- **显隐只有一个判据：后端菜单行的 `visible`（源码 `v-meta` 的 `hidden`）。** 不存在 `mobileHidden` / `hideOnMobile` / `desktopOnly` 这类字段：同一行在两端有两种含义时，源码里看着「手机不显示」、库里却是 `visible = true`，管理员改它没有效果，排查必然误判成采集器漏字段。守卫在 `feature-package-check` 第十四条（`checkSingleMenuVisibility`）。
- 移动端想少一个入口：不贡献 `MobileNavContribution`，或贡献的组件里不渲染那一条。**不要**给菜单行加字段，也**不要**在菜单渲染处按屏宽过滤 —— 屏宽决定「这个壳长什么样」，不决定「这条菜单存不存在」。

```ts
// 现场导航条：贡献一条 MobileNavContribution，菜单数据读 MENU_ITEMS（与后台侧栏同一份）
class FieldNavContribution extends MobileNavContribution {
  readonly id = 'field/nav'
  readonly component = FieldNav
}
ctx.di.contribute(MobileNavContribution, new FieldNavContribution())
```

```ts
// FieldNav.vue 里
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
const items = useService(MENU_ITEMS, { optional: true })   // 就是后台侧栏读的那一份
```

## 统一 Page

页面运行期统一使用 `Page`：

```ts
import { Single } from '@zjarlin/cordis-ext/frontend'
import { CanvasPage, Page } from '@zjarlin/layout'
import CanvasRenderer from './CanvasRenderer.vue'

@Single(Page)
export class PublishedCanvasPage extends CanvasPage {
  constructor() {
    super({
      key: 'scada/published',
      renderer: CanvasRenderer,
      load: (context) => loadPublishedDocument(context),
      meta: { component: 'scada/published' }
    })
  }
}
```

实际功能包把页面类从自己的 `./di` 入口导入并用 `@Single(Page)` 登记。普通 `.vue` 页面继续由
`pages.ts` 导出，宿主会在路由插件中自动包装成 `ComponentPage`；低代码元数据和画布文档只需提供
对应 renderer，路由和布局不再分辨来源。`pages.ts` 因此只承担构建期 `v-meta` 采集，不承担第二套运行期注册。

## 多页签与页面缓存

页签身份是 `route.path`（`shell/pageTabs.mjs` 的 `tabKeyOf`），不是 `route.fullPath`：同一个页面里的 query 变化（组态工作台的 `tool` / `view` / `dash`）只更新该页签的落点，不新开页签。`upsertTab / withPinnedHome / applyTabCommand / closeTab` 都是纯函数，`tests/shell/pageTabs.test.mjs` 覆盖。

`KeepAlive` 的缓存 key 同样按页面身份算（`cacheKeyOf`），**不能**用 `fullPath`：组态工作台每切一次工具就换一个 `fullPath`，会在 `KeepAlive` 里堆出多个同名实例，每个实例各持一份 `tool` / 选中画面，路由一变它们全部 `onActivated`，各自把「自己那份」写回 URL，形成乒乓（点一下「大屏」会连着在 `drawing → dashboards → workshop` 之间跳）。

页面若确实以 query 区分「另一条记录」（典型是同类目下的不同详情，例如 `?id=`），在组件里声明即可：

```ts
defineOptions({ name: 'InfraJobLog', cacheQueryKeys: ['id'] })
```

也可以在路由 `meta.cacheQuery` 里声明（优先级更高）。默认不声明 = query 完全不参与缓存身份。路由名同样参与 key，且 `not-found` / `login` 不入缓存 —— 菜单路由是异步装配的，首帧可能先命中兜底路由，与真实页面同 path。

## 顶栏页面助手槽位

`LayoutHeaderAgentContribution` 是本包**唯一一个不按 `order` 排队、只渲染第一条**的槽位，位置固定在头像左侧。

它当初从 `LayoutHeaderContribution` 里单列出来，是因为两处规格不同：

1. **位置是规格**：`设置 → 助手 → 头像` 的顺序有几何断言（`ui/scripts/menu-admin.e2e.mjs`），混进普通贡献列表会随他人的 `order` 漂移；
2. **需要页面事实**：助手要 `scopeKey` / `identityKey` / `pageTitle` / `context`，只有壳算得出来，壳把算好的值透传。

**实现方是 `system-agent`（`system`），不是本包。** 本包在 `common`，`common` 不得反向依赖 `system` ——
所以壳只声明「这里有一个槽」，由 `system-agent` 的 `./layout-plugin` 通过
`ctx.di.contribute(LayoutHeaderAgentContribution, contribution)` 填进来，连图标都由贡献方给（`icon`）。
未安装时 `useAll` 为空，顶栏少一个图标，其余功能不受影响。

同理，助手读的**注册表**（页面用 `usePageAgent` 注册工具的那个）也由那条布局插件
`bindInstance` 进容器，不由壳 `provide` —— 壳不该知道页面助手的存在。

## 顶栏租户切换器

数据隔离只有租户一个维度（业务「项目」`iot_project` 已退役）。`system-tenant` 通过 `./layout-plugin`
`contribute()` 一条 `LayoutHeaderContribution`，`AdminLayout` 只从容器读贡献，不接收业务组件参数。宿主不存第二份当前租户状态 —— 真相源是会话里的 `visitTenantId`（没写过时等于会话租户 `tenantId`）。

- 只在后台壳的顶栏渲染；组件自己再按 `GET:/system/tenant/**` 或超管收敛，没权限时整个下拉不出现。
- 切换只调 `setVisitTenantId(id)` 写会话：它递增 `sessionRevision`，组态画布的 `identityRevision` 随之重连，`KeepAlive` 里的旧实例也一并退场。
- `pageCacheKey` 里带上了 `getVisitTenantId()`：切租户后页面按新租户重新取数。只加 `watch` 不够——列表、选中项、草稿都是实例级状态，复用实例必串。
- URL 不再承载项目：组态工作台只在 query 里保留 `tool` / `view` / `dash` / `mode` / `standalone`，租户走请求头 `tenant-id` / `visit-tenant-id`。

## 顶栏菜单搜索

顶栏最左边那个放大镜是 `Ctrl/Cmd+K` 的菜单搜索入口，同样是一条普通的 `LayoutHeaderContribution`：

| 环节 | 落点 |
| --- | --- |
| 声明 | `frontend/shell/extensions.ts` 的 `LayoutHeaderContribution` |
| 纯展示组件 | `@ui-kit/components/navigation-menu` 的 `MenuSearch.vue`（只 `emit('select', id)`，不跳转、不读权限） |
| 宿主半边 | `frontend/shell/MenuSearchHeader.vue`：读 `MENU_ITEMS`（与侧栏、移动导航条同一份），点中后 `router.push(id)`；外链兜底 `window.open` |
| 注册 | `frontend/shell/menu-search-header.ts` 的 `MenuSearchHeaderContribution`，由 `frontend/di.ts` 的 `LayoutHeaderMenuSearchCompiletimePlugin` 在 `apply` 里 `contribute()` |
| 消费 | `AdminLayout` → `ShellHeader` 的 `useAll(HeaderContribution)`（`LayoutHeaderContribution` 是同引用别名） |

`order = 90`：排在租户选择器（100）之前，是右侧操作区最左边的入口（「先找再说」）。壳里写死的按钮
仍然只有全屏 / 设置 / 头像三个 —— 搜索需要导航数据与 `router`，属于贡献项，不该写回模板。

为什么不在 `ShellHeader.vue` 里直接挂 `MenuSearch`：那样「顶栏加一个入口」又多出一种写法
（模板 vs 贡献），且壳要替搜索解决菜单树与跳转。现在壳只按 `order` 渲染贡献，`MENU_ITEMS` 的
读取与路由跳转都留在本包壳层。

注意两处实现细节：

- **`MenuSearch.vue` 按文件路径直取**，不走 `@ui-kit/components/navigation-menu` 的 barrel：那个 barrel
  同时 re-export `<script lang="tsx">` 的 `NavigationMenu.vue`，宿主 `vitest.catalog.config.ts` 没装 JSX
  插件，值导入一次就会让用例在收集阶段挂成 `Failed to parse source … invalid JS syntax`。
- 菜单树为空（独立预览、截图夹具）时整条贡献渲染成空 `<span>`：没有可搜的东西就不画一个点了没反应的按钮。

**系统管理下的菜单会带「（已弃用）」后缀。** 这是 `markDeprecatedSystemMenus()` 在菜单装配期追加的
（平台已退役业务项目维度），搜索结果按名称匹配，所以看到后缀是既有行为，不是搜索组件加的。

## 顶栏主题切换

顶栏的深色 / 浅色按钮是一条普通的 `LayoutHeaderContribution`，不是壳模板里的写死按钮：

| 环节 | 落点 |
| --- | --- |
| 声明 | `frontend/shell/extensions.ts` 的 `LayoutHeaderContribution` |
| 组件 | `frontend/shell/ThemeToggle.vue`（读 `settings.dark`，与设置抽屉、登录页改的是同一份宿主偏好） |
| 注册 | `frontend/shell/theme-header.ts` 的 `ThemeToggleHeaderContribution`，由 `frontend/di.ts` 的 `LayoutHeaderThemeCompiletimePlugin` 在 `apply` 里 `contribute()` |
| 消费 | `AdminLayout` → `ShellHeader` 的 `useAll(HeaderContribution)`（`LayoutHeaderContribution` 是同引用别名） |

`order = 130`：贡献块内部的顺序是菜单搜索 `90` → 租户 `100` → 插件市场 `120` → 主题 `130`，主题因此落在贡献块末尾、
写死的全屏 / 设置之前 —— 与改造前模板里的位置逐位一致（`ui/scripts/verify-plugin-market-header.mjs`
有几何断言，`ui/test/header-theme-contribution.test.ts` 另有「壳里不许再画一遍」的源码断言）。

为什么不让业务包贡献它：主题是**壳自己的**能力（`settings.dark` 属于宿主偏好），不是某个功能包的
业务入口；本包在 `common`，只有它能在不引入任何业务依赖的前提下装上这个按钮。生命周期仍是
`@Single(CompiletimePlugin)` + `apply()` —— 主题不随业务包装卸，但**注册方式**与业务贡献完全一致，
这才是这条扩展点存在的意义。

## 侧栏右键菜单管理

侧栏能力通过 `SidebarMenuAdminContribution` 与 `SidebarMenuSortContribution` 两个 token 注册。`system-user` 通过 `./layout-plugin` 自动注册右键管理层（`SidebarMenuAdminLayer`，接视图管理同一张 `MenuForm`）和排序工厂；`AdminLayout` 不 import 系统页面，没有插件时导航保持只读。单列侧栏、双栏左栏与顶栏菜单都把命中节点交给同一个管理层；扩展返回 `true`（确实有权且有命令可弹）时才阻止浏览器原生菜单，静态节点/只读底座继续显示原生菜单。导航树到菜单项的映射（含 `data.menuId/menuType/menuParentId` 透传）仍在 `menuItems.ts`。

本包只定义两个扩展点的**抽象类**（`SidebarMenuAdminContribution` / `SidebarMenuSortContribution`，连同
`SidebarMenuSort` 形状都在 `extensions.ts`），不承载实现 —— 抽象类而不是 `interface`，因为 `interface`
编译后被擦除，没法当 `contribute()` / `getAll()` 的查询键：

- 定位、关闭与命令回传这类与业务无关的弹层在 `@ui-kit/components/context-menu`；
- 「哪条菜单、能不能改、点的是哪个命令」在 `@zjarlin/system-user-ui` 的 `frontend/components/sidebar-menu-admin-layer/`（目录名带 `host`：它是接宿主的装配件，不是另一份弹层实现）；
- 表单与刷新数据通道在系统页面包，本包不 import 它们。

这样 `layout` 既不需要知道菜单语义，也不会因为系统包而挡住「不装系统包也能用导航」这件事。

## 页签状态

多页签状态（身份、固定首页、批量关闭、刷新计数）收在 `shell/usePageTabs.ts`，纯函数仍在 `shell/pageTabs.mjs`；布局只渲染并转发命令。

## 设置中心扩展

设置页签通过 `SettingsTabContribution` 这个 token 贡献，配置数据本身通过设置中心的
`CustomConfig<T>` 注册；两者分离，页签只负责 UI，配置只负责默认值、归一化和用户偏好持久化。
在插件的 `apply(ctx)` 中调用 `ctx.di.contribute(SettingsTabContribution, contribution)`，卸载插件时页签自动回收；
`SettingsDrawer.vue` 用 `useAll(SettingsTabContribution)` 读，只对 `public` / `visible` 做过滤，不排序（已排好）。


## 双栏侧栏形态

双栏侧栏的左栏是根级导轨：标签竖排，图标按位置轮换色相；右列仍渲染当前一级的子菜单。
