import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'
import type {
  DbConnectOptions,
  DbConnection,
  DbDriver,
  DbQueryResult,
} from '../contract.ts'
import { recordRawSqlMeta, type RawSqlExecutor } from '../sql-client-extension.ts'
import { sqliteConnection, type SqliteEngine } from './sqlite-session.ts'
import { registerDefaultDriver } from './defaults.ts'

/**
 * Node / Bun 的 SQLite 驱动。
 *
 * 连接对象、事务、锁、`withNaming()` 全在 {@link sqliteConnection} 里，与 `sqljs`
 * 共用同一份实现；本文件只有「开库 + 一条语句怎么执行」。
 *
 * `@ts-grm/sql` 的 `SqliteDriver` 要的是 better-sqlite3 的
 * `prepare().raw(true).all(values)` 与 `exec()`。Bun 1.4.5 上
 * `better-sqlite3@13.2.0` 已不再 panic，且 `bun build --compile` 能把原生
 * addon 编进单机二进制。浏览器形态仍然走内置 `sqljs`：原生模块进不了浏览器图。
 *
 * 外键显式打开。better-sqlite3 默认就是 ON，但默认值写在编译宏里，换构建
 * 参数不会在这里响一声。不开的话孤儿行静默入库，写失败分类走不到 `reference`。
 */
export const betterSqliteDriver: DbDriver = {
  name: 'better-sqlite3',
  connect(options: DbConnectOptions): DbConnection {
    const location = options.location
    if (location !== undefined) {
      mkdirSync(dirname(location), { recursive: true })
    }
    // `sqlJsDatabase` 这个字段名是历史包袱（原先只收 sql.js 的库）。现在它表示
    // 「调用方已经开好的内存库」：测试夹具与单机内存形态把 `better-sqlite3` 的
    // `Database` 交进来，驱动就不自己开一份。句柄归调用方，`close()` 不关它。
    const given = asDatabase(options.sqlJsDatabase)
    const database = given ?? new Database(location ?? ':memory:')
    if (given === undefined) {
      // 外键显式打开：默认值写在编译宏里，换构建参数不会在这里响一声。
      database.pragma('foreign_keys = ON')
      database.pragma('busy_timeout = 5000')
    }
    return sqliteConnection(engineOf(database, given === undefined), options.naming)
  },
}

/** 调用方交进来的库：只认 better-sqlite3 的 `Database` 形状（`prepare` + `exec`）。 */
function asDatabase(value: unknown): Database.Database | undefined {
  if (value === undefined) return undefined
  const candidate = value as { prepare?: unknown; exec?: unknown; serialize?: unknown }
  if (typeof candidate.prepare !== 'function' || typeof candidate.exec !== 'function') {
    throw new Error(
      'tgm-ext: sqlJsDatabase 不是 better-sqlite3 的 Database（缺 prepare / exec）。'
      + '测试夹具请用 @zjarlin/tgm-ext/sqlite-memory 的 createMemoryDatabase().native。',
    )
  }
  return value as Database.Database
}

function engineOf(database: Database.Database, owns: boolean): SqliteEngine {
  return {
    name: 'better-sqlite3',
    owns,
    lockKey: database,
    driverFacing: driverFacingDatabase(database),

    query: <R extends object = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<R>> => Promise.resolve(runQuery<R>(database, text, params)),

    begin: () => database.exec('begin'),
    commit: () => database.exec('commit'),
    rollback: () => database.exec('rollback'),

    rawExecutor: () => rawExecutorOf(database),

    async ping() {
      database.prepare('select 1').get()
    },

    async close() {
      database.close()
    },
  }
}

/**
 * 交给 `SqliteDriver` 的最小面。
 *
 * 上游调用的是 `prepare(sql).raw(true).all(values)`，`values` 是**一个数组**，
 * 不是 better-sqlite3 的剩余参数。直接把 `Database` 交进去，`all([1])` 会被当成
 * 绑定一个 blob。这里按上游的调用形状包一层，并把布尔 / `undefined` 收成
 * SQLite 能绑定的值。
 *
 * 不返回行的语句走 `run()`：`all()` 在 better-sqlite3 上会抛
 * `This statement does not return data`。`rawSql` 的写语句要的是受影响行数，
 * 记在返回的空数组上。
 */
function driverFacingDatabase(database: Database.Database): unknown {
  return {
    exec(sql: string): void {
      database.exec(sql)
    },
    prepare(sql: string) {
      const statement = database.prepare(sql)
      return {
        raw(enabled = true) {
          // 上游 `SqliteExecutor` 对每条语句都调 `raw(true)`，包括 INSERT/UPDATE。
          // better-sqlite3 在非 reader 语句上直接抛 `The raw() method is only for
          // statements that return data` —— 这里跳过，写语句走下面的 `run()`。
          if (statement.reader) statement.raw(enabled)
          return this
        },
        all(params: readonly unknown[] = []): unknown[][] {
          const values = params.map(bindValue)
          if (!statement.reader) {
            const info = values.length === 0 ? statement.run() : statement.run(...values)
            const rows: unknown[][] = []
            recordRawSqlMeta(rows, { rowCount: Number(info.changes), columns: [] })
            return rows
          }
          const columns = statement.columns().map((column) => column.name)
          const rows = (values.length === 0 ? statement.raw().all() : statement.raw().all(...values)) as unknown[][]
          recordRawSqlMeta(rows, { rowCount: rows.length, columns })
          return rows
        },
        run(...params: unknown[]): { changes: number } {
          const values = params.map(bindValue)
          const info = values.length === 0 ? statement.run() : statement.run(...values)
          return { changes: Number(info.changes) }
        },
      }
    },
  }
}

function rawExecutorOf(database: Database.Database): RawSqlExecutor {
  const facing = driverFacingDatabase(database) as {
    prepare(sql: string): { all(params: readonly unknown[]): unknown[][] }
  }
  return {
    async executeStatement(text, args) {
      return facing.prepare(text).all(args.map((arg) => arg.value))
    },
  }
}

function runQuery<R extends object = Record<string, unknown>>(
  database: Database.Database,
  text: string,
  params: readonly unknown[] | undefined,
): DbQueryResult<R> {
  const statement = database.prepare(text)
  const values = (params ?? []).map(bindValue)
  if (statement.reader) {
    const columns = statement.columns().map((column) => column.name)
    const rawRows = (values.length === 0 ? statement.raw().all() : statement.raw().all(...values)) as unknown[][]
    const rows = rawRows.map((raw) => {
      const row: Record<string, unknown> = {}
      for (const [index, column] of columns.entries()) row[column] = raw[index]
      return row as R
    })
    return { rows, rowCount: rows.length, columns }
  }
  const info = values.length === 0 ? statement.run() : statement.run(...values)
  return { rows: [], rowCount: Number(info.changes), columns: [] }
}

function bindValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString().replace('T', ' ').slice(0, 19)
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value === undefined) return null
  return value
}

// 模块加载即注册：调用方 import 了本子路径，`plugin(Db)` 就能直接按这个名字找驱动。
registerDefaultDriver(betterSqliteDriver)
