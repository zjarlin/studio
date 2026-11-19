import type { Client, Pool, PoolClient, QueryResultRow } from 'pg'
import { FlywayError } from './errors.ts'
import {
  analyzeMigrations,
  createHistoryTableSql,
  executeMigrationSql,
  historyTableIdentifier,
  maxVersion,
  nextInstalledRank,
  normalizeVersion,
  normaliseHistoryRow,
  quoteIdentifier,
} from './flyway.ts'
import type {
  HistoryRow,
  MigrationBundle,
  MigrationDefinition,
  MigrationOptions,
  MigrationResult,
} from './types.ts'

/** pg 查询结果的最小结构；导出以固定适配器依赖面。 */
export interface PostgresMigrationQueryResult<T extends QueryResultRow = QueryResultRow> {
  readonly rows: T[]
}

/** pg Client、Pool 与测试连接共同满足的最小查询协议。 */
export interface PostgresMigrationConnection {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<PostgresMigrationQueryResult<T>>
}

/** 需要单会话事务时使用的最小 PostgreSQL 连接接口。 */
export interface PostgresTransactionalConnection {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<PostgresMigrationQueryResult<T>>
  release?(error?: Error): void
}

/** pg Pool 的最小连接租用能力；连接计数用于与同样带 connect 的 Client 区分。 */
export interface PostgresMigrationPool extends PostgresMigrationConnection {
  readonly totalCount: number
  connect(): Promise<PostgresTransactionalConnection>
}

/** 当前调用是否由连接池持有；用于只在池租约上显式释放。 */
interface ConnectionLease {
  readonly connection: PostgresTransactionalConnection
  readonly release: (() => void) | null
}

/** 历史表读取结果在进入分析器前统一转成普通对象。 */
function normalizeRows<T>(rows: readonly T[]): Record<string, unknown>[] {
  return rows.map((row) => {
    if (row === null || typeof row !== 'object') {
      throw new FlywayError('validation', 'PostgreSQL 历史查询返回了非对象行', {
        expected: 'object row',
        actual: row,
      })
    }
    return row as Record<string, unknown>
  })
}

/** 兼容 Client 与 Pool，同时拒绝没有 query 能力的伪连接。 */
function hasQuery(value: unknown): value is PostgresMigrationConnection {
  return typeof value === 'object'
    && value !== null
    && 'query' in value
    && typeof value.query === 'function'
}

/** 识别带连接计数的 pg Pool；Client 虽也有 connect，但没有连接计数。 */
function isPool(value: unknown): value is PostgresMigrationPool {
  return hasQuery(value)
    && 'connect' in value
    && typeof value.connect === 'function'
    && 'totalCount' in value
    && typeof value.totalCount === 'number'
}

/** 连接池每次迁移只租用一条连接，避免事务落在不同会话。 */
async function acquireConnection(
  clientOrPool: PostgresMigrationConnection | PostgresMigrationPool,
): Promise<ConnectionLease> {
  if (!hasQuery(clientOrPool)) {
    throw new FlywayError('validation', 'PostgreSQL 迁移连接缺少 query 能力', {
      expected: 'Pick<Client, "query"> 或 Pick<Pool, "query" | "connect">',
      actual: clientOrPool,
    })
  }
  if (!isPool(clientOrPool)) {
    return {
      connection: clientOrPool as PostgresTransactionalConnection,
      release: null,
    }
  }

  const connection = await clientOrPool.connect()
  return {
    connection,
    release: () => {
      connection.release?.()
    },
  }
}

/** 设置事务级 search_path，脚本中的未限定表名会落到配置 schema。 */
async function configureSchema(
  connection: PostgresTransactionalConnection,
  schema: string | undefined,
): Promise<void> {
  if (schema === undefined) {
    return
  }
  const quotedSchema = quoteIdentifier(schema, 'schema')
  await connection.query(`SET LOCAL search_path TO ${quotedSchema}, pg_catalog`)
}

/** 读取全部历史行，rank 条件保持与 Flyway 查询形态一致。 */
async function readHistory(
  connection: PostgresTransactionalConnection,
  table: string,
  schema: string | undefined,
): Promise<HistoryRow[]> {
  const qualifiedTable = historyTableIdentifier('postgres', table, schema)
  const result = await connection.query<Record<string, unknown>>(
    `SELECT * FROM ${qualifiedTable} WHERE installed_rank > $1 ORDER BY installed_rank`,
    [0],
  )
  return normalizeRows(result.rows).map(normaliseHistoryRow)
}

