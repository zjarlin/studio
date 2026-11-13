import { shallowRef, type ShallowRef } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

/**
 * 宿主路由端口。
 *
 * 页面包不得 import 应用壳的 `@/router`：路由实例、首页信息、可访问路径集合
 * 与菜单路由装配都由宿主在启动时注入。壳的 routes / pages 由宿主决定，
 * 包内只消费，不创建（唯一创建的是未注入时的空兜底路由，见下）。
 *
 * 注入的是宿主那份**同一个** router / shallowRef / 数组，所以包内读到的是活状态；
 * `configureHostRouter` 必须在 `app.mount()` 之前调用（模块级 live binding 被重新赋值，
 * 之后的每次 import 读取都拿到宿主对象）。
 *
 * 兜底路由只用 `createMemoryHistory()`：它不碰 `window.location`，
 * 包被单独加载（测试、独立预览）时也能安全创建。
 */
export interface HostHomePage {
  path: string
  title: string
  icon: string
}

export interface HostRouterPort {
  router: Router
  homePage: ShallowRef<HostHomePage | null>
  availablePagePaths: string[]
  /**
   * 装配菜单路由。参数用 `unknown[]` 而不是 `MenuRecord[]`：
   * 本端口是包内共享入口，若在此 import `features/navigation/catalog.mjs` 的类型，
   * 会与 `useMenuNavigation`（同时依赖 catalog 与本文件）形成循环，构建期展开成无限图。
   * 类型收敛由宿主在注入处完成。
   */
  installMenuRoutes: (menus: readonly unknown[]) => void
}

/** 当前路由实例（宿主对象）。未注入时是包内空路由，保证测试与独立预览可用。 */
export let router: Router = createRouter({ history: createMemoryHistory(), routes: [] })

/** 当前首页信息（宿主 shallowRef）。装配完成前 / 无首页时为 null。 */
export let homePage: ShallowRef<HostHomePage | null> = shallowRef(null)

/** 当前可访问页面路径集合（宿主数组，原地 splice 更新）。 */
export let availablePagePaths: string[] = []

// 未注入时的安全兜底：空路由、null 首页、空数组、no-op 装配。
let port: HostRouterPort = {
  router,
  homePage,
  availablePagePaths,
  installMenuRoutes: () => {}
}

/** 宿主启动时注入自己的路由端口（router / homePage / availablePagePaths 必须是宿主那份实例）。 */
export function configureHostRouter(next: HostRouterPort): void {
  port = next
  router = port.router
  homePage = port.homePage
  availablePagePaths = port.availablePagePaths
}

export const installMenuRoutes = (menus: readonly unknown[]): void =>
  port.installMenuRoutes(menus)
