import { copyFile, mkdir, rm, stat } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { Client } from 'pg'
import { Database } from 'bun:sqlite'
import { FlywayError } from './errors.ts'
import {
  analyzeMigrations,
  DEFAULT_HISTORY_TABLE,
  historyTableIdentifier,
  normaliseHistoryRow,
  quoteIdentifier,
} from './flyway.ts'
import { migratePostgres } from './postgres.ts'
import { adaptSqlJsDatabase, migrateSqlite, type SqlJsDatabaseLike } from './sqlite.ts'
import { persistSqliteFileAtomically } from './sqlite-file.ts'
import type {
  MigrationBundle,
  MigrationOptions,
  MigrationResult,
  MigrationRuntime,
} from './types.ts'

/** 数据库连接参数；显式拆字段和连接串同时保留，由调用方选择。 */
export type DatabaseDialect = 'postgres' | 'sqlite'

export interface DatabaseConnectionOptions {
  /** 迁移方言与服务端驱动方言的稳定映射依据。 */
  readonly database: DatabaseDialect
  /** 完整 PostgreSQL 连接串；提供时优先于拆开的连接字段。 */
  readonly url?: string
  /** PostgreSQL 主机；SQLite 不使用该字段。 */
  readonly host?: string
  /** PostgreSQL 端口；SQLite 不使用该字段。 */
  readonly port?: number
  /** PostgreSQL 数据库名；SQLite 不使用该字段。 */
  readonly databaseName?: string
  /** PostgreSQL 用户名；SQLite 不使用该字段。 */
  readonly username?: string
  /** PostgreSQL 密码；SQLite 不使用该字段。 */
  readonly password?: string
  /** SQLite 文件位置；省略时创建纯内存数据库。 */
  readonly location?: string
  /** 是否输出平台驱动日志。 */
  readonly logging?: boolean
  /** 建立连接的超时时间，单位为毫秒。 */
  readonly connectTimeoutMillis?: number
  /**
   * 自定义驱动不再从这里拿：驱动表只有 `@zjarlin/tgm-ext` 的 `Db` 一份。
   *
   * 迁移引擎自己开连接（PostgreSQL 用 `pg.Client`、SQLite 用 bun:sqlite 文件），
   * 业务连接由宿主从 `Db` 取；两者都不是「按方言挑驱动」，所以本包不再需要
   * `driver` / `sqlJs` 两个参数。
   */
}

/** 迁移运行时参数；迁移策略与连接参数保持同一份中性配置。 */
export interface MigrationRuntimeOptions extends DatabaseConnectionOptions {
  /** 是否执行迁移；关闭后 migrate 返回空摘要。 */
  readonly enabled?: boolean
  /** Flyway 历史表、schema 与乱序策略。 */
  readonly migration?: MigrationOptions
  /** 写入历史表的执行者名称；省略时使用包默认值。 */
  readonly installedBy?: string
}

// 包级默认执行者保持中性，不读取宿主环境，也不包含项目名称。
const DEFAULT_INSTALLED_BY = 'flyway-ts'

/**
 * 创建迁移运行时。
 *
 * 迁移始终使用独立连接，调用方应在 HTTP 监听前执行 migrate，再通过
 * 打开业务连接，避免业务池连接到半升级数据库。
 */
export function createMigrationRuntime(
  options: MigrationRuntimeOptions,
  bundle: MigrationBundle,
): MigrationRuntime {
  assertBundleDatabase(options.database, bundle)
  const migrationOptions: MigrationOptions = {
    ...options.migration,
    installedBy: options.migration?.installedBy ?? options.installedBy ?? DEFAULT_INSTALLED_BY,
  }

  return {
    database: options.database,
    async migrate() {
      if (options.enabled === false) {
        return emptyMigrationResult()
      }
      if (options.database === 'postgres') {
        return migratePostgresConnection(options, bundle, migrationOptions)
      }
      return migrateSqliteFile(options, bundle, migrationOptions)
    },
    async status() {
      if (options.database === 'postgres') {
        return statusPostgresConnection(options, bundle, migrationOptions)
      }
      return statusSqliteFile(options, bundle, migrationOptions)
    },
  }
}

