import { createRoutePlugin, defineRuntimeRoutes, receiveObjectBody, type AnyElysia } from '@zjarlin/platform-http/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { DATABASE_CONNECTION_PATH, type ConnectionInput } from '../../shared/index.ts'
import type { DatabaseConnectionApi } from './connection-model.ts'
import { parseConnection } from './connection-policy.ts'

/**
 * `/system/database-connection` 的旧协议路由（`GET` / `PUT` / `DELETE` 同一路径）。
 *
 * ## 为什么授权只写一句
 *
 * 三道闸门（401 / 403 / 再查一次库）住在 `ConnectionSettingsService.authorize()`：
 * 它要注入 `GRM_DB` 才能做第 3 条复核，而本文件保持**运行时中立** —— 契约测试与
 * 浏览器验收夹具都直接 import 它，一旦拖进 `node:` 模块或数据库连接，那些宿主
 * 连 import 都会失败。于是本文件只把语义判定交给注入进来的服务。
 *
 * ## 401 现在由切面给，不再由这几行给
 *
 * 以前每条处理器第一行是 `requirePrincipalOf(context)`（旧协议文案
 * `未登录或令牌已失效`）。`createRoutePlugin` 现在自动装「非匿名路由需要主体」的切面，
 * 401 在进处理器之前就抛了，文案逐字不变 —— 所以那几行被删掉，而不是换成
 * `requireCurrentPrincipal()`：这里根本不需要主体，只需要「已经登录过」这件事。
 *
 * `authorize()` 自己也仍然判一次主体：绕过适配器 / 定时任务直接调服务时没有切面，
 * 那条路径不能静默放行。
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
export function databaseConnectionHttpPlugin(dependencies: DatabaseConnectionApi): AnyElysia {
  return createRoutePlugin<HttpContext>(DATABASE_CONNECTION_PATH, (app) => {
    defineRuntimeRoutes(app)
      .get('', async () => {
        await dependencies.authorize()
        return dependencies.state()
      }, { summary: '读取数据库连接设置', tags: ['系统'] })
      .put('', async ({ rawBody }) => {
        await dependencies.authorize()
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
      }, { summary: '保存数据库连接设置', tags: ['系统'] })
      .delete('', async () => {
        await dependencies.authorize()
        await dependencies.reset()
        return dependencies.state()
      }, { summary: '重置数据库连接设置', tags: ['系统'] })
    return app
  })
}
