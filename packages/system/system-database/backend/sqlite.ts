import { mkdir, open, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { analyzeMigrations, createHistoryTableSql, maxVersion, normaliseHistoryRow } from './flyway.ts'
import type {
  HistoryRow,
  MigrationBundle,
  MigrationDefinition,
  MigrationOptions,
  MigrationResult,
} from './types.ts'

/**
 * sql.js 接受的绑定参数。
 *
 * 刻意**不用** `readonly unknown[]`：`@types/sql.js` 的 `BindParams` 是可变的
 * `SqlValue[] | ParamsObject | null`。「只读数组」与它双向都不可赋值，而方法参数
 * 的双变判定也救不了联合类型里的 `ParamsObject` / `null` —— 结果是把真正的
 * `Database` 实例传进来就报 TS2345。
 *
 * 只在边界上放宽到这里，内部仍按 `readonly unknown[]` 传参，真正落地前由
 * `bindParamsOf()` 还原成可变数组。
 */
export type SqlJsBindParams = unknown[] | Record<string, unknown> | null

/** sql.js 的最小数据库能力；业务侧不需要向迁移层暴露其完整类型。 */
export interface SqlJsDatabaseLike {
  exec(sql: string): unknown
  /** 语句级执行；带参数时必须走它，`exec()` 的 `prepare` 只跑第一条语句。 */
  run?(sql: string, params?: SqlJsBindParams): unknown
  export?(): Uint8Array
}

interface SqliteRawQueryResult {
  columns?: readonly string[]
  values?: readonly (readonly unknown[])[]
}

/**
 * 适配后的连接。
 *
 * `query` **不是**可选的：要么原样透传数据库自带的实现，要么由适配器补一份。
 * 写成可选会让每个调用点都多一次 `query?.()` 判空，并在开启
 * `exactOptionalPropertyTypes` 时把「确定有」的实现也判成 `possibly undefined`。
 */
export interface SqliteQueryConnection {
  exec(sql: string): unknown
  run?(sql: string, params?: SqlJsBindParams): unknown
  export?(): Uint8Array
  query<T>(sql: string, params?: readonly unknown[]): Promise<readonly T[]>
}

/** 将 sql.js 的结果集解释成对象行，避免迁移逻辑耦合 prepare API。 */
export function adaptSqlJsDatabase(database: SqlJsDatabaseLike): SqliteQueryConnection {
  if (hasQuery(database)) {
    return database
  }
  // 先绑一次局部变量：它在两个分支里都要用，重复读 `database.run` 会丢掉
  // `database.run !== undefined` 的收窄结果。条件展开而不是直接写
  // `run: database.run?.bind(...)`，是为了在 `exactOptionalPropertyTypes` 下
  // 不产生「显式给了 undefined」。
  const run = database.run?.bind(database)
  return {
    exec: (sql) => database.exec(sql),
    ...(run === undefined ? {} : { run }),
    ...(database.export === undefined ? {} : { export: database.export.bind(database) }),
    async query<T>(sql: string, params: readonly unknown[] = []): Promise<readonly T[]> {
      if (params.length > 0) {
        const statement = sql.trim()
        // 只有写语句需要 `run`。读语句走 `exec()` 的字面量转义路径，
        // 在这里提前要求 `run` 会把「只实现了 exec 的只读连接」判成不可用 ——
        // 之前的报错文案是「无法执行参数化查询」，而实际跑的是 SELECT。
        if (!/^select\b/i.test(statement)) {
          if (run === undefined) throw new Error('sql.js 数据库未提供 run，无法执行参数化查询')
          run(statement, [...params])
          return []
        }
        const quoted = params.map((value) => quoteSqliteLiteral(value)).join(', ')
        return rowsFromExec(database.exec(replaceQuestionMarks(statement, [quoted]))) as T[]
      }
      return rowsFromExec(database.exec(sql)) as T[]
    },
  }
}

/** 只认形状：带 `query` 的数据库按它自己的实现走，不套一层转发。 */
function hasQuery(
  database: SqlJsDatabaseLike,
): database is SqlJsDatabaseLike & Pick<SqliteQueryConnection, 'query'> {
  const candidate = database as Partial<Pick<SqliteQueryConnection, 'query'>>
  return typeof candidate.query === 'function'
}

/** 把内部沿用的只读参数还原成 sql.js 要求的可变数组，避免把可写视图交出去。 */
function bindParamsOf(params: readonly unknown[]): unknown[] {
  return [...params]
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
      database.run?.(insertHistorySql(table), bindParamsOf(historyValues(
        nextRank,
        migration,
        Date.now() - startedAt,
        options.installedBy ?? 'system-database',
      )))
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

  // 目标版本由「历史 ∪ 本次执行」推导，与 `migratePostgres()` 同一口径。
  // 之前重新 `readHistory()` 再取最新一行：sql.js 在事务提交后导出的是内存快照，
  // 这一读经常拿不到刚写入的历史行，于是 `targetVersion` 变成 null ——
  // 部署脚本拿它做版本比对，会误判成「这次什么都没升」。
  const appliedVersions = plan.pending
    .filter((migration) => migration.kind === 'versioned' && migration.version !== null)
    .map((migration) => ({ version: migration.version }))
  return {
    initialVersion,
    targetVersion: maxVersion([
      ...history.filter((row) => row.success),
      ...appliedVersions,
    ]),
    migrationsExecuted: executed.length,
    executed,
  }
}

async function readHistory(
  database: SqliteQueryConnection,
  table: string,
): Promise<HistoryRow[]> {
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
