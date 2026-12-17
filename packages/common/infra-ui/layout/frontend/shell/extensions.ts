/**
 * 布局扩展点：**每个槽位一个 Inversify 多绑定 token**。
 *
 * 这里不再有注册表对象，也没有第二张 Map：
 *
 * | 环节 | 实现 |
 * | --- | --- |
 * | 声明 | 本文件的抽象类（`LayoutHeaderContribution`、`SettingsTabContribution` …） |
 * | 注册 | `@Single(Token)`（模块求值期）或 `ctx.di.contribute(Token, value)`（插件 Fiber 内） |
 * | 消费 | `useAll(Token)`（`@zjarlin/cordis-ext/frontend/vue`），已按 `order` 升序 |
 *
 * 这条约束的理由是「一张表」：以前这里有个 `LayoutRegistry` 自建
 * `Map<slot, items>`，`add()` / `getAll()` / `subscribe()` 各写一遍，而同一个包的
 * `page-runtime.ts` 走的是 `ctx.di.getAll(Page)` —— 同一个容器两套读写方式，
 * 装卸语义还得各自维护。现在只有容器一张表，装卸由 Fiber 负责。
 *
 * 槽位之间**不共享 token**：`MOBILE_HEADER` / `NAV` / `FOOTER` 形状相同，但语义是三个
 * 独立的扩展点，共用一个 token 会让「这个导航条」和「那个底栏」互相串。
 */
import type { Plugin } from '@deepseek-ai/cordis'
import { Contribution } from '@zjarlin/cordis-ext/frontend'
import { HeaderContribution } from '@zjarlin/ui-ports/host/header'
import type { NavigationItem, NavigationMove } from '@zjarlin/navigation/menu'
import type { Component } from 'vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'

export { MENU_ITEMS, OPEN_SETTINGS } from '../../shared/index.ts'

/**
 * 业务布局插件的最小公共入口类型（就是 Cordis 的对象插件）。
 *
 * 它不描述「怎么注册贡献」：注册只有 `ctx.di.contribute()` 一条路，形状由上面的
 * 抽象类约束。这里只用来标 `./layout-plugin` 导出的那个对象 —— 虚拟模块
 * 宿主真实注册模块（`ui/src/host/registrations.ts`） 的数组元素类型。
 */
export type LayoutPlugin = Plugin

/**
 * 顶栏扩展点（兼容别名）。
 *
 * token 的唯一声明在中性宿主端口 `@zjarlin/ui-ports/host` 的 `HeaderContribution`：
 * 壳与插件市场都向下依赖 ui-ports，因此“市场向底座贡献右上角图标”不再需要
 * 壳 ↔ 市场互相 import。这里导出同一个类引用，旧代码的
 * `extends LayoutHeaderContribution` / `contribute(LayoutHeaderContribution, ...)`
 * 与壳消费的 `HeaderContribution` 是同一张多绑定表。
 */
export { HeaderContribution as LayoutHeaderContribution }

/**
 * 顶栏**页面助手**槽位：整个壳里只有一处，几何位置固定在头像左侧。
 *
 * 单列一个 token 而不是复用 {@link LayoutHeaderContribution}，是因为它有两处不同：
 *
 * 1. **位置是规格**：`设置 → 助手 → 头像` 有几何断言（`ui/scripts/menu-admin.e2e.mjs`），
 *    混进普通贡献列表就会随他人的 `order` 漂移；这里由 `ShellHeader` 按固定槽位渲染。
 * 2. **需要页面事实**：助手要拿到 `scopeKey` / `identityKey` / `pageTitle` / `context`，
 *    这些只有壳算得出来。壳把已算好的值透传给它，实现方不必自己再遍历一遍路由与会话。
 *
 * 为什么不由壳直接 import 助手：助手属于 `system-agent`（AI 能力集中在那儿），
 * 而本包在 `common` —— `common` 不得反向依赖 `system`。壳只声明「这里有一个槽」，
 * 谁来实现、实现里用哪种模型协议，都由 `system-agent` 自己决定（`./layout-plugin`）。
 * 未安装时 `useAll` 为空，顶栏少一个图标，其余功能不受影响。
 */
