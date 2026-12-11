import { newSqlClient } from '@ts-grm/sql'
import type { DbConnection, DbOpenContext, DbQueryResult, LockHold } from '../contract.ts'
import type { NamingOverrides } from '../naming.ts'
import { databaseStrategyOf } from '../naming.ts'
import { escapeLikePredicates } from '../like.ts'
import { repairNullsKeywordOf } from '../order-executor.ts'
import {
  installRawSql,
  type RawSqlExecutor,
  type RawSqlHooks,
} from '../sql-client-extension.ts'
import { rawSqlOpenContext } from '../raw-sql-context.ts'
import { createSerializedSqliteDriver, runSqlJsExclusive } from './sqlite-serial.ts'

/**
 * 一个 SQLite 引擎的最小面。
 *
 * `sqljs` 与 `better-sqlite3` 的 `DbConnection` 曾经各自写了一遍
 * `sql()` / `transaction()` / `tryLock()` / `holdLock()` / `withNaming()` / `close()`
 * —— 那些与引擎无关，只有三样真的按引擎不同：
 *
 * 1. 开库（内存库 vs 文件句柄、外键 pragma）；
 * 2. 交给上游 `SqliteDriver` 的底层对象（两家的 `prepare().raw().all()` 形状不同）；
 * 3. 一条参数化语句怎么执行、怎么读回列名与 `rowCount`。
 *
 * 所以这里收成 {@link SqliteEngine}，驱动只实现它；连接对象由
 * {@link sqliteConnection} 统一组装。
 */
export interface SqliteEngine {
  /** 驱动名（`sqljs` / `better-sqlite3`）。 */
  readonly name: string
  /** 当前连接对象是否有权 `close()` 底层库；`withNaming()` 的视图是 `false`。 */
  readonly owns: boolean
  /** 交给上游 `SqliteDriver` 的底层对象（引擎自己的 `prepare/exec` 面）。 */
  readonly driverFacing: unknown
  /** 串行闸门与锁集合的键：同一份库的所有视图必须共享同一把。 */
  readonly lockKey: object

  query<R extends object>(text: string, params?: readonly unknown[]): Promise<DbQueryResult<R>>
  begin(): void
  commit(): void
  rollback(): void
  /** 事务内的裸执行面（不再开第二层事务）。 */
  rawExecutor(): RawSqlExecutor

  /**
   * 池上客户端的额外钩子。
   *
   * sql.js 用它把「非只读语句之后落盘」挂到 `rawSql` 上 —— `db.client()` 的 ORM
   * 读写走 `SqliteExecutor`，不经过 `query()`，只在 `query()` 里落盘会漏掉它们。
   * better-sqlite3 直接写文件，不需要。
   */
  readonly sqlHooks?: RawSqlHooks
  /** 事务提交后的落盘；内存库没有。 */
  readonly persist?: () => Promise<void>
  /** 一条语句之后是否要落盘（只读语句不落）。 */
  readonly persistAfter?: (text: string) => Promise<void>

  /** 探活；内存库没有远端可连，可以不实现（`Db.probe()` 缺席即空操作）。 */
  ping?(): Promise<void> | void
  close(): Promise<void> | void
}

/** 同一份库上的进程内锁集合；按库句柄分，视图共享。 */
const locks = new WeakMap<object, Set<string>>()

function locksOf(key: object): Set<string> {
  let held = locks.get(key)
  if (held === undefined) {
    held = new Set()
    locks.set(key, held)
  }
  return held
}

/**
 * 把 `SqliteEngine` 组装成 `DbConnection`。
 *
 * 这是两个驱动共用的**唯一**一份 `sql()` / `transaction()` / `tryLock()` /
 * `holdLock()` / `withNaming()` / `close()`。
 */
