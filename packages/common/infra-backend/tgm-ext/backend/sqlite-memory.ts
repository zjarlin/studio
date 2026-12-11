import Database from 'better-sqlite3'
// 顺带注册驱动：测试夹具 import 本文件就为了拿一份内存库，而它们随后会用
// `driver: 'better-sqlite3'` 去装 `Db`。让这里负责注册，调用点少一句。
import { betterSqliteDriver } from './driver/better-sqlite3.ts'
import { registerDefaultDriver } from './driver/defaults.ts'

/**
 * 测试与单机形态用的**内存 SQLite**：better-sqlite3 实现，对外是 sql.js 的
 * `Database` 形状。
 *
 * ## 为什么需要它
 *
 * 本仓原先用 `sql.js` 当测试内存库。`sql.js` 是 WASM，唯一的存在理由是
 * 「浏览器也能跑」；可本仓的浏览器形态从不碰 SQLite（前端全走 HTTP）。
 * 它真正服务的是 90 多个测试夹具，而那些夹具只用到两个成员：
 *
 * ```ts
 * db.exec('insert …')            // 写
 * db.exec('select …')[0].values  // 读，二维数组
 * db.run('insert … where id = ?', [1])
 * ```
 *
 * 换成 better-sqlite3 之后测试跑的是**生产同款引擎**（外键默认 ON、更是同一套
 * 错误码），而 API 形状由本文件兜住，调用点不用改。
 *
 * ## 映射规则
 *
 * - `exec(sql)`：单条查询返回 `[{ columns, values }]`，与 sql.js 同形；
 *   多语句脚本（迁移）整段执行并回 `[]`。
 * - `run(sql, params)`：带参数执行，回 undefined（sql.js 的 `run` 也不回值）。
 * - `export()`：`serialize()` 的字节，供 `flyway-ts` 的原子写回复用。
 * - `close()`：真的关库。
 *
 * 本文件只在 Node / Bun 下可用（原生 addon）。浏览器形态本来就不需要 SQLite。
 */
/** `exec()` 的结果：单条查询是 `[{ columns, values }]`，脚本是 `[]`。 */
export interface MemoryQueryResult {
  readonly columns: string[]
  readonly values: unknown[][]
}

export type MemoryExecResult = MemoryQueryResult[]

export interface MemoryDatabase {
  /** 与 flyway 的 `SqlJsDatabaseLike` 同形：单条查询回 `[{ columns, values }]`，脚本回 `[]`。 */
  exec(sql: string): MemoryExecResult
  run(sql: string, params?: unknown[] | Record<string, unknown> | null): unknown
  export(): Uint8Array
  close(): void
  /** sql.js 形状里没有，但宿主探活与少数夹具要直接拿底层句柄。 */
  readonly native: Database.Database
}

export function createMemoryDatabase(bytes?: Uint8Array): MemoryDatabase {
  const database = new Database(bytes === undefined ? ':memory:' : Buffer.from(bytes))
  // sql.js 默认 FK=OFF，本仓既有 SQLite 迁移链按该默认编写；这里保持一致的
  // 迁移语义。业务连接（`betterSqliteDriver`）自己显式打开。
  database.pragma('foreign_keys = OFF')

  return {
    native: database,
    exec(sql: string): MemoryExecResult {
      const text = sql.trim()
      if (!isSingleQuery(text)) {
        database.exec(sql)
        return []
      }
      const statement = database.prepare(text)
      try {
        const columns = statement.reader ? statement.columns().map((column) => column.name) : []
        const values = statement.reader ? (statement.raw().all() as unknown[][]) : []
        return [{ columns, values }]
      } finally {
        // better-sqlite3 的 statement 不要求显式 free；保留 try 只是为了形状一致。
      }
    },
    run(sql: string, params?: unknown[] | Record<string, unknown> | null): unknown {
      const statement = database.prepare(sql)
      // 绑定值归一：better-sqlite3 只收 number / string / bigint / buffer / null。
      // 迁移历史里有 `success: true`，不转会在插入 `flyway_schema_history` 时抛
      // `SQLite3 can only bind numbers, strings, bigints, buffers, and null`。
      const bound = Array.isArray(params) ? params.map(bindValue) : params
      if (Array.isArray(bound)) statement.run(...bound as never[])
      else if (bound != null) statement.run(bound as never)
      else statement.run()
      return undefined
    },
    export(): Uint8Array {
      return new Uint8Array(database.serialize())
    },
    close(): void {
      database.close()
    },
  }
}

/** 以 select / pragma / with / explain 开头且不含中间分号的，按单条查询处理。 */
function isSingleQuery(sql: string): boolean {
  if (!/^(select|pragma|with|explain|values)\b/i.test(sql)) return false
  return !sql.replace(/;+\s*$/, '').includes(';')
}

// 模块加载即注册：夹具 import 了内存库，`plugin(Db, { driver: 'better-sqlite3' })` 就能直接找到驱动。
registerDefaultDriver(betterSqliteDriver)

function bindValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString().replace('T', ' ').slice(0, 19)
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value === undefined) return null
  return value
}
