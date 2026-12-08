/**
 * Eden 可见的路由表面。
 *
 * 这个文件只描述「线协议」——路径、query、响应体，不 import 任何后端实现，
 * 因此页面半边可以安全消费。真实 Elysia App 在 `backend/app.ts` 做结构对齐；
 * 两边一旦在路径或响应类型上分叉，包级 `tsc` 会直接失败。
 *
 * 为什么不直接写 `type TunnelApiContract = Elysia & ...`：Elysia 实例带有
 * 私有生命周期字段，手写交叉类型会在 `exactOptionalPropertyTypes` 下无法把
 * 真实 App 赋回来。这里只要求 Eden 真正读取的 `~Routes` 形状，再用
 * {@link TunnelEdenClient} 把它投影成 treaty 的客户端表面。
 */
import type {
  TunnelHealth,
  TunnelListResult,
  TunnelOverview,
  TunnelQuery,
} from './models.ts'

/** 单条 GET 路由的 Eden 契约形状，与 Elysia `~Routes` 的字段逐项对应。 */
export interface TunnelGetRoute<Query, Response> {
  readonly body: unknown
  readonly headers: unknown
  readonly params: {}
  readonly query: Query
  readonly response: { readonly 200: Response }
}

/** `/tunnel/**` 的全部路由。 */
export interface TunnelRoutes {
  readonly tunnel: {
    readonly overview: { readonly get: TunnelGetRoute<unknown, TunnelOverview> }
    readonly list: { readonly get: TunnelGetRoute<TunnelQuery, TunnelListResult> }
    readonly health: { readonly get: TunnelGetRoute<unknown, TunnelHealth> }
  }
}

/**
 * Eden treaty 调用的返回形状。
 *
 * 只覆盖当前 tunnel 用到的 GET；新增方法时在这里显式扩展，让负样本继续
 * 可被类型检查拦下，而不是退化成 `any`。
 */
export type TunnelEdenResult<Data> =
  | { readonly data: Data; readonly error: null; readonly status: number }
  | { readonly data: null; readonly error: unknown; readonly status: number }

/** Eden 调用参数：只开放当前页面需要的 query、fetch 与 headers。 */
interface TunnelEdenCall<Query> {
  readonly query?: Query
  readonly fetch?: RequestInit
  readonly headers?: RequestInit['headers']
}

/** 把 `~Routes` 投影成 treaty 客户端；这是页面唯一可见的 Eden 形状。 */
export type TunnelEdenClient<Routes = TunnelRoutes> = Routes extends {
  readonly get: { readonly query: infer Query; readonly response: { readonly 200: infer Data } }
}
  ? { readonly get: (params?: TunnelEdenCall<Query>) => Promise<TunnelEdenResult<Data>> }
  : { readonly [K in keyof Routes]: TunnelEdenClient<Routes[K]> }

/** 客户端类型别名：页面只依赖这个形状，不 import 后端。 */
export type TunnelApiClient = TunnelEdenClient<TunnelRoutes>