export abstract class LayoutHeaderAgentContribution extends Contribution {
  abstract readonly component: Component
  /** 顶栏形态的图标组件，由实现方注入（本包不依赖任何图标库）。 */
  abstract readonly icon: Component
}

/**
 * 移动业务壳的扩展点基类（顶栏 / 导航区 / 底栏）。
 *
 * 三个子类各自是一个 token，而不是一个 token + 字段区分：注册时的类型就决定了
 * 它落在哪个区域，不存在「注册到导航区却渲染在底栏」的错位。
 */
export abstract class MobileLayoutContribution extends HeaderContribution {
  readonly visible?: (route: RouteLocationNormalizedLoaded) => boolean
}

/**
 * 移动壳的导航区（可选）。默认空着 —— 现场页多数只有一个任务；要挂导航条就在这里注册。
 *
 * 注册的组件若需要菜单数据，`useService(MENU_ITEMS, { optional: true })`（后台侧栏读的同一份），
 * 所以显隐只有一个判据：后端行的 `visible`（源码 `v-meta.hidden`）。移动端想少一个入口，
 * 是「不注册这个导航条」或「注册时不渲染那个条目」，而不是给菜单行加一个只有一端认识的
 * 字段 —— 那会让同一行在两端有两种含义。
 */
export abstract class MobileHeaderContribution extends MobileLayoutContribution {}
export abstract class MobileNavContribution extends MobileLayoutContribution {}
export abstract class MobileFooterContribution extends MobileLayoutContribution {}

declare module 'vue' {
  interface ComponentCustomOptions {
    /** 路由页面通过 defineOptions 选壳，默认是管理后台。 */
    layout?: 'admin' | 'mobile'
  }
}

/**
 * 管理壳的覆盖层扩展点：贡献没有可见 DOM 的组件（告警弹窗、全局监听器）。
 *
 * 不复用顶栏槽位：顶栏组件受布局约束（头像、助手的固定几何位置），覆盖层组件
 * 需要的是「始终挂载、不参与布局」的生命周期。未安装时 `useAll` 为空，壳不变。
 * 沉浸式展示页不走 AdminLayout，天然不挂载。
 */
export abstract class LayoutOverlayContribution extends Contribution {
  abstract readonly component: Component
}

/** 侧栏右键管理扩展点。业务包通过这个 token 注入菜单管理层。 */
export abstract class SidebarMenuAdminContribution extends Contribution {
  abstract readonly component: Component
}

/** 侧栏排序扩展点。业务包通过这个 token 注入排序工厂。 */
export abstract class SidebarMenuSortContribution extends Contribution {
  abstract readonly create: (onSaved: () => void | Promise<void>) => SidebarMenuSort
}

/** 侧栏菜单管理组件的公开句柄：宿主右键菜单调它打开「编辑这条菜单」。 */
export interface SidebarMenuAdminHandle {
  /** 真正打开菜单时返回 true；无身份 / 无权限时返回 false，让浏览器原生菜单继续出现。 */
  open: (item: NavigationItem, event: MouseEvent) => boolean
}

export interface SidebarMenuSort {
  readonly canDrag: (item: NavigationItem) => boolean
  readonly canDrop: (move: NavigationMove) => boolean
  readonly move: (move: NavigationMove) => void | Promise<void>
}

/**
 * 设置中心的页签贡献。
 *
 * 这里只描述「页签如何出现」；插件配置的默认值、归一化与命名空间由
 * `@zjarlin/config-center/shared` 的 `CustomConfig<T>` 描述。拆开两种类型是为了
 * 避免业务包既导入同名接口又导入了另一个同名接口时，只能靠来源路径猜语义。
 */
export abstract class SettingsTabContribution extends Contribution {
  abstract readonly title: string
  abstract readonly component: Component
  readonly description?: string
  /** 登录前也允许展示。没有显式声明的业务设置仅在登录后的抽屉中出现。 */
  readonly public?: boolean
  readonly visible?: () => boolean
  readonly managesOwnSave?: boolean
}
