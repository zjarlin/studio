import { mkdir, open, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { analyzeMigrations, createHistoryTableSql, normaliseHistoryRow } from './flyway.ts'
import type {
  HistoryRow,
  MigrationBundle,
  MigrationDefinition,
  MigrationOptions,
  MigrationResult,
} from './types.ts'

/** sql.js 的最小数据库能力；业务侧不需要向迁移层暴露其完整类型。 */
export interface SqlJsDatabaseLike {
  exec(sql: string): unknown
  run?(sql: string, params?: readonly unknown[]): unknown
  export?(): Uint8Array
}

interface SqliteRawQueryResult {
  columns?: readonly string[]
  values?: readonly (readonly unknown[])[]
}

interface SqliteQueryConnection extends SqlJsDatabaseLike {
  query?<T>(sql: string, params?: readonly unknown[]): Promise<readonly T[]>
}

/** 将 sql.js 的结果集解释成对象行，避免迁移逻辑耦合 prepare API。 */
export function adaptSqlJsDatabase(database: SqlJsDatabaseLike): SqliteQueryConnection {
  if ('query' in database && typeof database.query === 'function') {
    return database as SqliteQueryConnection
  }
  return {
    exec: (sql) => database.exec(sql),
    run: database.run?.bind(database),
    export: database.export?.bind(database),
    async query<T>(sql: string, params: readonly unknown[] = []): Promise<readonly T[]> {
      if (params.length > 0) {
        if (!database.run) throw new Error('sql.js 数据库未提供 run，无法执行参数化查询')
        const statement = sql.trim()
        if (!/^select\b/i.test(statement)) {
          database.run(statement, params)
          return []
        }
        const quoted = params.map((value) => quoteSqliteLiteral(value)).join(', ')
        return rowsFromExec(database.exec(replaceQuestionMarks(statement, [quoted]))) as T[]
      }
      return rowsFromExec(database.exec(sql)) as T[]
    },
  }
}

function rowsFromExec(result: unknown): Record<string, unknown>[] {
  if (!Array.isArray(result)) return []
  const rows: Record<string, unknown>[] = []
  for (const entry of result as SqliteRawQueryResult[]) {
    const { columns = [], values = [] } = entry
    for (const rawValues of values) {
      rows.push(Object.fromEntries(columns.map((column, index) => [column, rawValues[index]])))
    }
  }
  return rows
}

function replaceQuestionMarks(sql: string, values: readonly string[]): string {
  let index = 0
  return sql.replaceAll('?', () => values[index++] ?? 'NULL')
}

function quoteSqliteLiteral(value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('SQLite 参数必须有限')
    return String(value)
  }
  if (typeof value === 'boolean') return value ? '1' : '0'
  if (value instanceof Uint8Array) return `X'${Buffer.from(value).toString('hex')}'`
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`
  throw new TypeError(`不支持的 SQLite 参数类型: ${typeof value}`)
}

/** 执行 SQLite 迁移；完整 SQL 脚本只调用一次数据库执行入口。 */
export async function migrateSqlite(
  rawDatabase: SqlJsDatabaseLike,
  bundle: MigrationBundle,
  options: MigrationOptions = {},
): Promise<MigrationResult> {
  if (bundle.database !== 'sqlite') throw new Error('SQLite 迁移器只能执行 sqlite bundle')
  const database = adaptSqlJsDatabase(rawDatabase)
  const table = options.table ?? 'flyway_schema_history'

  database.exec(createHistoryTableSql('sqlite', table))
  const history = await readHistory(database, table)
  const plan = analyzeMigrations(bundle, history, options)
  const initialVersion = latestVersion(history)
  const executed: string[] = []
  let nextRank = nextInstalledRank(history)

  for (const migration of plan.pending) {
    const startedAt = Date.now()
    database.exec('BEGIN IMMEDIATE')
    try {
      database.exec(migration.sql)
      database.run?.(insertHistorySql(table), historyValues(
        nextRank,
        migration,
        Date.now() - startedAt,
        options.installedBy ?? 'system-database',
      ))
      database.exec('COMMIT')
    } catch (error) {
      try {
        database.exec('ROLLBACK')
      } catch {
        // 保留迁移本身的原始异常。
      }
      throw error
    }
    executed.push(migrationDisplay(migration))
    nextRank += 1
  }

  const afterHistory = executed.length === 0 ? history : await readHistory(database, table)
  return {
    initialVersion,
    targetVersion: latestVersion(afterHistory),
    migrationsExecuted: executed.length,
    executed,
  }
}

async function readHistory(
  database: SqliteQueryConnection,
  table: string,
): Promise<HistoryRow[]> {
  if (!database.query) throw new Error('SQLite 迁移连接缺少 query 能力')
  const raw = await database.query<Record<string, unknown>>(
    `SELECT * FROM ${quoteSqliteIdentifier(table)} WHERE installed_rank > ? ORDER BY installed_rank`,
    [0],
  )
  return raw.map(normaliseHistoryRow)
}

function quoteSqliteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

function insertHistorySql(table: string): string {
  return `INSERT INTO ${quoteSqliteIdentifier(table)} (installed_rank, version, description, type, script, checksum, installed_by, execution_time, success) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
}

function historyValues(
  rank: number,
  migration: MigrationDefinition,
  executionTime: number,
  installedBy: string,
): readonly unknown[] {
  return [
    rank,
    migration.version,
    migration.description,
    'SQL',
    migration.script,
    migration.checksum,
    installedBy,
    executionTime,
    true,
  ]
}

function migrationDisplay(migration: MigrationDefinition): string {
  return migration.version ?? migration.description
}

function latestVersion(history: readonly HistoryRow[]): string | null {
  return [...history]
    .filter((row) => row.success && row.version !== null)
    .sort((left, right) => left.installedRank - right.installedRank)
    .at(-1)?.version ?? null
}

function nextInstalledRank(history: readonly HistoryRow[]): number {
  return history.reduce((maximum, row) => Math.max(maximum, row.installedRank), 0) + 1
}

/** 将 sql.js 的当前内存数据库导出，供宿主显式持久化或继续复用。 */
export function exportSqliteDatabase(database: SqlJsDatabaseLike): Uint8Array {
  if (!database.export) throw new Error('sql.js 数据库未提供 export')
  return database.export()
}

/**
 * 原子写回 sql.js 数据库文件。
 * 导出或写入失败不会覆盖原文件，成功后才用临时文件替换目标。
 */
export async function persistSqliteFileAtomically(
  database: SqlJsDatabaseLike,
  location: string,
): Promise<void> {
  const bytes = exportSqliteDatabase(database)
  const directory = dirname(location)
  await mkdir(directory, { recursive: true })
  const temporaryFile = `${location}.${process.pid}.${Date.now()}.tmp`
  const handle = await open(temporaryFile, 'wx')
  try {
    await handle.writeFile(bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }

  try {
    await rename(temporaryFile, location)
  } catch (error) {
    await rm(temporaryFile, { force: true })
    throw error
  }
}
