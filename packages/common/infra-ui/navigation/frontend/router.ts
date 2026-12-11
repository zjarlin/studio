import { shallowRef, type ShallowRef } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { onResolverChange, getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_ROUTER, type HostHomePage, type HostRouterPort } from '../shared/router.ts'

/**
 * 宿主路由端口。
 *
 * 页面包不得 import 应用壳的 `@/router`：路由实例、首页信息、可访问路径集合
 * 与菜单路由装配都由宿主在启动时绑定到 `HOST_ROUTER`。壳的 routes / pages 由宿主决定，
 * 包内只消费，不创建（唯一创建的是未注入时的空兜底路由，见下）。
 *
 * 注入的是宿主那份**同一个** router / shallowRef / 数组，所以包内读到的是活状态；
 * 绑定必须发生在 `app.mount()` 之前（live binding 被重新赋值，之后的每次 import
 * 读取都拿到宿主对象）。
 *
 * 兜底路由只用 `createMemoryHistory()`：它不碰 `window.location`，
 * 包被单独加载（测试、独立预览）时也能安全创建。
 */
export type { HostHomePage, HostRouterPort } from '../shared/router.ts'

const fallbackRouter: Router = createRouter({ history: createMemoryHistory(), routes: [] })
const fallbackHomePage = shallowRef<HostHomePage | null>(null)
const fallbackAvailablePagePaths: string[] = []

const fallbackPort: HostRouterPort = {
  router: fallbackRouter,
  homePage: fallbackHomePage,
  availablePagePaths: fallbackAvailablePagePaths,
  installMenuRoutes: () => {}
}

const current = (): HostRouterPort => getServiceOptional(HOST_ROUTER) ?? fallbackPort

/** 当前路由实例（宿主对象）。未装配时是包内空路由，保证测试与独立预览可用。 */
export let router: Router = current().router

/** 当前首页信息（宿主 shallowRef）。装配完成前 / 无首页时为 null。 */
export let homePage: ShallowRef<HostHomePage | null> = current().homePage

/** 当前可访问页面路径集合（宿主数组，原地 splice 更新）。 */
export let availablePagePaths: string[] = current().availablePagePaths

onResolverChange(() => {
  const port = current()
  router = port.router
  homePage = port.homePage
  availablePagePaths = port.availablePagePaths
})

export const installMenuRoutes = (menus: readonly unknown[]): void =>
  current().installMenuRoutes(menus)

// ---------------------------------------------------------------------------
// 移动端锚点：**路由名**，不是 URL
// ---------------------------------------------------------------------------

/**
 * 移动端的四个代码锚点。
 *
 * 为什么按名字找而不写死地址：移动端页面的目录 URL 属于**运行期菜单配置**（默认由页面所在的
 * `mobile/` 文件夹推成 `/mobile`，管理员还能在「菜单管理」里改）。源码里再写一份 `/mobile/home`
 * 就是第二份事实，改一次菜单地址就全线 404。路由名来自页面自己的
 * `defineOptions({ name })`，改 URL 不受影响。
 *
 * 页面改名才需要改这里；改名同时也要改路由名，那是代码锚点该有的成本。
 */
export const MOBILE_HOME_ROUTE = 'MobileHome'
export const MOBILE_ME_ROUTE = 'MyPageMobile'
export const MOBILE_EDIT_ROUTE = 'ProfileEditMobile'
export const MOBILE_FORGOT_PASSWORD_ROUTE = 'ForgotPasswordMobile'

/**
 * 已装配路由的路径；该路由名没有注册时返回 `undefined`（不抛错、不猜地址）。
 *
 * 每次现取 `current()`（与 `installMenuRoutes` 同一个读法）：宿主可能在模块求值之后才
 * 绑定 `HOST_ROUTER`，缓存模块级的 `router` 会读到兜底的空路由。
 */
export function pathOfRoute(name: string): string | undefined {
  const host = current().router
  if (!host.hasRoute(name)) return undefined
  const path = host.resolve({ name }).path
  return path === '' ? undefined : path
}

/** 底栏某一项要去的地址：路由名 → 已装配路径；没装就是 `undefined`（该项不渲染）。 */
export const mobileTabPath = (routeName: string): string | undefined => pathOfRoute(routeName)

/** 移动首页路径；没装移动端能力包（或该角色没有这一页）时为 `undefined`。 */
export const mobileHomePathOf = (): string | undefined => pathOfRoute(MOBILE_HOME_ROUTE)

/**
 * 一个地址是否落在某个已装配路由的**目录**下（含该路由自身）。
 *
 * 用于「未知的移动端地址回移动首页」：目录前缀同样来自运行期配置，不能写死 `/m`。
 */
export function isUnderRoute(path: string, routeName: string): boolean {
  const target = pathOfRoute(routeName)
  if (target === undefined) return false
  const directory = target.slice(0, target.lastIndexOf('/')) || '/'
  return path === target || path === directory || path.startsWith(`${directory}/`)
}