/** PostgreSQL 迁移连接建立、执行与关闭。 */
async function migratePostgresConnection(
  options: MigrationRuntimeOptions,
  bundle: MigrationBundle,
  migrationOptions: MigrationOptions,
) {
  const client = new Client(postgresClientOptions(options))
  await client.connect()
  try {
    return await migratePostgres(client, bundle, migrationOptions)
  } finally {
    await client.end()
  }
}

/**
 * SQLite 迁移在副本上执行，成功后才原子替换目标文件。
 *
 * 不直接改目标文件：中途失败必须留下升级前的那一份。bun:sqlite 默认
 * `foreign_keys = ON`，而既有 SQLite 迁移链是按 sql.js 的默认 OFF 写的，
 * 这里显式关掉，避免同一条链在换引擎后中途被外键拦住。
 */
async function migrateSqliteFile(
  options: MigrationRuntimeOptions,
  bundle: MigrationBundle,
  migrationOptions: MigrationOptions,
) {
  const location = requireSqliteLocation(options)
  const scratch = await openMigrationCopy(location)
  try {
    const result = await migrateSqlite(scratch.adapter, bundle, migrationOptions)
    await persistSqliteFileAtomically(scratch.adapter, location)
    return result
  } finally {
    scratch.database.close()
    // Windows 上 close() 后文件句柄可能还会短暂占用；直接 rm 会得到
    // `EBUSY: resource busy or locked`。给系统一点时间释放，再删临时副本。
    await removeWithRetry(scratch.path)
  }
}

/** 删除临时 SQLite 副本；Windows 的 EBUSY/EPERM 用短重试收敛。 */
async function removeWithRetry(path: string): Promise<void> {
  let last: unknown
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      await rm(path, { force: true })
      return
    } catch (error) {
      last = error
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EBUSY' && code !== 'EPERM') throw error
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
  throw last
}

/** 查询 PostgreSQL 历史表；表尚不存在时返回空历史。 */
async function statusPostgresConnection(
  options: MigrationRuntimeOptions,
  bundle: MigrationBundle,
  migrationOptions: MigrationOptions,
) {
  const client = new Client(postgresClientOptions(options))
  await client.connect()
  try {
    const table = migrationOptions.table ?? DEFAULT_HISTORY_TABLE
    const identifier = historyTableIdentifier('postgres', table, migrationOptions.schema)
    const exists = await client.query<{ present: string | null }>(
      'SELECT to_regclass($1)::text AS present',
      [identifier],
    )
    const rows = exists.rows[0]?.present == null
      ? []
      : (await client.query(`SELECT * FROM ${identifier} ORDER BY installed_rank`)).rows
    return analyzeMigrations(bundle, rows.map(normaliseHistoryRow), migrationOptions)
  } finally {
    await client.end()
  }
}

/** 查询 SQLite 历史表；文件或表尚不存在时返回空历史。 */
async function statusSqliteFile(
  options: MigrationRuntimeOptions,
  bundle: MigrationBundle,
  migrationOptions: MigrationOptions,
) {
  const location = requireSqliteLocation(options)
  try {
    await stat(location)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return analyzeMigrations(bundle, [], migrationOptions)
    }
    throw error
  }
  const database = new Database(location, { readonly: true })
  try {
    const adapter = adaptSqlJsDatabase(migrationDatabase(database))
    const table = migrationOptions.table ?? DEFAULT_HISTORY_TABLE
    // `query` 在 `SqliteQueryConnection` 上是必需方法，不需要 `?.`。
    const exists = await adapter.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
      [table],
    )
    const rows = exists.length === 0
      ? []
      : await adapter.query<Record<string, unknown>>(
        `SELECT * FROM ${quoteIdentifier(table)} ORDER BY installed_rank`,
      )
    return analyzeMigrations(bundle, rows.map(normaliseHistoryRow), migrationOptions)
  } finally {
    database.close()
  }
}

/** 构造 pg Client 参数，连接串优先于拆字段。 */
function postgresClientOptions(options: MigrationRuntimeOptions) {
  const connectionTimeoutMillis = options.connectTimeoutMillis ?? 10_000
  if (options.url !== undefined) {
    return {
      connectionString: options.url,
      connectionTimeoutMillis,
    }
  }
  return {
    host: options.host ?? 'localhost',
    port: options.port ?? 5432,
    database: options.databaseName ?? '',
    user: options.username ?? '',
    password: options.password ?? '',
    connectionTimeoutMillis,
  }
}

