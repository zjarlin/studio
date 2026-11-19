/**
 * 驱动契约。
 *
 * 为什么不是「TypeORM 专属接口」：ORM 是可换的实现细节（本次偏离基线选了 TypeORM，
 * 见 `docs/features/ts-backend-migration`）。业务只认这三件事 ——
 * 跑参数化 SQL、开事务、注册实体 —— 换成别的 ORM 只需新增一个 driver。
 */

/** 一次查询的返回。**两个字段都有语义**，不要只看其中一个。 */
export interface DbQueryResult<R = Record<string, unknown>> {
  /** 命中的行（`RETURNING` / `SELECT` 有，纯写操作是空数组）。 */
  readonly rows: R[]
  /** 实际影响的语句数。`update`/`delete` 用它判断「命中没有」，不是看 `rows.length`。 */
  readonly affected: number
}

/** 实体注册项的句柄（TypeORM `EntitySchema`、Prisma model 等都满足这个形状）。 */
export interface DbEntityLike {
  readonly options?: { readonly name?: string; readonly tableName?: string }
  readonly name?: string
}

/** 驱动在事务里看到的东西：`query` 与池上那次调用**同一会话**。 */
export interface DbSession {
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<DbQueryResult<R>>
}

/** 一条已打开的连接（连接池 + ORM 容器）。 */
export interface DbConnection {
  readonly driver: string
  readonly dialect: string
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<DbQueryResult<R>>
  transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T>
  /** 注册/替换实体集合。`apply` 不调它，装配层在 `ready()` 前调。 */
  setEntities(entities: readonly DbEntityLike[]): Promise<void>
  /** 已注册实体名（诊断用）。 */
  entityNames(): string[]
  /**
   * 把当前连接中的可变状态刷入外部存储。
   *
   * PostgreSQL 不需要该能力；sql.js 用它把内存数据库原子导出到文件。
   * 调用方不应依赖方言分支，存在即可在写入事务提交后统一调用。
   */
  persist?(): Promise<void>
  /** 关闭连接；sql.js 配置了文件位置时，关闭前先完成最后一次持久化。 */
  close(): Promise<void>
}

export interface DbConnectOptions {
  /**
   * 完整连接串；与拆开的 host/port 同时存在时由驱动决定用哪个。
   *
   * 显式带 `| undefined`：宿主可能开 `exactOptionalPropertyTypes`，那种模式下
   * `{ url: maybeUndefined }` 不能赋给 `url?: string`。库侧把「缺省」写成
   * `T | undefined` 才能在两种编译设置下都被消费，而不是要求宿主关掉严格项。
   */
  readonly url?: string | undefined
  readonly host: string
  readonly port: number
  readonly database: string
  readonly user: string
  readonly password: string
  /** sqljs 专用：内存库导出成文件时用；`undefined` = 纯内存、进程退出即消失。理由同 `url`。 */
  readonly location?: string | undefined
  readonly logging: boolean
  /** 连接建立失败就抛错的时限（毫秒）。 */
  readonly connectTimeoutMillis: number
}

export interface DbDriver {
  readonly name: string
  /** 方言标识，仅诊断用（`postgres` / `sqlite`）。 */
  readonly dialect: string
  connect(options: DbConnectOptions): Promise<DbConnection>
}
