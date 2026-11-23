import { Context } from '@deepseek-ai/cordis'
import { Db } from '../../backend/index.ts'
import { useSqlJsDatabase, type SqlJsDatabase } from '../../backend/driver/sqljs.ts'
import type { NamingOverrides } from '../../backend/naming.ts'

/**
 * 两种方言的同一套夹具。
 *
 * 为什么要求「同一套」：本轮的核心风险是**方言分叉**（占位符 `$1` vs `?`、
 * 编号精度、`RETURNING` 与 `changes()`）。如果两种方言各自写一份夹具，
 * 「两边都绿」只能证明两份夹具各自自洽，证明不了业务代码在两边同形。
 *
 * PG 侧连的是本机 `pg-tst-252`（`127.0.0.1:55432`，`tst/tst`），库名由用例给，
 * 每个用例自己建/清表 —— 与 `platform-db` 的真库用例同一个口径。
 */

export interface PostgresOptions {
  readonly database: string
  readonly host?: string
  readonly port?: number
  readonly user?: string
  readonly password?: string
  /** 表名 / 列名覆盖；走 `DbConnectOptions.naming`，与生产装配同一条路径。 */
  readonly naming?: NamingOverrides
}

/** 在 PG 上装一个 Db 插件，返回 `{ db, dispose }`。 */
export async function openPostgres(options: PostgresOptions): Promise<{ db: Db; dispose: () => Promise<void> }> {
  const root = new Context()
  const fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: {
      host: options.host ?? '127.0.0.1',
      port: options.port ?? 55432,
      database: options.database,
      user: options.user ?? 'tst',
      password: options.password ?? 'tst',
      max: 2,
      connectionTimeoutMillis: 5_000,
      statementTimeoutMillis: 10_000,
      ...(options.naming === undefined ? {} : { naming: options.naming }),
    },
  })
  const db = root.grmDb as Db
  return {
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/** 在 sql.js 上装一个 Db 插件，返回 `{ db, raw, dispose }`。 */
export async function openSqlJs(
  SQL: { Database: new (data?: Uint8Array | null) => SqlJsDatabase },
  bytes?: Uint8Array,
  naming?: NamingOverrides,
): Promise<{ db: Db; raw: SqlJsDatabase; dispose: () => Promise<void> }> {
  const raw = bytes === undefined ? new SQL.Database() : new SQL.Database(bytes)
  useSqlJsDatabase(raw)
  const root = new Context()
  const fiber = await root.plugin(Db, {
    driver: 'sqljs',
    options: naming === undefined ? {} : { naming },
  })
  const db = root.grmDb as Db
  return {
    db,
    raw,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}