/** 写入成功历史行；installed_on 由 PostgreSQL 默认值生成。 */
async function insertHistory(
  connection: PostgresTransactionalConnection,
  table: string,
  schema: string | undefined,
  row: HistoryRow,
): Promise<void> {
  const qualifiedTable = historyTableIdentifier('postgres', table, schema)
  await connection.query(
    `INSERT INTO ${qualifiedTable} (installed_rank, version, description, type, script, checksum, installed_by, execution_time, success) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      row.installedRank,
      row.version,
      row.description,
      row.type,
      row.script,
      row.checksum,
      row.installedBy,
      row.executionTime,
      row.success,
    ],
  )
}

/** 将迁移定义转换成一次成功后需要写入的 Flyway 历史行。 */
function historyRowFor(
  rank: number,
  migration: MigrationDefinition,
  executionTime: number,
  installedBy: string,
): HistoryRow {
  return {
    installedRank: rank,
    version: migration.version,
    description: migration.description,
    type: 'SQL',
    script: migration.script,
    checksum: migration.checksum,
    installedBy,
    installedOn: new Date(),
    executionTime,
    success: true,
  }
}

/** 版本迁移写历史前统一成点号格式，repeatable 保持 null。 */
function canonicalMigration(migration: MigrationDefinition): MigrationDefinition {
  if (migration.kind === 'repeatable') {
    return migration
  }
  if (migration.version === null) {
    throw new FlywayError('validation', '版本迁移缺少版本', {
      description: migration.description,
      expected: '非空版本',
      actual: migration.version,
    })
  }
  return {
    ...migration,
    version: normalizeVersion(migration.version),
  }
}

/** 摘要中的迁移标识与 Flyway 输出一致：版本迁移写版本，repeatable 写描述。 */
function migrationDisplay(migration: MigrationDefinition): string {
  return migration.version ?? migration.description
}

/** 初始版本取成功历史中 rank 最大的版本迁移，不混入失败或 repeatable 行。 */
function latestRankedVersion(history: readonly HistoryRow[]): string | null {
  let latest: HistoryRow | undefined
  for (const row of history) {
    if (!row.success || row.version === null) {
      continue
    }
    if (latest === undefined || row.installedRank > latest.installedRank) {
      latest = row
    }
  }
  return latest?.version ?? null
}

/** 事务内执行整段 SQL 并插入成功历史；失败时始终尝试回滚。 */
async function executeVersionedMigration(
  connection: PostgresTransactionalConnection,
  migration: MigrationDefinition,
  table: string,
  schema: string | undefined,
  installedRank: number,
  installedBy: string,
): Promise<void> {
  const startedAt = Date.now()
  await connection.query('BEGIN')
  try {
    await configureSchema(connection, schema)
    await executeMigrationSql(
      migration,
      async (sql) => connection.query(sql),
    )
    const executionTime = Date.now() - startedAt
    const historyRow = historyRowFor(installedRank, migration, executionTime, installedBy)
    await insertHistory(connection, table, schema, historyRow)
    await connection.query('COMMIT')
  } catch (error) {
    try {
      await connection.query('ROLLBACK')
    } catch {
      // 回滚失败不能覆盖原始迁移异常。
    }
    throw error
  }
}

/** schema 创建单独提交，避免后续 DDL 的解析上下文绑定到未提交的 catalog 状态。 */
async function ensureSchema(
  connection: PostgresTransactionalConnection,
  schema: string | undefined,
): Promise<void> {
  if (schema === undefined) {
    return
  }
  const quotedSchema = quoteIdentifier(schema, 'schema')
  await connection.query(`CREATE SCHEMA IF NOT EXISTS ${quotedSchema}`)
}

/** 历史表建表 DDL 使用独立事务，失败时不留半成品结构。 */
async function ensureHistoryTable(
  connection: PostgresTransactionalConnection,
  table: string,
  schema: string | undefined,
): Promise<void> {
  await ensureSchema(connection, schema)
  await connection.query('BEGIN')
  try {
    await connection.query(createHistoryTableSql('postgres', table, schema))
    await connection.query('COMMIT')
  } catch (error) {
    try {
      await connection.query('ROLLBACK')
    } catch {
      // 回滚失败不能覆盖原始建表异常。
    }
    throw error
  }
}

/** 租用连接后执行全部迁移，并在 finally 中归还连接池。 */
async function migrateWithConnection(
  lease: ConnectionLease,
  bundle: MigrationBundle,
  options: MigrationOptions,
): Promise<MigrationResult> {
  const { connection } = lease
  const table = options.table ?? 'flyway_schema_history'
  await ensureHistoryTable(connection, table, options.schema)
  const history = await readHistory(connection, table, options.schema)
  const plan = analyzeMigrations(bundle, history, options)
  const initialVersion = latestRankedVersion(history)
  const executed: string[] = []
  let nextRank = nextInstalledRank(history)

  const pending = plan.pending.map(canonicalMigration)
  for (const migration of pending) {
    await executeVersionedMigration(
      connection,
      migration,
      table,
      options.schema,
      nextRank,
      options.installedBy ?? 'system-database',
    )
    executed.push(migrationDisplay(migration))
    nextRank += 1
  }

  const appliedVersions = executed
    .filter((display, index) => pending[index]?.kind === 'versioned')
    .map((display) => ({ version: display }))
  const targetVersion = appliedVersions.length === 0
    ? maxVersion(history.filter((row) => row.success))
    : maxVersion([
      ...history.filter((row) => row.success),
      ...appliedVersions,
    ])

  return {
    initialVersion,
    targetVersion,
    migrationsExecuted: executed.length,
    executed,
  }
}

/**
 * 执行 PostgreSQL Flyway 兼容迁移。
 * Client 直接使用；Pool 自动租用单连接，禁止迁移 SQL 与事务在池级会话间漂移。
 */
export async function migratePostgres(
  clientOrPool:
    | PostgresMigrationConnection
    | PostgresMigrationPool
    | Pick<Client, 'query'>
    | Pick<Pool, 'query' | 'connect' | 'totalCount'>
    | Pick<PoolClient, 'query' | 'release'>,
  bundle: MigrationBundle,
  options: MigrationOptions = {},
): Promise<MigrationResult> {
  if (bundle.database !== 'postgres') {
    throw new FlywayError('validation', 'PostgreSQL 迁移器只能执行 postgres bundle', {
      expected: 'postgres',
      actual: bundle.database,
    })
  }

  const lease = await acquireConnection(clientOrPool)
  try {
    return await migrateWithConnection(lease, bundle, options)
  } finally {
    lease.release?.()
  }
}
