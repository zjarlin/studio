import {
  defineRouteApp,
  receiveObjectBody,
  requirePrincipalOf,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import { DATABASE_SETTINGS_PATH, type ConnectionInput } from '../shared/index.ts'
import type { DatabaseConnectionApi } from './model/connection-model.ts'
import { parseConnection } from './connection-policy.ts'

/**
 * `/system/database-connection` 的旧协议路由（`GET` / `PUT` / `DELETE` 同一路径）。
 *
 * ## 为什么授权只写一句
 *
 * 三道闸门（401 / 403 / 再查一次库）住在 `ConnectionSettingsService.authorize()`：
 * 它要注入 `GRM_DB` 才能做第 3 条复核，而本文件保持**运行时中立** —— 契约测试与
 * 浏览器验收夹具都直接 import 它，一旦拖进 `node:` 模块或数据库连接，那些宿主
 * 连 import 都会失败。于是本文件只做两件事：401 用旧协议那一句文案先挡一次，
 * 再把语义判定交给注入进来的服务。
 *
 * 401 必须在服务之前：`requirePrincipalOf` 的文案是旧协议唯一那一句
 * （`未登录或令牌已失效`），直接调处理器、绕过适配器的调用方（用例、进程内全栈
 * 装配）也要看到同一句。
 *
 * ## 三条方法同一路径
 *
 * Kotlin 侧是一个 `route(path) { get / put / delete }`，所以别的动词在整条路径上是
 * **405 空体**（路径存在、方法不对）而不是 404。注册成三条独立的 `.get()/.put()/.delete()`
 * 正好复刻：适调器的 `matchRoute` 按 `routes` 里的静态路径判 405。
 *
 * ## `''` 才是 `routeKey` 本身
 *
 * 写成完整路径会让 Elysia 再拼一次前缀（得到重复的 `/system/database-connection/...`）；
 * 写成 `'/'` 会多注册一条带尾斜杠的路由，而 `/system/database-connection/` 在 JVM 上是
 * 404（末尾斜杠不折叠）。
 */
export function databaseConnectionRouteApp(dependencies: DatabaseConnectionApi): RouteApp {
  return defineRouteApp<HttpContext>(DATABASE_SETTINGS_PATH, (app) =>
    app
      .get('', async ({ context }) => {
        requirePrincipalOf(context)
        await dependencies.authorize(context)
        return dependencies.state()
      })
      .put('', async ({ context, rawBody }) => {
        requirePrincipalOf(context)
        await dependencies.authorize(context)
        const body = receiveObjectBody(rawBody)
        let value: ConnectionInput
        try {
          value = parseConnection(body)
        } catch {
          // 与 `parseConnection` 自己的文案不同：那条是「怎么填」的提示（给页面表单），
          // 这条是「提交的东西不是连接配置」（给直接打 API 的调用方）。Kotlin 侧
          // 也是两层 —— `SerializationException` 与 `IllegalArgumentException`。
          throw platformError('validation', '数据库连接格式无效')
        }
        await dependencies.save(value)
        return dependencies.state()
      })
      .delete('', async ({ context }) => {
        requirePrincipalOf(context)
        await dependencies.authorize(context)
        await dependencies.reset()
        return dependencies.state()
      }),
  )
}
