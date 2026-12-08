/**
 * `/tunnel/**` 的三条只读端点。
 *
 * | 端点 | 方法 | 语义 |
 * | --- | --- | --- |
 * | `/overview` | GET | 首屏：健康态 + 整张登记表 + 引擎配置（非机密部分） |
 * | `/list` | GET | 分页 / 检索 / 筛选后的站点表 + 健康态 + 中继状态 |
 * | `/health` | GET | 只测引擎可达（页面「重新检测」） |
 *
 * ## 为什么没有写端点
 *
 * 写操作会改 Caddy 站点、dnsmasq 片段与云 DNS，必须在宿主机上执行
 * `aio-plugin-tunnel add|update|remove|sync`。这里给一个 `POST /admin-api/tunnel`
 * 就等于把「谁能在浏览器上改 DNS」变成一次点击 —— 而那套命令有反向校验与整体回滚，
 * 值得有人真的在宿主上按。页面给的是**可复制的命令**，不是按钮。
 *
 * ## 为什么读端点要在查询串里传分页
 *
 * 与引擎 `query()` 的同名参数逐字对齐：`search` / `visibility` / `sort` / `order` /
 * `page` / `pageSize`。控制面自己再发明一套参数名，两边就会在下次加筛选项时分叉。
 */
import { createRoutePlugin, defineRouteApp, type RouteApp } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { TUNNEL_PATH } from '../shared/api.ts'
import type { TunnelQuery } from '../shared/models.ts'
import { tunnelQueryOf } from '../shared/query.ts'
import { TunnelQuerySchema } from './query-schema.ts'
import type { TunnelService } from './service/tunnel-service.ts'

const ROUTE_KEY = TUNNEL_PATH
const DOC_TAG = '隧道门户'

function doc(summary: string): { summary: string; tags: string[] } {
  return { summary, tags: [DOC_TAG] }
}

/** 路由层真正依赖的服务能力；用例可以用结构对象替换，不必构造引擎客户端。 */
export type TunnelRouteService = Pick<TunnelService, 'overview' | 'list' | 'health'>

/** 查询串 → 契约形状；旧 RouteApp 与官方插件共用同一份实现。 */
export const queryOf = tunnelQueryOf

type TunnelHandlerContext = {
  readonly context: HttpContext
}

/**
 * 三条端点共用同一组处理器，避免兼容 `RouteApp` 与官方插件在迁移期出现分支逻辑。
 */
function handlersOf(service: TunnelRouteService) {
  return {
    overview: ({ context }: TunnelHandlerContext) => service.overview(context),
    list: ({ context }: TunnelHandlerContext, query: TunnelQuery) => service.list(context, query),
    health: ({ context }: TunnelHandlerContext) => service.health(context),
  }
}

export function tunnelRouteApp(service: TunnelRouteService): RouteApp<HttpContext> {
  const handlers = handlersOf(service)
  return defineRouteApp(ROUTE_KEY, (app) =>
    app
      .get('/overview', ({ context }) => handlers.overview({ context: context as HttpContext }), { detail: doc('隧道登记表概览（健康态 + 全部站点）') })
      .get('/list', ({ context, request }) => handlers.list(
        { context: context as HttpContext },
        queryOf(new URL(request.url).searchParams),
      ), { detail: doc('分页查询隧道站点') })
      .get('/health', ({ context }) => handlers.health({ context: context as HttpContext }), { detail: doc('隧道引擎健康') }),
  )
}

/**
 * 官方 Elysia 试点插件。
 *
 * 每次调用都会创建独立实例；Controller 与宿主都不应把插件产物存成共享单例。
 */
export function tunnelPlugin(service: TunnelRouteService) {
  const handlers = handlersOf(service)
  return createRoutePlugin({ name: 'tunnel', prefix: ROUTE_KEY }, (app) =>
    app
      .get('/overview', ({ context }) => handlers.overview({ context }), { detail: doc('隧道登记表概览（健康态 + 全部站点）') })
      .get('/list', ({ context, query }) => handlers.list({ context }, query), {
        query: TunnelQuerySchema,
        detail: doc('分页查询隧道站点'),
      })
      .get('/health', ({ context }) => handlers.health({ context }), { detail: doc('隧道引擎健康') }),
  )
}
