import { Context } from '@deepseek-ai/cordis'
import { Db } from '../../backend/index.ts'
import { postgresDriver } from '../../backend/driver/postgres.ts'
import type { SqlJsDatabase } from '../../backend/driver/sqljs.ts'
import type { NamingOverrides } from '../../backend/naming.ts'

/**
 * 两种方言的同一套夹具。
 *
 * 为什么要求「同一套」：本轮的核心风险是**方言分叉**（占位符 `$1` vs `?`、
 * 编号精度、`RETURNING` 与 `changes()`）。如果两种方言各自写一份夹具，
 * 「两边都绿」只能证明两份夹具各自自洽，证明不了业务代码在两边同形。
 *
 * PG 侧连的是本机 `pg-tst-252`（`127.0.0.1:55432`，`tst/tst`），库名由用例给，
 * 每个用例自己建/清表 —— 与 `tests/connection/postgres.test.ts` 同一个口径。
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
  // postgres 不再是内置驱动（根入口不能静态 import `pg`，否则浏览器产物整片失败，
  // 见 `backend/index.ts` 构造函数里的实测注释）。夹具按装配层的同一方式显式注册。
  db.useDriver(postgresDriver)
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
  const root = new Context()
  const fiber = await root.plugin(Db, {
    driver: 'sqljs',
    // 内存库句柄挂在**连接参数**上（不是一个进程级全局）：同一进程里多条 sql.js 连接
    // 各用各的库。之前是 `useSqlJsDatabase(raw)` + 模块级变量，两个应用并存时
    // 后建的那个会把先建的顶掉，症状是「甲的写入出现在乙的表里」。
    options: { sqlJsDatabase: raw, ...(naming === undefined ? {} : { naming }) },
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
