import { shallowRef, type ShallowRef } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { onResolverChange, resolveService } from '@zjarlin/cordis-ext/resolver'
import { HOST_ROUTER, type HostHomePage, type HostRouterPort } from '../../shared/router.ts'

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
export type { HostHomePage, HostRouterPort } from '../../shared/router.ts'

const fallbackRouter: Router = createRouter({ history: createMemoryHistory(), routes: [] })
const fallbackHomePage = shallowRef<HostHomePage | null>(null)
const fallbackAvailablePagePaths: string[] = []

const fallbackPort: HostRouterPort = {
  router: fallbackRouter,
  homePage: fallbackHomePage,
  availablePagePaths: fallbackAvailablePagePaths,
  installMenuRoutes: () => {}
}

const current = (): HostRouterPort => resolveService(HOST_ROUTER) ?? fallbackPort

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
