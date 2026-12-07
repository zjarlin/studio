import { Database } from 'bun:sqlite'
import type {
  LogEntry,
  LogLevel,
  Revision,
  RevisionSummary,
  Val,
  ValTrigger,
} from '../shared/contract.ts'

interface ValRow {
  id: string
  name: string
  trigger: ValTrigger
  schedule: string | null
  revision: number
  enabled: number
  created_at: number
  updated_at: number
}

interface RevisionRow {
  val_id: string
  revision: number
  code: string
  created_at: number
}

interface LogRow {
  id: number
  val_id: string
  revision: number
  level: LogLevel
  message: string
  at: number
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS vals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('http', 'cron')),
  schedule TEXT,
  revision INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS revisions (
  val_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  code TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (val_id, revision)
);
CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  val_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS secrets (
  val_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (val_id, key)
);
CREATE INDEX IF NOT EXISTS idx_logs_id ON logs (id DESC);
`

function toVal(row: ValRow): Val {
  return {
    id: row.id,
    name: row.name,
    trigger: row.trigger,
    schedule: row.schedule,
    revision: row.revision,
    enabled: row.enabled === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** 只做持久化。执行、调度、路由都在别处。 */
export class ValStore {
  readonly #db: Database
  readonly #now: () => number
  readonly #logRetention: number

  constructor(dbPath: string, options: { now?: () => number; logRetention?: number } = {}) {
    this.#db = new Database(dbPath, { create: true })
    this.#db.run('PRAGMA journal_mode = WAL')
    this.#db.run(SCHEMA)
    this.#now = options.now ?? (() => Date.now())
    this.#logRetention = options.logRetention ?? 5000
  }

  list(): Val[] {
    const rows = this.#db.query('SELECT * FROM vals ORDER BY updated_at DESC').all() as ValRow[]
    return rows.map(toVal)
  }

  get(id: string): Val | null {
    const row = this.#db.query('SELECT * FROM vals WHERE id = ?').get(id) as ValRow | null
    return row ? toVal(row) : null
  }

  create(input: {
    id: string
    name: string
    trigger: ValTrigger
    code: string
    schedule?: string | null
  }): Val {
    const at = this.#now()
    this.#db.transaction(() => {
      this.#db.run(
        'INSERT INTO vals (id, name, trigger, schedule, revision, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1, ?, ?)',
        [input.id, input.name, input.trigger, input.schedule ?? null, at, at],
      )
      this.#db.run('INSERT INTO revisions (val_id, revision, code, created_at) VALUES (?, 1, ?, ?)', [
        input.id,
        input.code,
        at,
      ])
    })()
    return this.get(input.id) as Val
  }

  /** 发布新版本并立即生效，返回新版本号。 */
  saveRevision(id: string, code: string): number {
    const current = this.get(id)
    if (!current) throw new Error(`val 不存在：${id}`)
    const next = current.revision + 1
    const at = this.#now()
    this.#db.transaction(() => {
      this.#db.run('INSERT INTO revisions (val_id, revision, code, created_at) VALUES (?, ?, ?, ?)', [
        id,
        next,
        code,
        at,
      ])
      this.#db.run('UPDATE vals SET revision = ?, updated_at = ? WHERE id = ?', [next, at, id])
    })()
    return next
  }

  /** 回滚 = 把旧源码重新发布成新版本，历史保持线性可审计。 */
  rollback(id: string, revision: number): number {
    const target = this.getRevision(id, revision)
    if (!target) throw new Error(`版本不存在：${id}@${revision}`)
    return this.saveRevision(id, target.code)
  }

  getRevision(id: string, revision: number): Revision | null {
    const row = this.#db
      .query('SELECT * FROM revisions WHERE val_id = ? AND revision = ?')
      .get(id, revision) as RevisionRow | null
    if (!row) return null
    return { valId: row.val_id, revision: row.revision, code: row.code, createdAt: row.created_at }
  }

  activeRevision(id: string): Revision | null {
    const current = this.get(id)
    return current ? this.getRevision(id, current.revision) : null
  }

  listRevisions(id: string): RevisionSummary[] {
    const rows = this.#db
      .query('SELECT revision, created_at FROM revisions WHERE val_id = ? ORDER BY revision DESC')
      .all(id) as Array<{ revision: number; created_at: number }>
    return rows.map((row) => ({ revision: row.revision, createdAt: row.created_at }))
  }

  rename(id: string, name: string): void {
    this.#db.run('UPDATE vals SET name = ?, updated_at = ? WHERE id = ?', [name, this.#now(), id])
  }

  setEnabled(id: string, enabled: boolean): void {
    this.#db.run('UPDATE vals SET enabled = ?, updated_at = ? WHERE id = ?', [enabled ? 1 : 0, this.#now(), id])
  }

  setSchedule(id: string, schedule: string | null): void {
    this.#db.run('UPDATE vals SET schedule = ?, updated_at = ? WHERE id = ?', [schedule, this.#now(), id])
  }

  remove(id: string): void {
    this.#db.transaction(() => {
      this.#db.run('DELETE FROM revisions WHERE val_id = ?', [id])
      this.#db.run('DELETE FROM logs WHERE val_id = ?', [id])
      this.#db.run('DELETE FROM secrets WHERE val_id = ?', [id])
      this.#db.run('DELETE FROM vals WHERE id = ?', [id])
    })()
  }

  appendLog(valId: string, revision: number, level: LogLevel, message: string): void {
    this.#db.run('INSERT INTO logs (val_id, revision, level, message, at) VALUES (?, ?, ?, ?, ?)', [
      valId,
      revision,
      level,
      message.slice(0, 8000),
      this.#now(),
    ])
    this.#db.run('DELETE FROM logs WHERE id NOT IN (SELECT id FROM logs ORDER BY id DESC LIMIT ?)', [
      this.#logRetention,
    ])
  }

  recentLogs(limit = 200, valId?: string): LogEntry[] {
    const rows = valId
      ? (this.#db.query('SELECT * FROM logs WHERE val_id = ? ORDER BY id DESC LIMIT ?').all(valId, limit) as LogRow[])
      : (this.#db.query('SELECT * FROM logs ORDER BY id DESC LIMIT ?').all(limit) as LogRow[])
    return rows.map((row) => ({
      id: row.id,
      valId: row.val_id,
      revision: row.revision,
      level: row.level,
      message: row.message,
      at: row.at,
    }))
  }

  /** 读取密钥。返回明文，只供执行侧使用，不经 API 直接外泄。 */
  secretsOf(valId: string): Record<string, string> {
    const rows = this.#db.query('SELECT key, value FROM secrets WHERE val_id = ?').all(valId) as Array<{
      key: string
      value: string
    }>
    const result: Record<string, string> = {}
    for (const row of rows) result[row.key] = row.value
    return result
  }

  /** 只给键名，值一律脱敏。 */
  secretKeysOf(valId: string): string[] {
    const rows = this.#db.query('SELECT key FROM secrets WHERE val_id = ? ORDER BY key').all(valId) as Array<{
      key: string
    }>
    return rows.map((row) => row.key)
  }

  setSecret(valId: string, key: string, value: string): void {
    this.#db.run('INSERT INTO secrets (val_id, key, value) VALUES (?, ?, ?) ON CONFLICT(val_id, key) DO UPDATE SET value = excluded.value', [
      valId,
      key,
      value,
    ])
  }

  deleteSecret(valId: string, key: string): void {
    this.#db.run('DELETE FROM secrets WHERE val_id = ? AND key = ?', [valId, key])
  }

  close(): void {
    this.#db.close()
  }
}
