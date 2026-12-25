import {
  recordRawSqlMeta,
  Db,
} from '@zjarlin/tgm-ext/backend'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { Db } from '@zjarlin/tgm-ext/backend'
import { Vault } from '../../backend/cipher.ts'
import { createCore, type Core } from '../../backend/store/core.ts'
import type { MemorySession } from '../../backend/sql.ts'

/**
 * 随心记用例的真 sql.js 夹具。
 *
 * ## 用真迁移脚本，不手抄 DDL
 *
 * 建表语句直接读 `backend-ts/migrations/host/sqlite/V20270133_100000__memory.sql`
 * —— 手抄一份列集合会在下一次改迁移时悄悄漂移，而症状是「用例全绿、真库 500」。
 * 读文件也顺带把「SQLite 迁移能不能被 sql.js 执行」变成每次跑用例都验一次的事实。
 *
 * ## 为什么每条语句单独 `query()` 一次
 *
 * `sql.js` 的 `db.exec()` 只执行串里的第一条、其余**静默丢弃**；驱动的
 * `DbConnection.query()` 对多语句也只走 `prepare()` 的第一条。所以这里按 `;`
 * 切开、逐条执行，与宿主的迁移执行器同一条口径。
 *
 * ## 事务边界
 *
 * 用例调的是 `store/` 里的纯函数集合 `(core, session, …)`，事务由夹具开：
 * 与生产 `MemoryCore.transaction()` 同形（`BEGIN` → 回调 → `COMMIT`），
 * 于是「事务里能看到未提交的写」也一并被验证。
 */
const HERE = dirname(fileURLToPath(import.meta.url))
const MIGRATION = resolve(
  HERE,
  '../../../../../../backend-ts/migrations/host/sqlite/V20270133_100000__memory.sql',
)

/** 测试租户 / 用户：与宿主 `dev` 库的 admin 同值，断言里的字符串因此与线上同形。 */
export const TENANT = '2002'
export const USER = '1'
export const OTHER = '2'

export interface MemoryDatabase {
  readonly db: Db
  readonly core: Core
  /** 开一个事务，把 `(core, session)` 交给被测 store。 */
  transaction<T>(run: (session: MemorySession) => Promise<T>): Promise<T>
  /** 只读（不开事务），用于断言「刚才那次写确实提交了」。 */
  read<T>(run: (session: MemorySession) => Promise<T>): Promise<T>
  /** 把「现在」往前拨；分享过期、租约超时都靠它，而不是 `sleep`。 */
  advance(milliseconds: number): void
  now(): number
  dispose(): Promise<void>
}

export async function openMemorySqlite(): Promise<MemoryDatabase> {
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, { driver: 'better-sqlite3', options: { sqlJsDatabase: raw.native } })
  const db = root.grmDb
  // `Db.query` 不需要模型；但 `transaction()` 会 `requireModels()`。随心记的
  // store 不用 ORM 端口，所以这里手工开 `BEGIN` / `COMMIT`，与驱动的事务语义同形
  // （单写者），不额外注册一个假模型。
  const connection = db.connection()
  const schema = readFileSync(MIGRATION, 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
  for (const statement of schema.split(';')) {
    const trimmed = statement.trim()
    if (trimmed !== '') await connection.query(trimmed)
  }

function memorySessionOf(connection: { query(text: string, params?: readonly unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number; columns?: readonly string[] }> }): MemorySession {
  return {
    sql: {
      rawSql: async (text, params) => {
        const result = await connection.query(text, params)
        const columns = result.columns ?? (result.rows[0] === undefined ? [] : Object.keys(result.rows[0]))
        const rows = result.rows.map((row) => columns.map((column) => row[column]))
        recordRawSqlMeta(rows, { rowCount: result.rowCount, columns })
        return rows
      },
    },
  }
}

  let clock = 1_700_000_000_000
  const core = createCore({ db, vault: Vault.of('memory-tests-key'), now: () => clock })
  return {
    db,
    core,
    async transaction(run) {
      await connection.query('BEGIN IMMEDIATE')
      try {
        const value = await run(memorySessionOf(connection))
        await connection.query('COMMIT')
        return value
      } catch (error) {
        await connection.query('ROLLBACK')
        throw error
      }
    },
    async read(run) {
      return run(memorySessionOf(connection))
    },
    advance(milliseconds) {
      clock += milliseconds
    },
    now() {
      return clock
    },
    async dispose() {
      await fiber.dispose()
    },
  }
}