/** SQLite 迁移必须指定文件位置，否则迁移结果无法跨进程保留。 */
function requireSqliteLocation(options: Pick<DatabaseConnectionOptions, 'location'>): string {
  if (options.location === undefined || options.location.length === 0) {
    throw new FlywayError('validation', 'SQLite 迁移必须提供文件位置', {
      expected: '非空 location',
      actual: options.location,
    })
  }
  return resolve(options.location)
}

/**
 * 把目标文件复制到临时库再迁移。目标不存在时临时库是空文件。
 *
 * 外键在副本上关掉：迁移脚本按 sql.js 的默认 OFF 编写，bun:sqlite 默认 ON。
 */
async function openMigrationCopy(location: string): Promise<{
  readonly database: Database
  readonly path: string
  readonly adapter: SqlJsDatabaseLike
}> {
  await mkdir(dirname(location), { recursive: true })
  const path = `${location}.${process.pid}.${Date.now()}.migrate`
  try {
    await copyFile(location, path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const database = new Database(path)
  database.exec('PRAGMA foreign_keys = OFF')
  return { database, path, adapter: migrationDatabase(database) }
}

/**
 * 把 bun:sqlite 收成迁移器认识的 `exec` / `run` / `export`。
 *
 * `exec` 对单条查询回 sql.js 的 `{ columns, values }`，脚本则整段执行。
 * `export` 用 `serialize()`，成功后仍走原来的原子替换。
 */
function migrationDatabase(database: Database): SqlJsDatabaseLike {
  return {
    exec(sql: string): unknown {
      const trimmed = sql.trim()
      // bun:sqlite 的 exec('') 会抛 "Query contained no valid SQL statement"。
      // 迁移链里确实存在「整条只有注释」的 SQLite 占位迁移（与 better-sqlite3
      // 的宽容行为不同），这里按 no-op 处理。
      if (!hasExecutableSql(trimmed)) return []
      if (isSingleRowQuery(trimmed)) {
        const statement = database.prepare(trimmed)
        const columns = [...statement.columnNames]
        return [{
          columns,
          values: columns.length === 0 ? [] : statement.values(),
        }]
      }
      database.exec(sql)
      return []
    },
    run(sql: string, params?: unknown[] | Record<string, unknown> | null): unknown {
      const statement = database.prepare(sql)
      if (Array.isArray(params)) {
        statement.run(...params.map(sqliteBind) as never[])
        return
      }
      if (params != null) {
        const named: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(params)) named[key] = sqliteBind(value)
        statement.run(named as never)
        return
      }
      statement.run()
    },
    export(): Uint8Array {
      return database.serialize()
    },
  }
}

function sqliteBind(value: unknown): string | number | bigint | Uint8Array | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value instanceof Date) return value.toISOString().replace('T', ' ').slice(0, 19)
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'bigint') return value
  if (value instanceof Uint8Array) return value
  throw new TypeError(`不支持的 SQLite 参数类型: ${typeof value}`)
}

/** 去掉注释与分号后是否还有可执行语句。 */
function hasExecutableSql(sql: string): boolean {
  const withoutComments = sql
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
  return withoutComments.replace(/[;\s]/g, '').length > 0
}

function isSingleRowQuery(sql: string): boolean {
  if (!/^(select|pragma|with|explain)\b/i.test(sql)) return false
  const body = sql.replace(/;+\s*$/, '')
  return !body.includes(';')
}

/** 核对运行时方言与 bundle，防止错误适配器消费迁移集合。 */
function assertBundleDatabase(database: string, bundle: MigrationBundle): void {
  if (database !== bundle.database) {
    throw new FlywayError('validation', '迁移运行时与 bundle 方言不一致', {
      expected: database,
      actual: bundle.database,
    })
  }
}

/** 迁移关闭或空 bundle 时返回稳定摘要。 */
function emptyMigrationResult(): MigrationResult {
  return {
    initialVersion: null,
    targetVersion: null,
    migrationsExecuted: 0,
    executed: [],
  }
}
