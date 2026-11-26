import { newSqlClient, PostgresDriver } from '@ts-grm/sql'
import { Pool, type PoolClient } from 'pg'
import type {
  DbConnectOptions,
  DbConnection,
  DbDriver,
  DbOpenContext,
  DbQueryResult,
} from '../contract.ts'
import { databaseStrategyOf, type NamingOverrides } from '../naming.ts'
import { escapeLikePredicates } from '../like.ts'

/** 把一条已签出的 pg 会话包成 ts-grm 驱动：只暴露 connect()，归还由事务自己管。 */
function driverForSession(session: PoolClient): PostgresDriver {
  const driver = new PostgresDriver({
    connect: async () => ({ query: session.query.bind(session), release() {} }) as unknown as PoolClient,
  } as unknown as Pool)
  // 事务里的客户端与池上的客户端必须是**同一个** LIKE 语义，否则「同一个端点在
  // 事务内外给出不同结果」。见 `like.ts` 文件头。
  escapeLikePredicates(driver.nodeRender)
  return driver
}

/**
 * PostgreSQL 驱动。
 *
 * 读走 ts-grm 查询，写走 {@link DbSession.query} 的显式参数化 SQL；
 * 两者在同一个事务里共用同一条 pg 会话，所以写完立刻能读到未提交的数据。
 *
 * `placeholder: 'numbered'` 对应 pg 的 `$1`。sql.js 那边是 `'positional'`，
 * 由 {@link placeholderOf} 在拼 SQL 处统一处理 —— 业务代码里不该出现方言判断。
 *
 * `strategy` 由驱动自己给出（`PostgresDriver` 实现了 `quoteIdentifier`），
 * 读（`newSqlClient` 的 `strategy`）与写（`WriteExecutor` 拼标识符）都读它这一份。
 */
export const postgresDriver: DbDriver = {
  name: 'postgres',
  connect(options: DbConnectOptions): DbConnection {
    const pool = options.url
      ? new Pool({
          connectionString: options.url,
          max: options.max ?? 5,
          connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5_000,
          statement_timeout: options.statementTimeoutMillis ?? 10_000,
        })
      : new Pool({
          host: options.host ?? '127.0.0.1',
          port: options.port ?? 5432,
          database: options.database ?? 'postgres',
          user: options.user ?? 'postgres',
          password: options.password ?? '',
          max: options.max ?? 5,
          connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5_000,
          statement_timeout: options.statementTimeoutMillis ?? 10_000,
        })

    const pgDriver = new PostgresDriver(pool)
    // `like` / `ilike` 的转义符统一。PostgreSQL 的**默认**转义符本来就是反斜杠，
    // 显式写出来是为了与 sql.js 对齐（那边默认不认），也是本仓既有 `likeClause`
    // 的口径 `ESCAPE '\'`。见 `like.ts` 文件头。
    escapeLikePredicates(pgDriver.nodeRender)

    return connectionOnPool({
      pool,
      pgDriver,
      strategy: databaseStrategyOf(pgDriver, options.naming),
    })
  },
}

/**
 * 在**一个已有的池**上组一份连接对象。
 *
 * 抽成函数是为了 `withNaming()`：宿主接管一条已建好的连接时要在同一份池上换一份
 * 标识符策略（见 `contract.ts` 的 `withNaming`）。复制一遍这四十行会让「换策略之后
 * 少了 `escapeLikePredicates`」这类缺陷只在某一条路径上出现。
 */
