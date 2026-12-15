/**
 * IoT 仪表盘统计服务在真 sql.js 上的口径用例。
 *
 * 冻结实现来自 Kotlin `iot-stats` 的 `IotStatsServiceImpl`。本文件只证明本地
 * SQLite 上能执行、租户与软删守卫真的生效、时间窗口的包含/排除边界正确，
 * 以及 19 位编号经过统计链路仍是原文。真实 PostgreSQL、大表执行计划与
 * 252 TeamCity 验收不在本地用例的证明范围内。
 *
 * 时钟由构造函数第二位固定：日、月边界与 `now` 的排他端都必须可复现，
 * 不能让用例在午夜或月初附近随机变红。
 */
import { createMemoryDatabase, type MemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { Db } from '@zjarlin/tgm-ext/backend'
import { IotStatsService } from '../service/stats-service.ts'

const NOW = Date.UTC(2026, 11, 8, 12, 34, 56, 789)
const TODAY_START = Date.UTC(2026, 11, 8)
const YESTERDAY_START = Date.UTC(2026, 11, 7)
const MONTH_START = Date.UTC(2026, 11, 1)
const HOUR = 60 * 60 * 1000
const MINUTE = 60 * 1000

const TENANT = '2080523674778288001'
const OTHER_TENANT = '2080523674778288002'
const PRODUCT = '2080523674778288101'
const PRODUCT_DISABLED = '2080523674778288102'
const PRODUCT_DELETED = '2080523674778288103'
const PRODUCT_OTHER_TENANT = '2080523674778288104'
const CATEGORY = '2080523674778288201'
const CATEGORY_NAMED = '2080523674778288202'
const DEVICE = '2080523674778288301'
const DEVICE_NO_PRODUCT = '2080523674778288302'
const DEVICE_NO_CATEGORY = '2080523674778288303'
const DEVICE_DELETED = '2080523674778288304'
const DEVICE_OTHER_TENANT = '2080523674778288305'

const SCHEMA: readonly string[] = [
  `CREATE TABLE iot_product (
    id TEXT PRIMARY KEY,
    name TEXT,
    state INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0,
    tenant_id TEXT
  )`,
  `CREATE TABLE iot_device (
    id TEXT PRIMARY KEY,
    name TEXT,
    device_key TEXT,
    device_status TEXT,
    online_time TIMESTAMP,
    address TEXT,
    longitude REAL,
    latitude REAL,
    deleted INTEGER NOT NULL DEFAULT 0,
    tenant_id TEXT
  )`,
  `CREATE TABLE iot_device_category (
    id TEXT PRIMARY KEY,
    name TEXT
  )`,
  `CREATE TABLE device_category_mapping (
    device_id TEXT NOT NULL,
    iot_device_category_do_id TEXT NOT NULL
  )`,
  `CREATE TABLE iot_device_product_link (
    device_id TEXT NOT NULL,
    product_id TEXT NOT NULL
  )`,
  `CREATE TABLE iot_device_data (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    attribute_key TEXT NOT NULL,
    upload_time TIMESTAMP NOT NULL
  )`,
]

interface Fixture {
  readonly service: IotStatsService
  readonly raw: MemoryDatabase
  readonly dispose: () => Promise<void>
}

/**
 * SQLite 墙钟文本由 sql.js 按 UTC 解释。这里保留毫秒：`now` 的排他端与
 * 昨日闭区间都靠它区分相邻时间点；夹具截断到秒会把两条不同消息合成同一条。
 */
function sqliteTime(millis: number): string {
  return new Date(millis).toISOString().replace('T', ' ').replace('Z', '')
}

/** 逐条执行：sql.js 的 `prepare()` 只跑多语句串的第一条。 */
async function openDatabase(now = NOW): Promise<Fixture> {
  // 交给驱动的是 better-sqlite3 的 `native` 句柄；种子写入走 MemoryDatabase
  // 的 sql.js 形状 `run()`（`native` 本身是 better-sqlite3 Database，没有 `run`）。
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: raw.native },
  })
  const db = root.grmDb
  await db.ready()
  for (const statement of SCHEMA) await db.connection().query(statement)
  const service = new IotStatsService(db, () => now)
  return {
    service,
    raw,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

function insert(fixture: Fixture, table: string, values: Readonly<Record<string, unknown>>): void {
  const columns = Object.keys(values)
  const placeholders = columns.map(() => '?').join(',')
  fixture.raw.run(
    `INSERT INTO ${table}(${columns.join(',')}) VALUES (${placeholders})`,
    columns.map((column) => values[column] as never),
  )
}

function product(
  fixture: Fixture,
  id: string,
  state: number | null,
  options: { readonly deleted?: number; readonly tenant?: string } = {},
): void {
  insert(fixture, 'iot_product', {
    id,
    name: `产品 ${id.slice(-4)}`,
    state,
    deleted: options.deleted ?? 0,
    tenant_id: options.tenant ?? TENANT,
  })
}

function device(
  fixture: Fixture,
  id: string,
  options: {
    readonly status?: string | null
    readonly onlineAt?: number
    readonly longitude?: number | null
    readonly latitude?: number | null
    readonly deleted?: number
    readonly tenant?: string
    readonly name?: string
    readonly key?: string
    readonly address?: string
  } = {},
): void {
  insert(fixture, 'iot_device', {
    id,
    name: options.name ?? `设备 ${id.slice(-4)}`,
    device_key: options.key ?? `key-${id.slice(-4)}`,
    device_status: options.status === undefined ? 'ONLINE' : options.status,
    online_time: options.onlineAt === undefined ? null : sqliteTime(options.onlineAt),
    address: options.address ?? null,
    longitude: options.longitude ?? null,
    latitude: options.latitude ?? null,
    deleted: options.deleted ?? 0,
    tenant_id: options.tenant ?? TENANT,
  })
}

function linkProduct(fixture: Fixture, deviceId: string, productId: string): void {
  insert(fixture, 'iot_device_product_link', { device_id: deviceId, product_id: productId })
}

function linkCategory(fixture: Fixture, deviceId: string, categoryId: string): void {
  insert(fixture, 'device_category_mapping', {
    device_id: deviceId,
    iot_device_category_do_id: categoryId,
  })
}

function message(fixture: Fixture, id: string, deviceId: string, uploadAt: number): void {
  insert(fixture, 'iot_device_data', {
    id,
    device_id: deviceId,
    attribute_key: 'flow',
    upload_time: sqliteTime(uploadAt),
  })
}

describe('IotStatsService 的产品与设备统计', () => {
  test('产品按 state 分组，删除与跨租户行不参与，未知 state 只进总数', async () => {
    const fixture = await openDatabase()
    try {
      product(fixture, PRODUCT, 0)
      product(fixture, PRODUCT_DISABLED, 1)
      product(fixture, '2080523674778288191', 9)
      product(fixture, PRODUCT_DELETED, 0, { deleted: 1 })
      product(fixture, PRODUCT_OTHER_TENANT, 0, { tenant: OTHER_TENANT })

      const overview = await fixture.service.overview(TENANT)
      expect(overview.product).toEqual({
        totalCount: '3',
        normalCount: '1',
        disabledCount: '1',
      })
    } finally {
      await fixture.dispose()
    }
  })

  test('设备只认四个大写状态，历史小写、NULL 与其他值都进未知', async () => {
    const fixture = await openDatabase()
    try {
      device(fixture, DEVICE, { status: 'ONLINE' })
      device(fixture, DEVICE_NO_PRODUCT, { status: 'OFFLINE' })
      device(fixture, DEVICE_NO_CATEGORY, { status: 'HEARTBEAT_LOST' })
      device(fixture, DEVICE_DELETED, { status: 'DATA_ABNORMAL', deleted: 1 })
      device(fixture, DEVICE_OTHER_TENANT, { status: 'ONLINE', tenant: OTHER_TENANT })
      device(fixture, '2080523674778288391', { status: 'online' })
      device(fixture, '2080523674778288392', { status: null })
      device(fixture, '2080523674778288393', { status: 'UNRECOGNIZED' })

      const overview = await fixture.service.overview(TENANT)
      expect(overview.device).toEqual({
        totalCount: '6',
        onlineCount: '1',
        offlineCount: '1',
        abnormalCount: '1',
        unknownCount: '3',
      })
      expect(overview.online.currentOnlineCount).toBe('1')
    } finally {
      await fixture.dispose()
    }
  })

  test('昨日在线用 UTC 日界闭区间，今日零点整与昨日零点整都包含', async () => {
    const fixture = await openDatabase()
    try {
      device(fixture, DEVICE, { onlineAt: YESTERDAY_START })
      device(fixture, DEVICE_NO_PRODUCT, { onlineAt: TODAY_START })
      device(fixture, DEVICE_NO_CATEGORY, { onlineAt: TODAY_START + 1 })
      device(fixture, DEVICE_DELETED, { onlineAt: YESTERDAY_START + 1, deleted: 1 })
      device(fixture, DEVICE_OTHER_TENANT, {
        onlineAt: YESTERDAY_START + 2,
        tenant: OTHER_TENANT,
      })

      const overview = await fixture.service.overview(TENANT)
      expect(overview.online.yesterdayOnlineCount).toBe('2')
    } finally {
      await fixture.dispose()
    }
  })
})

describe('IotStatsService 的首页状态计数', () => {
  test('六个投影与仪表盘共用分组：四个状态各自独立，未知只进 state0', async () => {
    const fixture = await openDatabase()
    try {
      device(fixture, DEVICE, { status: 'ONLINE' })
      device(fixture, DEVICE_NO_PRODUCT, { status: 'OFFLINE' })
      device(fixture, DEVICE_NO_CATEGORY, { status: 'HEARTBEAT_LOST' })
      device(fixture, '2080523674778288394', { status: 'DATA_ABNORMAL' })
      device(fixture, DEVICE_DELETED, { status: 'DATA_ABNORMAL', deleted: 1 })
      device(fixture, DEVICE_OTHER_TENANT, { status: 'ONLINE', tenant: OTHER_TENANT })
      device(fixture, '2080523674778288391', { status: 'online' })
      device(fixture, '2080523674778288392', { status: null })

      expect(await fixture.service.deviceStatusCount(TENANT)).toEqual({
        total: '6',
        state0: '2',
        state1: '1',
        state2: '1',
        state3: '1',
        state4: '1',
      })
      expect(await fixture.service.deviceStatusCount(null)).toEqual({
        total: '7',
        state0: '2',
        state1: '2',
        state2: '1',
        state3: '1',
        state4: '1',
      })
    } finally {
      await fixture.dispose()
    }
  })
})

describe('IotStatsService 的消息计数', () => {
  test('今日和本月都按 [起点, now) 计数，跨租户与软删设备的消息被排除', async () => {
    const fixture = await openDatabase()
    try {
      device(fixture, DEVICE)
      device(fixture, DEVICE_DELETED, { deleted: 1 })
      device(fixture, DEVICE_OTHER_TENANT, { tenant: OTHER_TENANT })
      message(fixture, '1', DEVICE, MONTH_START)
      message(fixture, '2', DEVICE, TODAY_START)
      message(fixture, '3', DEVICE, NOW - 1)
      message(fixture, '4', DEVICE, NOW)
      message(fixture, '5', DEVICE_DELETED, TODAY_START)
      message(fixture, '6', DEVICE_OTHER_TENANT, TODAY_START)

      const overview = await fixture.service.overview(TENANT)
      expect(overview.message).toEqual({ todayCount: '2', monthCount: '3' })
    } finally {
      await fixture.dispose()
    }
  })
})

describe('IotStatsService 的消息趋势', () => {
  test('3 小时窗口按分钟分桶，空桶补 0，起点不对齐也保留首个对齐桶', async () => {
    const fixture = await openDatabase()
    try {
      device(fixture, DEVICE)
      const start = NOW - 3 * MINUTE + 17
      message(fixture, '1', DEVICE, start + 1)
      message(fixture, '2', DEVICE, start + 2)
      message(fixture, '3', DEVICE, start + MINUTE + 1)

      const points = await fixture.service.messageTrendQuery(String(start), String(start + 3 * MINUTE), TENANT)
      const first = Math.floor(start / MINUTE) * MINUTE
      expect(points).toEqual([
        { timestamp: String(first), count: '2' },
        { timestamp: String(first + MINUTE), count: '1' },
        { timestamp: String(first + 2 * MINUTE), count: '0' },
        { timestamp: String(first + 3 * MINUTE), count: '0' },
      ])
    } finally {
      await fixture.dispose()
    }
  })

  test('超过 3 小时且不超过 2 天时按小时分桶，超过 2 天按天分桶', async () => {
    const fixture = await openDatabase()
    try {
      device(fixture, DEVICE)
      const hourStart = NOW - 4 * HOUR
      message(fixture, '1', DEVICE, hourStart + 30 * MINUTE)
      message(fixture, '2', DEVICE, hourStart + HOUR + 30 * MINUTE)
      const hourly = await fixture.service.messageTrendQuery(
        String(hourStart), String(hourStart + 4 * HOUR), TENANT,
      )
      // 起点 08:34 不对齐：首个 08:00 桶为空，09:04 / 10:04 两条各进后两桶。
      expect(hourly.map((point) => point.count)).toEqual(['0', '1', '1', '0', '0'])

      const dayStart = NOW - 3 * 24 * HOUR
      message(fixture, '3', DEVICE, dayStart + HOUR)
      message(fixture, '4', DEVICE, dayStart + 24 * HOUR + HOUR)
      const daily = await fixture.service.messageTrendQuery(
        String(dayStart), String(dayStart + 3 * 24 * HOUR), TENANT,
      )
      // 小时窗口里先前那两条消息落在本次三天窗口的最后一天，天桶为 1 / 1 / 0 / 2。
      expect(daily.map((point) => point.count)).toEqual(['1', '1', '0', '2'])
    } finally {
      await fixture.dispose()
    }
  })

  test('start >= end 返回空数组；缺省窗口为一小时且缺省端使用固定时钟', async () => {
    const fixture = await openDatabase()
    try {
      device(fixture, DEVICE)
      message(fixture, '1', DEVICE, NOW - MINUTE)
      expect(await fixture.service.messageTrendQuery(String(NOW), String(NOW), TENANT)).toEqual([])
      expect(await fixture.service.messageTrendQuery(String(NOW + 1), String(NOW), TENANT)).toEqual([])

      const points = await fixture.service.messageTrendQuery(null, null, TENANT)
      expect(points).toHaveLength(61)
      expect(points[0]?.timestamp).toBe(String(Math.floor((NOW - HOUR) / MINUTE) * MINUTE))
      expect(points.at(-1)?.timestamp).toBe(String(Math.floor(NOW / MINUTE) * MINUTE))
      expect(points.reduce((sum, point) => sum + Number(point.count), 0)).toBe(1)
    } finally {
      await fixture.dispose()
    }
  })
})

describe('IotStatsService 的设备分布', () => {
  test('只返回经纬度都非空且可见的设备，19 位编号与分类名按原文输出', async () => {
    const fixture = await openDatabase()
    try {
      product(fixture, PRODUCT, 0)
      device(fixture, DEVICE, {
        longitude: 121.12,
        latitude: 31.34,
        name: '一号泵',
        key: 'pump-1',
        address: '浦东',
      })
      linkProduct(fixture, DEVICE, PRODUCT)
      insert(fixture, 'iot_device_category', { id: CATEGORY, name: '水泵' })
      insert(fixture, 'iot_device_category', { id: CATEGORY_NAMED, name: null })
      linkCategory(fixture, DEVICE, CATEGORY)
      linkCategory(fixture, DEVICE, CATEGORY_NAMED)
      device(fixture, DEVICE_NO_PRODUCT, { longitude: 120, latitude: null })
      device(fixture, DEVICE_NO_CATEGORY, { longitude: null, latitude: 30 })
      device(fixture, DEVICE_DELETED, {
        longitude: 119, latitude: 29, deleted: 1,
      })
      device(fixture, DEVICE_OTHER_TENANT, {
        longitude: 118, latitude: 28, tenant: OTHER_TENANT,
      })

      const points = await fixture.service.deviceDistribution(TENANT)
      expect(points).toHaveLength(1)
      expect(points[0]).toEqual({
        id: DEVICE,
        name: '一号泵',
        deviceKey: 'pump-1',
        productId: PRODUCT,
        productName: '产品 8101',
        categoryIds: [CATEGORY, CATEGORY_NAMED],
        categoryNames: ['水泵'],
        longitude: 121.12,
        latitude: 31.34,
        address: '浦东',
      })
    } finally {
      await fixture.dispose()
    }
  })

  test('同设备多条产品边只输出一次；不可见产品仍返回设备点但产品名为 null', async () => {
    const fixture = await openDatabase()
    try {
      product(fixture, PRODUCT, 0)
      product(fixture, PRODUCT_DELETED, 0, { deleted: 1 })
      product(fixture, PRODUCT_OTHER_TENANT, 0, { tenant: OTHER_TENANT })
      device(fixture, DEVICE, { longitude: 121, latitude: 31 })
      linkProduct(fixture, DEVICE, PRODUCT_DELETED)
      linkProduct(fixture, DEVICE, PRODUCT)
      device(fixture, DEVICE_NO_PRODUCT, { longitude: 122, latitude: 32 })
      linkProduct(fixture, DEVICE_NO_PRODUCT, PRODUCT_OTHER_TENANT)

      const points = await fixture.service.deviceDistribution(TENANT)
      expect(points).toHaveLength(2)
      expect(points[0]).toMatchObject({
        id: '2080523674778288301',
        productId: PRODUCT,
        productName: '产品 8101',
      })
      expect(points[1]).toMatchObject({
        id: DEVICE_NO_PRODUCT,
        productName: null,
      })
    } finally {
      await fixture.dispose()
    }
  })
})

describe('IotStatsService 的汇总端点', () => {
  test('dashboard 复用同一时钟，并同时返回总览、趋势与设备分布', async () => {
    const fixture = await openDatabase()
    try {
      product(fixture, PRODUCT, 0)
      device(fixture, DEVICE, {
        status: 'ONLINE',
        onlineAt: YESTERDAY_START,
        longitude: 121,
        latitude: 31,
      })
      linkProduct(fixture, DEVICE, PRODUCT)
      message(fixture, '1', DEVICE, NOW - MINUTE)

      const dashboard = await fixture.service.dashboard(
        String(NOW - HOUR), String(NOW), TENANT,
      )
      expect(dashboard.product.totalCount).toBe('1')
      expect(dashboard.device.onlineCount).toBe('1')
      expect(dashboard.online.yesterdayOnlineCount).toBe('1')
      expect(dashboard.message.todayCount).toBe('1')
      expect(dashboard.messageTrend).toContainEqual({
        timestamp: String(Math.floor((NOW - MINUTE) / MINUTE) * MINUTE),
        count: '1',
      })
      expect(dashboard.deviceDistribution.map((point) => point.id)).toEqual([DEVICE])
    } finally {
      await fixture.dispose()
    }
  })

  test('无租户上下文时不做租户过滤，软删仍排除', async () => {
    const fixture = await openDatabase()
    try {
      product(fixture, PRODUCT, 0)
      product(fixture, PRODUCT_OTHER_TENANT, 0, { tenant: OTHER_TENANT })
      product(fixture, PRODUCT_DELETED, 0, { deleted: 1 })
      const overview = await fixture.service.overview(null)
      expect(overview.product.totalCount).toBe('2')
    } finally {
      await fixture.dispose()
    }
  })
})
