import { Context } from '@deepseek-ai/cordis'
import { Db } from '@zjarlin/tgm-ext/backend'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { createMemoryDatabase, type MemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { DRIVER_SOURCE_MODEL, type DriverSourceDbPort } from '../../backend/runtime/repository.ts'

/**
 * 运行期驱动用例的**真实 SQLite** 夹具。
 *
 * 生产驱动与直接查表断言共用同一个 better-sqlite3 内存句柄。
 * SqlClient.rawSql 同时返回实际列名与受影响行数，供版本竞争判定。
 *
 * 路由元数据与权限用例也使用这一份夹具：权限判断必须发生在读库之前，真库能
 * 把「处理器偷偷读库」与「只做了权限判断」区分开。
 *
 * ## 为什么表结构逐字照迁移
 *
 * `backend-ts/migrations/host/sqlite/V20270123_100000__iot_driver_source.sql` 是
 * 真表的唯一真源。手写一份「差不多」的 DDL 会与迁移漂移，而漂移后用例仍然自洽
 * —— 那种绿色比红色更糟。这里只保留列、默认值与两条索引，去掉只在迁移执行期
 * 使用的守卫表断言。
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS iot_driver_source (
    id TEXT PRIMARY KEY,
    protocol TEXT NOT NULL,
    name TEXT NOT NULL,
    source TEXT NOT NULL,
    descriptor TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    hash TEXT NOT NULL,
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_iot_driver_source_protocol ON iot_driver_source (protocol);
CREATE INDEX IF NOT EXISTS idx_iot_driver_source_enabled ON iot_driver_source (enabled);
`

/** 一段能被 `loadDriverSource()` 真正执行的源码；协议名刻意避开全部内置协议。 */
export function runtimeSource(protocol = 'contract-line', port = 9100): string {
  return `/**
 * 契约用例使用的最小运行期驱动。
 *
 * 必须能被服务端的 loadDriverSource() 执行；parseAddress 走 plc.address()，
 * createSession 走 plc.session()，与模板同形。
 */
export default function createDriver(plc) {
  return {
    protocol: '${protocol}',
    transportKind: 'tcp',
    defaultPort: ${port},
    defaultDataFormat: 'ABCD',
    capabilities: {
      read: true,
      write: false,
      bitRead: false,
      bitWrite: false,
      maxBytesPerRequest: 240,
    },
    connectionHandshake: false,
    supportsAuth: false,
    parseAddress(raw, defaults) {
      const offset = Number.parseInt(raw, 10)
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw new Error('地址必须是零基非负整数：' + raw)
      }
      return plc.address({ raw, offset, zeroBased: true }, defaults)
    },
    createSession(context) {
      return plc.session({
        async connect() {
          await context.transport.open()
        },
        async read(request) {
          return new Uint8Array(request.bytes)
        },
        async write() {
          throw new Error('契约驱动未实现写入')
        },
        close() {
          context.transport.close()
        },
      })
    },
  }
}
`
}

/** 在独立的 Cordis 根中创建生产 Db，释放时一并关闭夹具借入的 SQLite 句柄。 */
export async function openSqlitePort(): Promise<{
  readonly port: DriverSourceDbPort
  readonly database: MemoryDatabase['native']
  readonly dispose: () => Promise<void>
}> {
  const database = createMemoryDatabase()
  const root = new Context()
  const dispose = async () => {
    try {
      await root.fiber.dispose()
    } finally {
      database.close()
    }
  }
  try {
    database.exec(SCHEMA)
    await root.plugin(Db, { driver: 'better-sqlite3', options: { sqlJsDatabase: database.native } })
    const db = root.grmDb
    if (!db) throw new Error('运行期驱动夹具未能装载 Db')
    // `ready()` 之前 `registerModels()` 排的微任务不会重建快照，而写侧的 DML
    // 要 `db.client()` 带着模型元数据（走 `openContext()`）。注册 + `ready()`
    // 之后 `ensureDriverSourceModel()` 的二次注册就是幂等的。
    db.registerModels('runtime-driver-fixture', [DRIVER_SOURCE_MODEL])
    await db.ready()
    return { port: db, database: database.native, dispose }
  } catch (error) {
    await dispose()
    throw error
  }
}

/**
 * 真 PostgreSQL 上的同一份夹具（`127.0.0.1:55432`，`tst/tst`，库 `wt_grm_driver_source_test`）。
 *
 * 门控与 `tgm-ext` 的双方言用例同一条：连不上就红（不静默跳过）——
 * 「sql.js 绿、PG 红」正是 DML 两种方言最容易分叉的地方（写表达式、库侧
 * `CURRENT_TIMESTAMP` 的形状）。
 *
 * PG 侧 DDL 与 sqlite 那份**列集合相同**，类型按 PG 写：`id` 是 `TEXT`（UUID，
 * 不是雪花号）、`enabled` / `version` 是 `INTEGER`、时间列是 `TIMESTAMP`。
 */
const PG_SCHEMA = `
CREATE TABLE IF NOT EXISTS iot_driver_source (
    id TEXT PRIMARY KEY,
    protocol TEXT NOT NULL,
    name TEXT NOT NULL,
    source TEXT NOT NULL,
    descriptor TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    hash TEXT NOT NULL,
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_iot_driver_source_protocol ON iot_driver_source (protocol);
CREATE INDEX IF NOT EXISTS idx_iot_driver_source_enabled ON iot_driver_source (enabled);
`

export const PG_DRIVER_SOURCE_DATABASE = 'wt_grm_driver_source_test'

export async function openPostgresPort(): Promise<{
  readonly port: DriverSourceDbPort
  readonly dispose: () => Promise<void>
}> {
  const root = new Context()
  const fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: {
      host: '127.0.0.1',
      port: 55432,
      database: PG_DRIVER_SOURCE_DATABASE,
      user: 'tst',
      password: 'tst',
      max: 2,
      connectionTimeoutMillis: 5_000,
      statementTimeoutMillis: 10_000,
    },
  })
  const db = root.grmDb
  if (!db) {
    await fiber.dispose()
    throw new Error('运行期驱动夹具未能装载 Db')
  }
  db.useDriver(postgresDriver)
  const dispose = async () => {
    await fiber.dispose()
  }
  try {
    db.registerModels('runtime-driver-fixture', [DRIVER_SOURCE_MODEL])
    await db.ready()
    // 每次打开都重建表：每条用例自己清表，不依赖前一条的残留。
    await db.client().rawSql('DROP TABLE IF EXISTS iot_driver_source')
    for (const statement of PG_SCHEMA.split(';')) {
      const trimmed = statement.trim()
      if (trimmed.length > 0) await db.client().rawSql(trimmed)
    }
    return { port: db, dispose }
  } catch (error) {
    await dispose()
    throw error
  }
}
