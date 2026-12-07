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
import { defineRouteApp, type RouteApp } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http/shared'
import type { TunnelQuery } from '../shared/models.ts'
import type { TunnelService } from './service/tunnel-service.ts'

const ROUTE_KEY = '/tunnel'
const DOC_TAG = '隧道门户'

function doc(summary: string): { summary: string; tags: string[] } {
  return { summary, tags: [DOC_TAG] }
}

/** 查询串 → 契约形状。非法值一律**省略**（回落引擎默认），不报错。 */
export function queryOf(params: URLSearchParams): TunnelQuery {
  const read = (key: string): string | undefined => params.get(key) ?? undefined
  const trimmed = (key: string): string | undefined => {
    const value = read(key)?.trim()
    return value === undefined || value === '' ? undefined : value
  }
  const number = (key: string): number | undefined => {
    const raw = trimmed(key)
    if (raw === undefined) return undefined
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
  }
  // 逐项收窄后**一次性**赋给可选字段：`exactOptionalPropertyTypes` 下
  // `{ search?: string }` 不接受 `search: undefined`，用条件展开又会把
  // `string | undefined` 带进去。这里先落到局部常量，类型就被收窄了。
  const query: {
    -readonly [K in keyof TunnelQuery]: TunnelQuery[K]
  } = {}
  const search = trimmed('search')
  if (search !== undefined) query.search = search
  const visibility = trimmed('visibility')
  if (visibility === 'internal' || visibility === 'public') query.visibility = visibility
  const sort = trimmed('sort')
  if (sort === 'alias' || sort === 'visibility' || sort === 'host' || sort === 'port') query.sort = sort
  const order = trimmed('order')
  if (order === 'asc' || order === 'desc') query.order = order
  const page = number('page')
  if (page !== undefined) query.page = page
  const pageSize = number('pageSize')
  if (pageSize !== undefined) query.pageSize = pageSize
  return query
}

export function tunnelRouteApp(service: TunnelService): RouteApp<HttpContext> {
  return defineRouteApp(ROUTE_KEY, (app) =>
    app
      .get('/overview', ({ context }) => service.overview(context), { detail: doc('隧道登记表概览（健康态 + 全部站点）') })
      // 查询串从 `request.url` 现读，不读处理函数的 `query`：
      // 后者是 Elysia 解出来的**普通对象**（不是 `URLSearchParams`），
      // 用 `params.get()` 会抛 `params.get is not a function`（实测 500）。
      // `RouteAppRequest.query` 是给 `defineRouteApp` 内部用的，处理函数签名里拿不到。
      .get('/list', ({ context, request }) => service.list(context, queryOf(new URL(request.url).searchParams)), { detail: doc('分页查询隧道站点') })
      .get('/health', ({ context }) => service.health(context), { detail: doc('隧道引擎健康') }),
  )
}
