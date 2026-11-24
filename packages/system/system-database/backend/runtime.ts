import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Client } from 'pg'
import initSqlJs from 'sql.js'
import { postgresDriver, sqljsDriver } from '@zjarlin/platform-db/drivers'
import { nodeSqliteFileReader, nodeSqliteFileWriter } from '@zjarlin/platform-db/drivers/sqlite-file-writer'
import type {
  DbConnectOptions,
  DbConnection,
  DbDriver,
  SqlJsModule,
} from '@zjarlin/platform-db/backend'
import { FlywayError } from './errors.ts'
import {
  analyzeMigrations,
  DEFAULT_HISTORY_TABLE,
  historyTableIdentifier,
  normaliseHistoryRow,
  quoteIdentifier,
} from './flyway.ts'
import { migratePostgres } from './postgres.ts'
import { adaptSqlJsDatabase, migrateSqlite } from './sqlite.ts'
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
  /** 自定义平台驱动；省略时使用 platform-db 的内置驱动。 */
  readonly driver?: DbDriver
  /**
   * sql.js 方言的建库工厂（宿主自己的 `initSqlJs()` 结果）。
   *
   * 本包的 sqlite 路径**自己**建库（迁移是「读文件 → 跑迁移 → 原子写回」，
   * 中间没有别人持句柄），所以要一个能 `new Database(bytes)` 的模块。
   * `platform-db` 不 import `sql.js`（wasm 定位随宿主而异），这一步只能由调用方给。
   *
   * 只走 `sqlite` 文件迁移时不需要（`openSqlite()` 内部有 `initSqlJs()`）；
   * 需要从**已有句柄**建连接（浏览器形态、宿主把内存库交过来）时才用。
   */
  readonly sqlJs?: SqlJsModule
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
const DEFAULT_INSTALLED_BY = 'system-database'

/**
 * 创建迁移运行时。
 *
 * 迁移始终使用独立连接，调用方应在 HTTP 监听前执行 migrate，再通过
 * openDatabaseConnection 打开业务连接，避免业务池连接到半升级数据库。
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

/** 使用平台数据库驱动打开业务连接；SQLite 文件须先完成迁移初始化。 */
export async function openDatabaseConnection(
  options: DatabaseConnectionOptions,
): Promise<DbConnection> {
  const driver = options.driver ?? builtInDriver(options.database)
  return driver.connect(await platformConnectOptions(options))
}

/** 平台驱动的完整连接参数由中性配置补齐安全默认值。 */
async function platformConnectOptions(
  options: DatabaseConnectionOptions,
): Promise<DbConnectOptions> {
  const common = {
    ...(options.url === undefined ? {} : { url: options.url }),
    host: options.host ?? 'localhost',
    port: options.port ?? defaultPort(options.database),
    database: options.databaseName ?? '',
    user: options.username ?? '',
    password: options.password ?? '',
    logging: options.logging ?? false,
    connectTimeoutMillis: options.connectTimeoutMillis ?? 10_000,
  }
  if (options.database === 'sqlite') {
    // sql.js 方言要两样东西，都是**装配处**才能回答的：
    // - 建库工厂：`sql.js` 的 wasm 从哪来随宿主而异（Vite 的 ?url / CDN / 内联），
    //   `platform-db` 刻意不 import 它；
    // - 文件读写端口：驱动不 import `node:fs`（那会让浏览器产物拿到 undefined，
    //   缺陷只在写盘那一刻才炸）。
    //
    // 浏览器走 `backend-ts/src/browser-runtime.ts`：它自己建库、传 `sqlJsDatabase`
    // 句柄，不经过这里。
    const sqlJs = options.sqlJs ?? (await initSqlJs())
    const base = { ...common, sqlJs } as DbConnectOptions
    if (options.location === undefined) return base
    return {
      ...base,
      location: resolve(options.location),
      persistWriter: nodeSqliteFileWriter,
      fileReader: nodeSqliteFileReader,
    }
  }
  return common
}

/** 根据迁移方言选择 platform-db 的内置驱动。 */
function builtInDriver(database: DatabaseDialect): DbDriver {
  return database === 'postgres' ? postgresDriver : sqljsDriver
}

/** 方言默认端口只影响 PostgreSQL；SQLite 保留约定值供驱动契约使用。 */
function defaultPort(database: DatabaseDialect): number {
  return database === 'postgres' ? 5432 : 0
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

/** SQLite 迁移在内存中执行，成功后原子替换数据库文件。 */
async function migrateSqliteFile(
  options: MigrationRuntimeOptions,
  bundle: MigrationBundle,
  migrationOptions: MigrationOptions,
) {
  const location = requireSqliteLocation(options)
  const database = await openSqlite(location)
  try {
    const result = await migrateSqlite(database, bundle, migrationOptions)
    await persistSqliteFileAtomically(database, location)
    return result
  } finally {
    database.close()
  }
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

/** 查询 SQLite 历史表；表尚不存在时返回空历史。 */
async function statusSqliteFile(
  options: MigrationRuntimeOptions,
  bundle: MigrationBundle,
  migrationOptions: MigrationOptions,
) {
  const database = await openSqlite(requireSqliteLocation(options))
  try {
    const adapter = adaptSqlJsDatabase(database)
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

/** 读取已有 SQLite 文件；文件不存在时创建空数据库。 */
async function openSqlite(location: string) {
  let bytes: Uint8Array | undefined
  try {
    bytes = await readFile(location)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error
    }
  }
  const sql = await initSqlJs()
  return new sql.Database(bytes)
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
