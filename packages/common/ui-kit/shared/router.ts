import type { Token } from '@zjarlin/cordis-ext/resolver'
import type { ShallowRef } from 'vue'
import type { Router } from 'vue-router'

export const HOST_ROUTER: Token<HostRouterPort> = Symbol.for('host:router')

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
