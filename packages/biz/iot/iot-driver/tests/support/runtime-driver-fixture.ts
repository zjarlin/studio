import { Database } from 'bun:sqlite'
import type { DbConnection, DbQueryResult } from '@zjarlin/tgm-ext/contract'
import type { DriverSourceDbPort } from '../../backend/runtime/repository.ts'

/**
 * 运行期驱动用例的**真实 SQLite** 夹具。
 *
 * 用 `bun:sqlite` 而不是 sql.js：它的 `changes` 是真实受影响行数，乐观并发
 * （按 `version` 条件更新）才能被证明；sql.js 的 `getRowsModified()` 属于同一
 * 能力，但这里刻意不经过 `tgm-ext` 的串行闸门，直接最小端口更透明。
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

/**
 * 内存 SQLite 库 + service 只需要的最小端口。
 *
 * `query()` 的实现必须与 `tgm-ext` 驱动同口径：SELECT 回 `rows`，写语句回真实
 * `changes`。少了后一半，所有「按 version 条件更新」都会变成 0 行，测试会把正确
 * 的实现误判成版本冲突。
 */
export async function openBunSqlitePort(): Promise<{
  readonly port: DriverSourceDbPort
  readonly database: Database
  readonly dispose: () => void
}> {
  const database = new Database(':memory:')
  database.exec(SCHEMA)
  const connection: Pick<DbConnection, 'placeholder' | 'query'> = {
    placeholder: 'positional',
    async query<R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<DbQueryResult<R>> {
      const statement = database.prepare(text)
      try {
        if (text.trimStart().toLowerCase().startsWith('select')) {
          const rows = statement.all(...params as never[]) as R[]
          return { rows, rowCount: rows.length }
        }
        const result = statement.run(...params as never[])
        return { rows: [], rowCount: result.changes }
      } finally {
        statement.finalize()
      }
    },
  }
  return {
    port: { connection: () => connection as DbConnection },
    database,
    dispose: () => database.close(),
  }
}