function connectionOnPool(input: {
  readonly pool: Pool
  readonly pgDriver: PostgresDriver
  readonly strategy: DbConnection['strategy']
  /** 只为 `withNaming` 的递归复用留着：池的所有者是否就是本对象。 */
  readonly ownsPool?: boolean
}): DbConnection {
  const { pool, pgDriver, strategy } = input
  const ownsPool = input.ownsPool ?? true

  return {
    driver: 'postgres',
    placeholder: 'numbered',
    dialect: 'postgres',
    strategy,

    sql: (ctx: DbOpenContext) =>
      newSqlClient(pgDriver, {
        entityManager: ctx.entityManager,
        filterManager: ctx.filterManager,
        strategy: strategy.namingStrategy,
      }),

    async query<R extends object = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<R>> {
      const result = await pool.query(text, params as unknown[] | undefined)
      return { rows: result.rows as R[], rowCount: result.rowCount ?? 0 }
    },

    // 两个重载（见 contract）：实现签名的会话参数用 `any` 桥接，形状由 `ctx` 决定。
    async transaction<T>(fn: (session: any) => Promise<T>, ctx?: DbOpenContext): Promise<T> {
      const session = await pool.connect()
      try {
        await session.query('BEGIN')
        const query = async <R extends object = Record<string, unknown>>(
          text: string,
          params?: readonly unknown[],
        ): Promise<DbQueryResult<R>> => {
          const result = await session.query(text, params as unknown[] | undefined)
          return { rows: result.rows as R[], rowCount: result.rowCount ?? 0 }
        }
        const sql = ctx === undefined
          ? undefined
          : newSqlClient(driverForSession(session), {
              entityManager: ctx.entityManager,
              filterManager: ctx.filterManager,
              strategy: strategy.namingStrategy,
            })
        const value = await fn(sql === undefined ? { query } : { sql, query })
        await session.query('COMMIT')
        return value
      } catch (error) {
        try {
          await session.query('ROLLBACK')
        } catch {
          // ROLLBACK 失败不覆盖原始错误，交给上层的连接归还处理。
        }
        throw error
      } finally {
        session.release()
      }
    },

    /**
     * 同一份池上的另一个标识符策略视图。
     *
     * `close()` 是空操作：池归最初建它的那个连接对象。不这么做的话，
     * `Db` 卸载时关掉视图就等于把宿主手里那条还在用的池 `end()` 掉 ——
     * 症状是下一次无关的查询报 `Cannot use a pool after calling end on the pool`。
     */
    withNaming(overrides: NamingOverrides): DbConnection {
      return connectionOnPool({
        pool,
        pgDriver,
        strategy: databaseStrategyOf(pgDriver, overrides),
        ownsPool: false,
      })
    },

    /**
     * 跨进程互斥：拿一条**专属会话**跑 `pg_try_advisory_lock`，跑完解锁并归还。
     *
     * 三条都必须照这个次序，每一条都对应一个真实故障：
     *
     * 1. **必须 `pool.connect()` 取专属会话**，不能用 `pool.query()`。会话级
     *    advisory lock 绑在持有它的那条连接上；`pool.query()` 每次可能给不同连接，
     *    锁于是在一条「下次谁也说不清是谁」的连接上，而这个池只有 `max` 条连接时
     *    第 `max+1` 次调用必然拿不到锁 —— 症状是「前几次成功，之后一直 false」。
     * 2. **`try` 语义**（`pg_try_advisory_lock` 而不是 `pg_advisory_lock`）：
     *    拿不到要立刻返回 `false`。等待会把「本轮跳过」变成长事务排队，
     *    而调用方（采集 tick、保留期清理）下一轮本来就会再来。
     * 3. **`finally` 里必须解锁并 `release()`**。少解锁会让这条连接带着锁回到池里，
     *    此后任何拿同一键的调用都失败；少 `release()` 会泄漏连接，第 `max` 次之后
     *    `connect()` 永久挂住（`connectionTimeoutMillis` 到了才报错）。
     *
     * 键用 `hashtextextended(key, 0)` 映射成 bigint，与 Kotlin `PostgresAdvisoryLock`
     * 逐字一致（PG 14+ 才有；本仓生产是 PG 15，实测可用）。键走 `$1` 绑定而不是
     * 拼进 SQL：键里常带租户号，拼接会把「来自请求的值」变成一次注入面。
     */
    async tryLock<T>(key: string, block: () => Promise<T>): Promise<T | null> {
      const session = await pool.connect()
      try {
        const locked = await session.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked',
          [key],
        )
        if (locked.rows[0]?.locked !== true) return null
        try {
          return await block()
        } finally {
          // 解锁失败不覆盖 `block` 抛出的原始错误：那时用户的堆栈更有用，
          // 而锁会随 `release()` 之后连接的回收一起消失（会话结束即释放）。
          try {
            await session.query('SELECT pg_advisory_unlock(hashtextextended($1,0))', [key])
          } catch {
            // 见上。
          }
        }
      } finally {
        session.release()
      }
    },

    /** 启动门禁：池是惰性的，这一句才真正验证连接串与认证。 */
    async ping() {
      await pool.query('SELECT 1')
    },

    async close() {
      // 视图不关池（见 `withNaming`）。
      if (!ownsPool) return
      await pool.end()
    },
  }
}
