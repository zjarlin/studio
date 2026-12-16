/**
 * `/assembly/capabilities` 的**运行期目录**契约。
 *
 * 这个端点以前直接返回 `visibleDrivers()`（静态内置目录），而组件库
 * `/iot/component/protocols` 与装配保存期都用请求侧动态目录。结果是：用户启用了
 * 一个源码驱动，组件页能选、保存能过，装配页的协议下拉却看不到它。
 *
 * 本文件用真 SQLite（`bun:sqlite`）逐条证明「草稿不可见 → 启用可见 → 停用消失」，
 * 直接走 `AssemblyRoutes` 的真实 `handle()`，而不是只调目录纯函数。
 *
 * ## 为什么直接插 `iot_driver_source`
 *
 * 本文件守的是**装配端点是否读了目录**，不是驱动的保存/启用校验（那由
 * `iot-driver` 包的 `driver-directory-runtime.test.ts` 覆盖）。直接插一行已启用、
 * 声明合法的记录，能把「端点又把 `visibleDrivers()` 写回来」和「目录读取失败」
 * 区分开；经 `RuntimeDriverService` 走一遍只会多依赖一份别的包的夹具。
 */
import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, test } from 'bun:test'
import { principal } from '@zjarlin/platform-http-contract/shared'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { DbConnection, DbQueryResult } from '@zjarlin/tgm-ext/contract'
import { DriverHostPortImpl } from '@zjarlin/iot-driver-ui/backend'
import { AssemblyRoutes } from '../controller/assembly-controller.ts'
import { callRoute } from './support/route-call.ts'
import { rawSqlOf } from './support/sqlite-raw-db.ts'

const PROTOCOL = 'contract-assembly-line'
const DRIVER_KEY = `plc4x:${PROTOCOL}`

/**
 * 表结构逐字照 `V20270123_100000__iot_driver_source.sql`，只去掉与目录无关的列。
 *
 * 目录只读 `enabled <> 0` 的行，再解析 `descriptor` 快照；上面这条判据必须在真表
 * 形状上验证，手写一张「差不多」的表会让 `enabled` 的类型语义漂走。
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
`

/** 与 `describeDriver()` 落库形状一致的最小声明；目录至少要读出协议与传输方式。 */
const DESCRIPTOR = JSON.stringify({
  protocol: PROTOCOL,
  transportKind: 'tcp',
  defaultPort: 9100,
  defaultDataFormat: 'ABCD',
  capabilities: {
    read: true,
    write: false,
    bitRead: false,
    bitWrite: false,
    maxBytesPerRequest: 240,
  },
  connectionParameters: [],
  supportsAuth: false,
  connectionHandshake: false,
  connectionParameterExclusions: [],
})

const disposals: (() => void)[] = []

afterEach(() => {
  while (disposals.length > 0) disposals.pop()?.()
})

/** 驱动目录端点只要求登录；这里不需要租户。 */
const reader = (): HttpContext => {
  const value = principal({ userId: 2, permissions: [] })
  return { principal: value, visitTenantId: value.tenantId ?? null, accessToken: null }
}

interface Harness {
  readonly routes: AssemblyRoutes
  readonly database: Database
}

/** 内存库 + 只实现 `query()` 的最小连接；读语句回 rows，写语句回真实 changes。 */
async function harness(): Promise<Harness> {
  const database = new Database(':memory:')
  database.exec(SCHEMA)
  disposals.push(() => database.close())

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
  const routes = new AssemblyRoutes(
    null as never, null as never, null as never, null as never,
    null as never, null as never, null as never,
    // 装配能力目录走驱动域的宿主端口（只读 `iot_driver_source` 的声明快照）。
    // 旧夹具把裸 connection 当端口传进来，`visibleDrivers()` 根本不存在。
    new DriverHostPortImpl({
      connection: () => connection as DbConnection,
      client: () => ({ rawSql: rawSqlOf(database) }),
    } as never),
    null as never,
  )
  return { routes, database }
}

/** 只增删启用状态；这一列才是目录结果的输入。 */
function setEnabled(database: Database, enabled: boolean): void {
  database.prepare(
    'INSERT INTO iot_driver_source (id, protocol, name, source, descriptor, enabled, version, hash)'
    + ' VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
    + ' ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled',
  ).run('driver-1', PROTOCOL, '装配目录草稿', 'export default function createDriver() {}', DESCRIPTOR, enabled ? 1 : 0, 'hash-1')
}

async function capabilitiesOf(routes: AssemblyRoutes): Promise<readonly unknown[]> {
  const path = '/iot/device/assembly/capabilities'
  const response = await callRoute(routes.deviceHttpPlugin, {
    path,
    context: reader(),
  })
  return (response as { drivers: readonly unknown[] }).drivers
}

/** 只取契约协议对应的目录项，避免断言受内置目录数量变化影响。 */
async function contractLineRows(routes: AssemblyRoutes): Promise<readonly unknown[]> {
  const drivers = await capabilitiesOf(routes) as readonly {
    readonly driverId?: string
    readonly code?: string
  }[]
  return drivers.filter((driver) =>
    driver.driverId === DRIVER_KEY || driver.code === PROTOCOL)
}

describe('装配能力目录与运行期驱动同源', () => {
  test('停用草稿不进入装配协议目录', async () => {
    const { routes, database } = await harness()
    setEnabled(database, false)

    expect(await contractLineRows(routes)).toEqual([])
  })

  test('启用后装配协议目录包含运行期驱动与协议键', async () => {
    const { routes, database } = await harness()
    setEnabled(database, true)

    const rows = await contractLineRows(routes)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      driverId: DRIVER_KEY,
      code: PROTOCOL,
      name: PROTOCOL,
    })
  })

  test('停用后装配协议目录再次移除该运行期驱动', async () => {
    const { routes, database } = await harness()
    setEnabled(database, true)
    expect(await contractLineRows(routes)).toHaveLength(1)

    setEnabled(database, false)
    expect(await contractLineRows(routes)).toEqual([])
  })
})
