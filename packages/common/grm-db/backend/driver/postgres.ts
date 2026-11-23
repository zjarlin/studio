import { newSqlClient, PostgresDriver } from '@ts-grm/sql'
import { Pool, type PoolClient } from 'pg'
import type { DbConnectOptions, DbConnection, DbDriver, DbOpenContext } from '../contract.ts'
import { databaseStrategyOf } from '../naming.ts'

/** 把一条已签出的 pg 会话包成 ts-grm 驱动：只暴露 connect()，归还由事务自己管。 */
function driverForSession(session: PoolClient): PostgresDriver {
  return new PostgresDriver({
    connect: async () => ({ query: session.query.bind(session), release() {} }) as unknown as PoolClient,
  } as unknown as Pool)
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

    const driver = new PostgresDriver(pool)
    const strategy = databaseStrategyOf(driver, options.naming)

    return {
      placeholder: 'numbered',
      strategy,

      sql: (ctx: DbOpenContext) =>
        newSqlClient(driver, {
          entityManager: ctx.entityManager,
          filterManager: ctx.filterManager,
          strategy: strategy.namingStrategy,
        }),

      async query(text, params) {
        const result = await pool.query(text, params as unknown[] | undefined)
        return { rows: result.rows as never[], rowCount: result.rowCount ?? 0 }
      },

      async transaction(fn, ctx) {
        const session = await pool.connect()
        try {
          await session.query('BEGIN')
          const sql = newSqlClient(driverForSession(session), {
            entityManager: ctx.entityManager,
            filterManager: ctx.filterManager,
            strategy: strategy.namingStrategy,
          })
          const value = await fn({
            sql,
            async query(text, params) {
              const result = await session.query(text, params as unknown[] | undefined)
              return { rows: result.rows as never[], rowCount: result.rowCount ?? 0 }
            },
          })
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

      close: () => pool.end(),
    }
  },
}
