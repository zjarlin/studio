/**
 * ts-grm 数据库半边的公共契约。
 *
 * 层次拆成三段，因为三者生命周期不同：
 *
 * - `DbDriver`     —— 一个方言（postgres / sqljs），插件注册进来，可被覆盖；
 * - `DbConnection` —— 一个驱动的一次「连接资源」（连接池或内存库）。归 `ctx.effect` 的 disposer 管；
 * - `SqlClient`    —— ts-grm 的查询客户端。**过滤器在构造时被快照**，所以模型集合一变就要重建，
 *                     但重建不碰连接池。
 *
 * ## 为什么写入不在这份契约里
 *
 * `@ts-grm/sql@0.0.13` 的 `SqlClient.save()` 实现是
 *
 * ```js
 * async save() { throw new Error("UnsupportedOperation") }
 * ```
 *
 * 已在真实 PostgreSQL 上实测（`wt_grm_probe`，`save` 抛 `UnsupportedOperation`）。
 * 所以本包的写入不是「对 ORM 写接口的转发」，而是
 * {@link WriteExecutor} —— 一个显式的、参数化的写入端口。它的形状见
 * `write.ts`，那里逐条写明「为什么不是 save、为什么不是 TypeORM 的 QueryBuilder」。
 */
import type { EntityManager, SqlClient } from '@ts-grm/core'
import type { FilterManager } from '@ts-grm/sql'

/** 事务会话：参数化 SQL + 一个绑定在该会话上的 ts-grm 客户端。 */
export interface DbSession {
  /**
   * 参数化 SQL。**占位符风格由驱动决定**：
   * PostgreSQL 用 `$1`，sql.js 用 `?`（`sql.js` 的 `prepare/bind` 只认位置参数）。
   *
   * 用 {@link placeholderOf} 而不是各处手写，避免「换个方言全是语法错」。
   */
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ rows: R[]; rowCount: number }>
  /** 绑在同一事务上的 ts-grm 客户端，能看到本事务未提交的写。 */
  readonly sql: SqlClient
}

/** 一个可插拔的数据库方言。新增方言 = 注册一个新 Driver，不改 db 服务本体。 */
export interface DbDriver {
  readonly name: string
  /** 建立连接资源（可惰性建池；函数本身同步返回）。 */
  connect(options: DbConnectOptions): DbConnection
}

/** 连接资源：能从它派生出任意多代 SqlClient，直到 close()。 */
export interface DbConnection {
  /**
   * 本方言的参数占位符风格。
   *
   * 业务代码**不读它**——读它等于每个调用点都写方言分支。它由 {@link WriteExecutor}
   * 与迁移执行器各读一次，用来拼 `$1` / `?`。放在连接上而不是驱动上：
   * 同一个进程里 pg 与 sql.js 可能同时存在（服务端形态 + 浏览器形态同仓编译）。
   */
  readonly placeholder: PlaceholderStyle
  /** 用给定模型集合 / 过滤器快照造一个客户端。 */
  sql(ctx: DbOpenContext): SqlClient
  /** 池上直接跑一条参数化 SQL（非事务）。 */
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ rows: R[]; rowCount: number }>
  /** 开一个事务：BEGIN / COMMIT / ROLLBACK 与归还连接都由驱动负责。 */
  transaction<T>(fn: (session: DbSession) => Promise<T>, ctx: DbOpenContext): Promise<T>
  close(): Promise<void>
}

/** 构造 SqlClient 需要的共享状态。 */
export interface DbOpenContext {
  readonly entityManager: EntityManager
  readonly filterManager: FilterManager
}

/** 连接参数。driver 决定实际字段，这里只保留通用项。 */
export interface DbConnectOptions {
  /** 连接串（postgres://user:pass@host:port/db）。给了就优先用它。 */
  readonly url?: string
  readonly host?: string
  readonly port?: number
  readonly database?: string
  readonly user?: string
  readonly password?: string
  readonly max?: number
  readonly connectionTimeoutMillis?: number
  readonly statementTimeoutMillis?: number
  /** sql.js 用：已有库字节。不给就是空库。 */
  readonly databaseBytes?: Uint8Array
}

/** 某个方言的参数占位符（从 1 开始；`?` 风格恒返回 `?`）。 */
export type PlaceholderStyle = 'numbered' | 'positional'

/** 生成第 `index`（从 1 开始）个占位符。 */
export function placeholderOf(style: PlaceholderStyle, index: number): string {
  return style === 'numbered' ? `$${index}` : '?'
}

/** 一次写入的 SQL + 参数，由 {@link WriteExecutor} 交给驱动执行。 */
export interface WriteStatement {
  readonly sql: string
  readonly params?: readonly unknown[]
}
