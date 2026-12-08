/**
 * tunnel 功能包的单 App 出口。
 *
 * 迁移期生产宿主仍通过 `tunnelRouteApp()` 走旧适配器。这个文件先把官方插件
 * 组合成一个独立 App，给 E3 的 Eden 客户端一个具体的 `~Routes` 类型来源。
 * 后续宿主改为单 App 时，把 `tunnelPlugin()` 继续交给宿主的 `createApiApp()`
 * 即可，不需要改这里。
 */
import { createApiApp } from "@zjarlin/platform-http/backend"

import { tunnelPlugin, type TunnelRouteService } from "./route.ts"

/** tunnel 单 App 的类型出口，Eden 从这里的 `~Routes` 推导路径与方法。 */
export type TunnelApiApp = ReturnType<typeof createTunnelApiApp>

/**
 * 把 tunnel 插件组合成一个独立 App。
 *
 * 每次调用都创建新的 Elysia 实例；不要把这个 App 存成容器单例，否则多个
 * 宿主或测试之间会共享同一张路由表。
 */
export function createTunnelApiApp(service: TunnelRouteService) {
  return createApiApp({ name: "tunnel-api" }, [tunnelPlugin(service)])
}
