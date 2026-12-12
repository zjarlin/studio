/**
 * tunnel 功能包的单 App 出口。
 *
 * 迁移期生产宿主仍通过 `tunnelHttpPlugin()` 走旧适配器。这个文件先把官方插件
 * 组合成一个独立 App，给 E3 的 Eden 客户端一个具体的 `~Routes` 类型来源。
 * 后续宿主改为单 App 时，把 `tunnelPlugin()` 继续交给宿主的 `createApiApp()`
 * 即可，不需要改这里。
 */
import { createApiApp } from '@zjarlin/platform-http/backend'

import type { TunnelRoutes } from '../shared/eden.ts'
import { tunnelPlugin, type TunnelRouteService } from './route.ts'

/** tunnel 单 App 的类型出口，Eden 从这里的 `~Routes` 推导路径与方法。 */
export type TunnelApiApp = ReturnType<typeof createTunnelApiApp>

/**
 * 把真实 App 的路由表交给共享契约做编译期核对。
 *
 * 真实 `~Routes` 由 Elysia 合并出来，额外带有 422 等框架状态；
 * 共享契约只描述页面消费的三条成功路由，因此这里做「真实 App → 契约」
 * 的单向赋值：少路径、改 query 或换响应类型都会在包级 `tsc` 报错。
 */
export function assertTunnelRoutes(app: TunnelApiApp): TunnelRoutes {
  const routes: TunnelRoutes = app['~Routes']
  return routes
}

/**
 * 把 tunnel 插件组合成一个独立 App。
 *
 * 每次调用都创建新的 Elysia 实例；不要把这个 App 存成容器单例，否则多个
 * 宿主或测试之间会共享同一张路由表。
 */
export function createTunnelApiApp(service: TunnelRouteService) {
  return createApiApp({ name: 'tunnel-api' }, [tunnelPlugin(service)])
}
