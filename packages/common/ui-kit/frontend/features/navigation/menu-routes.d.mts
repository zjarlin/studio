import type { MenuRecord } from './catalog.mjs'

/**
 * 页面渲染形态，与 `@zjarlin/layout` 的 `PageKind` 同义。
 *
 * 这里**不 import** `@zjarlin/layout`：ui-kit 是 layout 的下层（layout 的壳读
 * `@ui-kit/features/navigation`），反向 import 会立刻成环。三值联合在本文件写死一份，
 * 宿主接线处由 TypeScript 结构比对兜住 —— `PageKind` 改了这里会编译失败。
 */
export type MenuRouteMode = 'component' | 'metadata' | 'canvas'

/** 构建期 catalog 的页面声明（`v-meta` 采集结果里路由用得到的那几项）。 */
export interface MenuRouteDeclaration {
  componentName?: string
  mobileScreen?: boolean
}

/** 运行期页面形状：`kind` 与 `@zjarlin/layout` 的 `PageKind` 同义。 */
export interface MenuRoutePage {
  kind: MenuRouteMode
  mobileScreen?: boolean
}

export interface MenuRouteMeta {
  titleKey: string
  icon?: string
  hidden: boolean
  noCache: boolean
  pageComponent: string
  mobileScreen?: boolean
  runtimeResource?: string
}

/**
 * 一条菜单路由的**规格**（不是 `RouteRecordRaw`）。
 *
 * 这里不出现 Vue 类型：组件对象由宿主按 `mode` 决定怎么取，本模块只声明「这一页是什么」。
 */
export interface MenuRouteSpec {
  path: string
  name: string
  pageComponent: string
  mode: MenuRouteMode
  meta: MenuRouteMeta
}

export interface PlanMenuRoutesOptions {
  /** 壳自己的路由，菜单不得占用同一地址。 */
  reservedPaths?: readonly string[]
  /** 构建期 catalog 的「组件名 → 页面声明」。 */
  declarations?: ReadonlyMap<string, MenuRouteDeclaration>
  /** 构建期 catalog 的「完整 URL → 组件」，用于数据库组件名过期时按路径兜底。 */
  componentByPath?: ReadonlyMap<string, string>
  /** 该组件名在本次运行期解析成哪种页面；`undefined` = 这个组件不存在。 */
  describePage?: (component: string) => MenuRoutePage | undefined
  /**
   * 属于某个**未安装**市场条目的页面组件名。命中的菜单行不挂路由，
   * 于是侧栏、直链与授权树同时失效（卸载功能包后不能留下点进去白屏的入口）。
   * 省略 = 没有市场（单测、独立预览），全部照常挂载。
   */
  uninstalledComponents?: ReadonlySet<string>
}

export interface PlanMenuRoutesResult {
  routes: MenuRouteSpec[]
  home: { path: string; title: string; icon: string } | null
  warnings: string[]
  blockedPaths: string[]
}

/**
 * 把后端菜单行规划成路由规格。
 *
 * 纯函数：不碰 `router`、不碰 Vue、不读全局状态。宿主拿到结果后自己
 * `addRoute()` / 赋值 `homePage` / 替换 `availablePagePaths`。
 */
export function planMenuRoutes(
  menus: readonly MenuRecord[] | null | undefined,
  options?: PlanMenuRoutesOptions
): PlanMenuRoutesResult
