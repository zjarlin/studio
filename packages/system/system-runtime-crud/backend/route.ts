import {
  defineRouteApp,
  receiveObjectBody,
  requirePrincipalOf,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import type { RuntimeCrudApi } from './database-runtime.ts'

const ROUTE_KEY = '/runtime-crud'

/**
 * `/runtime-crud/**` 的旧协议路由（六个端点）。
 *
 * ## 为什么它终于是 `new Elysia()`
 *
 * 迁移前这六条写在 `@zjarlin/system-api` 的 `legacy-app.ts` 里：一张手写的
 * `BUILTIN_ROUTES` 声明表 + `builtinRequest` 里的一串 `if (path === … && method === …)`。
 * 那让**协议适配器**成了唯一知道「运行时 CRUD 有哪些端点」的地方 —— 每加一个操作
 * 都要改适配器，而适配器是公共层，改它等于给所有模块冒风险。
 *
 * 现在端点表由 `app.routes` 反查，适配器只剩信封 / 鉴权 / 404 / 405。
 * 这也是适配器里**最后一批**手写分支；搬完之后 `LegacyHttpApplication` 不再有
 * 业务路径知识。
 *
 * ## 动态段为什么不读 Elysia 的 `params.code`
 *
 * 实测（bun 1.4.2 + elysia，2026-11-22）：
 *
 * | 请求路径 | `params.code` |
 * | --- | --- |
 * | `/runtime-crud/orders/metadata` | `"orders"` |
 * | `/runtime-crud/a%2Fb/metadata` | `"a%2Fb"`（**没解码**） |
 * | `/runtime-crud/%E0%A4%A/metadata` | `undefined`（解码失败被丢掉） |
 * | `/runtime-crud/%zz/metadata` | `undefined` |
 *
 * 后两行是缺陷来源：旧协议对非法百分号回的是 **400 `资源编码非法`**（
 * `decodeResourceCode` 的 `decodeURIComponent` 抛错），而 `params.code` 已经把它
 * 变成 `undefined` —— 那条 400 会静默退化成「资源不存在」或 500。
 *
 * 所以这里从转发请求的 URL 原文里取第 3 段再自己解码。转发请求的 URL 是
 * `http://localhost${path}${search}`（见 `platform-http` 的 `urlOf`），`path` 已由
 * 适配器按 Ktor 的规则归一过（逐段解码 + 段内 `/` 重新转义成 `%2F`），所以这条
 * 取法与迁移前 `runtime[1]` 的取值逐字等价。
 */
export function runtimeCrudRouteApp(runtime: RuntimeCrudApi): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(ROUTE_KEY, (app) =>
    app
      // 只有 `GET`：其它方法在适配器层就是 405 空体（静态路径），走不到这里。
      .get('/resources', ({ context }) => runtime.resources(context))
      .get('/:code/metadata', ({ request, context }) =>
        runtime.metadata(resourceCodeOf(request), context))
      .get('/:code/page', ({ request, context }) =>
        runtime.page(resourceCodeOf(request), context, queryRecordOf(request)))
      .post('/:code/create', ({ request, rawBody, context }) =>
        runtime.create(resourceCodeOf(request), context, receiveObjectBody(rawBody)))
      .put('/:code/update', ({ request, rawBody, context }) =>
        runtime.update(resourceCodeOf(request), context, receiveObjectBody(rawBody)))
      .delete('/:code/delete', ({ request, context }) => {
        const id = new URL(request.url).searchParams.get('id')?.trim() ?? ''
        if (id.length === 0) {
          // 与 Kotlin 的 `call.request.queryParameters["id"] ?: throw` 同位置：
          // **在路由边界**拒绝，不把空主键交给数据层（那里只能报「资源不存在」，
          // 前端会以为记录被删了）。
          throw platformError('validation', '缺少主键')
        }
        return runtime.delete(resourceCodeOf(request), context, id)
      }),
  )
}

/**
 * `path` 的第 3 段（`/runtime-crud/<code>/<operation>`），并做百分号解码。
 *
 * 解码失败必须报 400 而不是 500：那是客户端拼错了 URL，不是服务端缺陷。
 * 文案逐字对齐迁移前的 `decodeResourceCode`。
 */
function resourceCodeOf(request: Request): string {
  const segment = new URL(request.url).pathname.split('/')[2] ?? ''
  try {
    return decodeURIComponent(segment)
  } catch {
    throw platformError('validation', '资源编码非法')
  }
}

/**
 * 查询串 → 普通对象（`page` 的入参形状）。
 *
 * **重复键取最后一个**，与 `recordOf` / `Map` 语义一致：旧协议里 `?pageNo=2&pageNo=1`
 * 在 runtime CRUD 上走的就是这条通道，与 `legacySingleParameter`（重复键 400）
 * 是两个不同的端点族，不要合并。
 */
function queryRecordOf(request: Request): Readonly<Record<string, string>> {
  const result: Record<string, string> = {}
  for (const [key, value] of new URL(request.url).searchParams) {
    result[key] = value
  }
  return result
}
