import type { DbConnectOptions, DbConnection, DbQueryResult, DbSession } from './contract.ts'

/**
 * `pg` 的最小面。
 *
 * 与 `sql.js` 同理，**不 import `pg` 的类型**：本包把 `pg` 声明成可选驱动依赖，
 * 只装 sql.js 的宿主不该被强拉一份 `@types/pg` 进来。类型面只需要三个成员。
 */
export interface PgQueryResultRow {
  readonly [column: string]: unknown
}

export interface PgClientLike {
  query<R extends object = PgQueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null }>
  release(): void
}

export interface PgPoolLike {
  connect(): Promise<PgClientLike>
  query<R extends object = PgQueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: R[]; rowCount: number | null }>
  end(): Promise<void>
}

/**
 * 建池工厂：宿主把 `new Pool(...)` 交进来（本包不认 `pg` 的构造签名）。
 *
 * 异步是因为 `pg` 由 `drivers/index.ts` 动态 `import()` 加载（静态 import 会让
 * 浏览器产物在模块求值期 `require('tls')` 整片失败）。
 */
export type PgPoolFactory = (options: DbConnectOptions) => Promise<PgPoolLike>

/**
 * PostgreSQL 方言的连接实现。
 *
 * `pg` 的 `Pool` 由 `drivers/index.ts` 通过**动态 import** 建出来（见那里的说明）：
 * 本文件静态 import `pg` 会让浏览器产物在模块求值期就 `require('tls')` / `require('dns')`
 * 整片失败 —— 实测 `bun build --target=browser` 报三条
 * `Browser build cannot require() Node.js builtin`。
 */
export async function connectPostgres(
  name: string,
  options: DbConnectOptions,
  poolOf: PgPoolFactory,
): Promise<DbConnection> {
  const pool = await poolOf(options)
  // 建池是惰性的，但「连不上」必须在装配期就报出来（`ready()` 的语义）。
  // 租一条再还回去：这一步同时验了连接串、网络与认证。
  const probe = await pool.connect()
  probe.release()

  return {
    driver: name,
    dialect: 'postgres',
    async query<R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<DbQueryResult<R>> {
      const result = await pool.query<R>(text, [...params])
      return { rows: result.rows, affected: result.rowCount ?? 0 }
    },
    async transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T> {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const value = await fn({
          async query<R extends object = Record<string, unknown>>(
            text: string,
            params: readonly unknown[] = [],
          ): Promise<DbQueryResult<R>> {
            const result = await client.query<R>(text, [...params])
            return { rows: result.rows, affected: result.rowCount ?? 0 }
          },
        })
        await client.query('COMMIT')
        return value
      } catch (error) {
        try {
          await client.query('ROLLBACK')
        } catch {
          // ROLLBACK 失败不覆盖原始错误，交给下面的 release 归还连接。
        }
        throw error
      } finally {
        client.release()
      }
    },
    close: () => pool.end(),
  }
}
