import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { Database } from 'bun:sqlite'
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
 * Bun 内置 SQLite 驱动。
 *
 * 与 {@link betterSqliteDriver} 的连接/事务/锁实现完全相同（都走
 * {@link sqliteConnection}），差别只在「怎么开库、怎么执行一条语句」。
 *
 * ## 为什么单机发行必须用它
 *
 * `better-sqlite3` 是原生 addon。`bun build --compile --target=bun-windows-x64`
 * 在 Linux/macOS 上交叉编译时无法把 Windows/macOS 的 `.node` 嵌进产物；Bun 会把
 * 它留成一条指向**构建机绝对路径**的运行期 require，客户机启动即报
 * `Cannot find module '\\tmp\\...\\better_sqlite3.node'`。`bun:sqlite` 是 Bun
 * 自带的 SQLite 实现，不需要原生 addon，交叉编译后可直接运行。
 *
 * ## 与 better-sqlite3 的 API 差异
 *
 * - 读语句用 `statement.columnNames` 判断，取行用 `statement.values()`（二维数组）；
 * - 写语句用 `statement.run(...)`，返回 `{ changes, lastInsertRowid }`；
 * - 命名参数用 `statement.run({ name: value })`（`:name`）或 `{ $name: value }`（`$name`）。
 */
export const bunSqliteDriver: DbDriver = {
  name: 'bun-sqlite',
  connect(options: DbConnectOptions): DbConnection {
    if (options.sqlJsDatabase !== undefined) {
      throw new Error(
        'tgm-ext: bun-sqlite 驱动不接受调用方已打开的库；测试夹具请用 better-sqlite3 驱动。',
      )
    }
    const location = options.location
    if (location !== undefined) {
      mkdirSync(dirname(location), { recursive: true })
    }
    const database = new Database(location ?? ':memory:')
    // 外键显式打开：Bun 的默认值随编译参数变化，不能把静默入库的孤儿行留给运行时。
    database.exec('PRAGMA foreign_keys = ON')
    database.exec('PRAGMA busy_timeout = 5000')
    return sqliteConnection(engineOf(database), options.naming)
  },
}

function engineOf(database: Database): SqliteEngine {
  return {
    name: 'bun-sqlite',
    owns: true,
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
 * 交给 `SqliteDriver` 的最小面（与 better-sqlite3 驱动同形）。
 *
 * 上游调用 `prepare(sql).raw(true).all(values)`；`values` 是一个数组。读语句走
 * `values()`，写语句走 `run()` 并记录受影响行数。
 */
function driverFacingDatabase(database: Database): unknown {
  return {
    exec(sql: string): void {
      database.exec(sql)
    },
    prepare(sql: string) {
      const statement = database.prepare(sql)
      return {
        raw(_enabled = true) {
          return this
        },
        all(params: readonly unknown[] = []): unknown[][] {
          const values = params.map(bindValue)
          try {
            if (statement.columnNames.length === 0) {
              const info = values.length === 0 ? statement.run() : statement.run(...values as never[])
              const rows: unknown[][] = []
              recordRawSqlMeta(rows, { rowCount: Number(info.changes), columns: [] })
              return rows
            }
            const columns = [...statement.columnNames]
            const rows = (values.length === 0 ? statement.values() : statement.values(...values as never[])) as unknown[][]
            recordRawSqlMeta(rows, { rowCount: rows.length, columns })
            return rows
          } finally {
            statement.finalize()
          }
        },
        run(...params: unknown[]): { changes: number } {
          const values = params.map(bindValue)
          try {
            const info = values.length === 0 ? statement.run() : statement.run(...values as never[])
            return { changes: Number(info.changes) }
          } finally {
            statement.finalize()
          }
        },
      }
    },
  }
}

function rawExecutorOf(database: Database): RawSqlExecutor {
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
  database: Database,
  text: string,
  params: readonly unknown[] | undefined,
): DbQueryResult<R> {
  const statement = database.prepare(text)
  const values = (params ?? []).map(bindValue)
  try {
    if (statement.columnNames.length > 0) {
      const columns = [...statement.columnNames]
      const rawRows = (values.length === 0 ? statement.values() : statement.values(...values as never[])) as unknown[][]
      const rows = rawRows.map((raw) => {
        const row: Record<string, unknown> = {}
        for (const [index, column] of columns.entries()) row[column] = raw[index]
        return row as R
      })
      return { rows, rowCount: rows.length, columns }
    }
    const info = values.length === 0 ? statement.run() : statement.run(...values as never[])
    return { rows: [], rowCount: Number(info.changes), columns: [] }
  } finally {
    statement.finalize()
  }
}

function bindValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString().replace('T', ' ').slice(0, 19)
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value === undefined) return null
  return value
}

// 模块加载即注册：调用方 import 了本子路径，`plugin(Db)` 就能直接按这个名字找驱动。
registerDefaultDriver(bunSqliteDriver)
