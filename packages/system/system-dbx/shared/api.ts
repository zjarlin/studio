/**
 * 工作台服务的 HTTP 实现（`exports['./di']` 的默认实现）。
 *
 * ## 为什么它在 `shared/` 而不是 `frontend/`
 *
 * 宿主的 宿主真实注册模块（`ui/src/host/registrations.ts`） 按 `package.json` 的 `exports['./di']` 求值一句
 * 副作用 import（见 `@zjarlin/permission-meta/cordis-plugins`），于是 `@Single(...)`
 * 的登记在**模块求值期**完成。宿主不需要认识这个包名，也不写第二份路由表。
 *
 * ## 传输层从容器来，不 import 门面
 *
 * `@inject(HOST_REQUEST_CLIENT)` 是唯一正确的写法：直接 `import request from '@zjarlin/http'`
 * 会让这个页面「只能用装了 axios 门面的宿主」，演示数据 / Electron sidecar / fetch 形态
 * 全部失效（`frontend-architecture-check` 的规则 D 拦的就是它）。
 */
import { Single, inject } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import {
  SqlWorkbenchService,
  type SqlColumnSummary,
  type SqlQueryRequest,
  type SqlQueryResult,
  type SqlTableSummary,
  type SqlWorkbenchHealth
} from './index.ts'

/**
 * 路由前缀。
 *
 * 必须与后端 Controller 的 `routeKey` 逐字一致 —— 两处各写一次是有意的：
 * 前端不该 import 后端源码（分层门禁），而拼错的症状是**所有请求 404**，
 * 那在第一次联调就会发现，比隐式的共享常量更早暴露。
 */
const ROUTE_KEY = '/system/dbx'

@Single(SqlWorkbenchService)
export class HttpSqlWorkbench implements SqlWorkbenchService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {}

  async tables(): Promise<readonly SqlTableSummary[]> {
    const body = await this.request.get<{ tables: readonly SqlTableSummary[] }>({
      url: `${ROUTE_KEY}/tables`
    })
    return body.tables
  }

  async columns(table: string): Promise<readonly SqlColumnSummary[]> {
    // 表名走路径段：它是**数据**（用户库里的名字），可能带空格与引号。
    // `encodeURIComponent` 是唯一能把它安全带进 URL 的做法；后端对应地
    // 自己从 URL 原文取段并解码（Elysia 的 `params` 对 `%2F` 不解码，
    // 见 `system-runtime-crud/route.ts` 的同一条判据）。
    const body = await this.request.get<{ columns: readonly SqlColumnSummary[] }>({
      url: `${ROUTE_KEY}/tables/${encodeURIComponent(table)}/columns`
    })
    return body.columns
  }

  query(request: SqlQueryRequest): Promise<SqlQueryResult> {
    return this.request.post<SqlQueryResult>({ url: `${ROUTE_KEY}/query`, data: request })
  }

  health(): Promise<SqlWorkbenchHealth> {
    return this.request.get<SqlWorkbenchHealth>({ url: `${ROUTE_KEY}/health` })
  }
}