export function sqliteConnection(engine: SqliteEngine, naming?: NamingOverrides): DbConnection {
  const tsGrmDriver = createSerializedSqliteDriver(engine.lockKey, engine.driverFacing)
  // `like` / `ilike` 的转义符统一：SQLite 默认不认反斜杠，而 PostgreSQL 默认就认。
  // 补在上游 renderer 上而不是调用点：每个 `$icontains` 都自动获益。
  escapeLikePredicates(tsGrmDriver.nodeRender)
  const strategy = databaseStrategyOf(tsGrmDriver, naming)

  const sqlOf = (
    ctx: DbOpenContext,
    rawExecutor?: RawSqlExecutor,
    hooks: RawSqlHooks = {},
  ) => installRawSql(newSqlClient(tsGrmDriver, {
    entityManager: ctx.entityManager,
    filterManager: ctx.filterManager,
    strategy: strategy.namingStrategy,
    // 与 PG 驱动同一条：上游的 `nulls first/last` 少了前导空格（见 `order-executor.ts`）。
    executorCreator: repairNullsKeywordOf as never,
  }), rawExecutor, hooks, 'positional')

  return {
    driver: engine.name,
    placeholder: 'positional',
    dialect: 'sqlite',
    strategy,

    sql: (ctx: DbOpenContext) => sqlOf(ctx, undefined, engine.sqlHooks ?? {}),

    async query<R extends object = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<R>> {
      return await runSqlJsExclusive(engine.lockKey, async () => {
        const result = await engine.query<R>(text, params)
        await engine.persistAfter?.(text)
        return result
      })
    },

    // 两个重载（见 contract）：这里用 `any` 桥接会话形状 —— 否则实现签名
    // 对两个重载都不成立（`(DbSession)=>T` 与 `(OrmSession)=>T` 互为逆变的参数）。
    async transaction<T>(fn: (session: any) => Promise<T>, ctx?: DbOpenContext): Promise<T> {
      return await runSqlJsExclusive(engine.lockKey, async () => {
        const open = ctx ?? rawSqlOpenContext()
        const client = sqlOf(open)
        // **用 ts-grm 的 `execute()` 开事务**，不要自己 `BEGIN`。
        //
        // 上游用 `AsyncLocalStorage` 记当前事务上下文：内层 `findMany` /
        // `rawSql` 看到 context 就复用（`REQUIRED` 直接在同一条事务里跑），
        // 看不到就自己再 `BEGIN` 一次 —— 那就是 `cannot start a transaction
        // within a transaction`。
        //
        // 这一段原先手写 `engine.begin()`（sql.js 时代），因为那时事务体只需要
        // `session.query`。服务端的写端点会在事务里回读（`read.findResponseRequired`
        // 走 ORM），那时手写 BEGIN 就绕开了上游的上下文，内层回读再 BEGIN 一次，
        // 整个写端点 500。
        return await client.execute(async () => {
          try {
            const session = {
              // 事务内的写不在这里落盘：`COMMIT` 之后统一写一次。
              query: <R extends object = Record<string, unknown>>(
                text: string,
                params?: readonly unknown[],
              ): Promise<DbQueryResult<R>> => engine.query<R>(text, params),
              // 事务里的 `rawSql` 直接落在同一条库上，不能再走 `client.execute()`
              // 开第二层事务。
              sql: client,
            }
            const value = await fn(session)
            await engine.persistAfter?.('commit')
            return value
          } catch (error) {
            throw error
          }
        })
      })
    },

    sqlJsDatabase: () => engine.lockKey,

    async tryLock<T>(key: string, block: () => Promise<T>): Promise<T | null> {
      const held = locksOf(engine.lockKey)
      if (held.has(key)) return null
      held.add(key)
      try {
        return await block()
      } finally {
        held.delete(key)
      }
    },

    async holdLock(key: string): Promise<LockHold | null> {
      const held = locksOf(engine.lockKey)
      if (held.has(key)) return null
      held.add(key)
      return {
        alive: async () => held.has(key),
        release: async () => {
          held.delete(key)
        },
      }
    },

    withNaming(overrides: NamingOverrides): DbConnection {
      // 视图共享同一份库 / 串行闸门 / 锁集合，但**不**负责 close()。
      return sqliteConnection({ ...engine, owns: false }, overrides)
    },

    async ping() {
      await engine.ping?.()
    },

    async close() {
      if (!engine.owns) return
      await engine.persist?.()
      await engine.close()
    },
  }
}
