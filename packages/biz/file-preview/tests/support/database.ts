import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import {
 Db 
} from '@zjarlin/tgm-ext/backend'
import type { HistoryContext, HistorySession } from '../../backend/store/history-store.ts'

/**
 * 文件预览历史用例的真 sql.js 夹具。
 *
 * ## 为什么读真迁移脚本而不是手抄 DDL
 *
 * 建表语句直接读 `backend-ts/migrations/host/sqlite/V20270134_100000__file_preview.sql`
 * —— 手抄一份列集合会在下一次改迁移时悄悄漂移，症状是「用例全绿、真库 500」。
 * 读文件也顺带让「这条迁移能被 sql.js 执行」变成每次跑用例都验一次的事实
 * （`?N` 占位符、`length(blob)`、`ON CONFLICT (…) DO UPDATE` 都在真驱动上跑）。
 *
 * ## 事务边界
 *
 * 被测的是 `store/` 的纯函数集合 `(ctx, session, …)`，事务由夹具开：
 * 与生产 `PreviewService` 的一次 `db.transaction()` 同形。
 */
const HERE = dirname(fileURLToPath(import.meta.url))
const MIGRATION = resolve(
  HERE,
  '../../../../../../backend-ts/migrations/host/sqlite/V20270134_100000__file_preview.sql',
)

export const TENANT = '2002'
export const USER = '1'
export const OTHER = '2'

export interface HistoryDatabase {
  readonly ctx: HistoryContext
  /** 开一个事务并把 session 交给被测 store。 */
  transaction<T>(run: (session: HistorySession) => Promise<T>): Promise<T>
  /** 只读（不开事务），用于断言「刚才那次写确实提交了」。 */
  read<T>(run: (session: HistorySession) => Promise<T>): Promise<T>
  /** 把「现在」往前拨；30 天边界靠它，而不是 `sleep`。 */
  advance(milliseconds: number): void
  now(): number
  dispose(): Promise<void>
}

export async function openHistorySqlite(): Promise<HistoryDatabase> {
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, { driver: 'better-sqlite3', options: { sqlJsDatabase: raw.native } })
  const db = root.grmDb
  const connection = db.connection()
  const schema = readFileSync(MIGRATION, 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
  // `sql.js` 的 `exec()` 只执行第一条、其余静默丢弃，所以逐条 `query()`。
  for (const statement of schema.split(';')) {
    const trimmed = statement.trim()
    if (trimmed !== '') await connection.query(trimmed)
  }

  let clock = 1_700_000_000_000
  const ctx: HistoryContext = { db, now: () => clock }
  return {
    ctx,
    async transaction(run) {
      await connection.query('BEGIN IMMEDIATE')
      try {
        const value = await run(connection as unknown as HistorySession)
        await connection.query('COMMIT')
        return value
      } catch (error) {
        await connection.query('ROLLBACK')
        throw error
      }
    },
    async read(run) {
      return run(connection as unknown as HistorySession)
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
