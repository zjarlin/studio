import { createRoutePlugin, defineRuntimeRoutes, receiveObjectBody, type AnyElysia } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { RuntimeCrudApi } from './database-runtime.ts'
import {
  draftRequestOf,
  queryRecordOf,
  resourceCodeOf,
  runtimeCrudDetailOf,
  requireDeleteIdOf,
} from './runtime-crud-routes.ts'

/**
 * `/runtime-crud/**` 的六条端点（运行时编程式路由）。
 *
 * 端点表由 `app.routes` 反查，适配器只做信封 / 鉴权 / 404。
 *
 * 与声明式的对照：`@GetMapping` 的语义由 `defineRuntimeRoutes` 的链式方法承担 ——
 * `.get('/:code/metadata', handler, detail)` 就是一条 `@GetMapping('/{code}/metadata')`。
 * 处理器拿到的 `{ request, params, query, rawBody, context, files }` 与装饰式
 * 方法体里 `@Request() request` + `@PathVariable` 取到的是同一份东西。
 *
 * 动态段不读 Elysia 的 `params.code`（对 `%2F` 不解码、解码失败给 `undefined`），
 * 仍然从 `request.url` 原文里取第 3 段再按 Ktor 规则解一次 —— 见
 * `runtime-crud-routes.ts` 的 `resourceCodeOf`。
 */
const ROUTE_KEY = '/runtime-crud'

export function runtimeCrudHttpPlugin(runtime: RuntimeCrudApi): AnyElysia {
  return createRoutePlugin<HttpContext>(ROUTE_KEY, (app) => {
    defineRuntimeRoutes(app)
      .get('/resources', ({ context }) => runtime.resources(context), runtimeCrudDetailOf('查询已登记的运行期资源清单'))
      // 两条只读辅助端点（静态路径，不是 `/:code/...`）。
      .get('/tables', ({ context }) => runtime.registrableTables(context), runtimeCrudDetailOf('查询可登记为运行期资源的表'))
      .get(
        '/registration/draft',
        ({ request, context }) => runtime.registrationDraft(context, draftRequestOf(request)),
        runtimeCrudDetailOf('按表结构生成资源登记草案'),
      )
      .get(
        '/:code/metadata',
        ({ request, context }) => runtime.metadata(resourceCodeOf(request), context),
        runtimeCrudDetailOf('查询资源描述符（列定义与主键）'),
      )
      .get(
        '/:code/page',
        ({ request, context }) => runtime.page(resourceCodeOf(request), context, queryRecordOf(request)),
        runtimeCrudDetailOf('分页查询资源记录'),
      )
      .post(
        '/:code/create',
        ({ request, rawBody, context }) =>
          runtime.create(resourceCodeOf(request), context, receiveObjectBody(rawBody)),
        runtimeCrudDetailOf('新建资源记录'),
      )
      .put(
        '/:code/update',
        ({ request, rawBody, context }) =>
          runtime.update(resourceCodeOf(request), context, receiveObjectBody(rawBody)),
        runtimeCrudDetailOf('更新资源记录'),
      )
      .delete(
        '/:code/delete',
        ({ request, context }) => runtime.delete(resourceCodeOf(request), context, requireDeleteIdOf(request)),
        runtimeCrudDetailOf('删除资源记录'),
      )
    // `defineRuntimeRoutes` 返回的是链式注册器本身；`createRoutePlugin` 的
    // `configure` 必须交回 Elysia 实例（它有 `~Routes` / `routes`）。
    return app
  })
}
