/**
 * 设备 `deviceStatus` 查询参数的**读侧接线**。
 *
 * 这条参数不在旧 JVM 契约的 `queryFields` 里（那份只有 `deviceName` /
 * `serialNumber` / `categoryId` / `productId`），但 `iot-workorder` 首页按分类统计
 * 各状态数量时已经在用 `/iot/device/page?deviceStatus=…`。本仓把它作为明确的
 * TS 扩展接上，因此这里要证明两件事：
 *
 * 1. 控制器白名单没有把它丢掉（否则 service 再对也不会收到）；
 * 2. service 的精确等值、租户与软删除守卫真的作用在同一页结果上。
 *
 * 第 2 条用真 sql.js + 真表，不走替身：`deviceFilters()` 里租户与 `deleted <> 1`
 * 是两条固定条件，写成替身就只能证明「我传了参数」，证明不了「结果没混进别人的行」。
 */
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { afterEach, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  GRM_DB,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { AssetRoutes } from '../controller/asset-controller.ts'
import { GrmAssetReadService } from '../service/grm-asset-read.ts'
import type { AssetConditions, AssetPage, DeviceView } from '../model/asset-model.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'

const DESCRIPTORS: readonly ModelDescriptor[] = IOT_DEVICE_ENTITIES.map(grmModelOf)

/**
 * 读侧会碰到的表：设备本身、产品（设备行里嵌 `product`）、分类与三张关联表。
 *
 * 列集合照迁移末态里本组真会读到的部分；`deleted` / `tenant_id` 两列必须真的存在，
 * 因为本文件的核心断言就是它们把别的行挡在外面。
 */
const SCHEMA: readonly string[] = [
  `CREATE TABLE iot_device (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP, update_time TIMESTAMP, updater TEXT, creator TEXT,
    name TEXT, deleted INTEGER NOT NULL DEFAULT 0,
    online_time TIMESTAMP, offline_time TIMESTAMP, active_time TIMESTAMP,
    keepalive_time INTEGER, latitude REAL, longitude REAL,
    device_key TEXT, serial_number TEXT, industry_type TEXT, node_type TEXT NOT NULL,
    product_id INTEGER, area_id INTEGER, address TEXT, config TEXT, video_url TEXT, image TEXT,
    rated_current REAL, status INTEGER NOT NULL, install_date TEXT, device_status TEXT,
    display_config TEXT, rule_plan_id INTEGER, topology_limit_current REAL,
    namespace TEXT, tenant_id INTEGER
  )`,
  `CREATE TABLE iot_product (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP, update_time TIMESTAMP, updater TEXT, creator TEXT,
    deleted INTEGER NOT NULL DEFAULT 0, remark TEXT, name TEXT, product_key TEXT,
    category_id INTEGER, manufacturer TEXT, model TEXT, icon TEXT, description TEXT,
    protocol_id INTEGER, data_format INTEGER, net_type INTEGER, auth_type INTEGER,
    config TEXT, state INTEGER, use_scenarios TEXT, image TEXT, namespace TEXT,
    node_type TEXT NOT NULL, tenant_id INTEGER
  )`,
  `CREATE TABLE iot_product_category (
    id INTEGER PRIMARY KEY, name TEXT, namespace TEXT NOT NULL, node_type TEXT NOT NULL, sort INTEGER
  )`,
  `CREATE TABLE iot_device_category (
    id INTEGER PRIMARY KEY, name TEXT, namespace TEXT NOT NULL, node_type TEXT NOT NULL
  )`,
  `CREATE TABLE iot_protocol (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP, update_time TIMESTAMP,
    name TEXT, protocol_key TEXT, protocol_type INTEGER, builtin INTEGER,
    protocol_category TEXT, bounded_context TEXT, communication_model TEXT,
    point_term TEXT, address_term TEXT, description TEXT, deleted INTEGER
  )`,
  `CREATE TABLE iot_thing_model (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP, update_time TIMESTAMP,
    access_mode TEXT, data_type TEXT, description TEXT, identifier TEXT, name TEXT,
    type TEXT, unit TEXT, protocol_spec TEXT, event_spec TEXT, service_spec TEXT,
    property_spec TEXT
  )`,
  `CREATE TABLE iot_product_thing_model (product_id INTEGER NOT NULL, thing_model_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_product_protocol (product_id INTEGER NOT NULL, protocol_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_device_thing_model (device_id INTEGER NOT NULL, thing_model_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_device_protocol (device_id INTEGER NOT NULL, protocol_id INTEGER NOT NULL)`,
  `CREATE TABLE device_category_mapping (
    device_id INTEGER NOT NULL, iot_device_category_do_id INTEGER NOT NULL,
    PRIMARY KEY (device_id, iot_device_category_do_id)
  )`,
  `CREATE TABLE iot_device_product_link (device_id INTEGER NOT NULL, product_id INTEGER NOT NULL)`,
  `CREATE TABLE system_area (
    id INTEGER PRIMARY KEY, create_time TEXT, update_time TEXT,
    updater INTEGER, creator INTEGER, name TEXT, type INTEGER, parent_id INTEGER
  )`,
]

const PRODUCT_ID = '9001'
const OTHER_PRODUCT_ID = '9002'
const CATEGORY_ID = '9101'

/**
 * 六台设备，把「状态 × 租户 × 删除 × 产品 × 分类」的边界都铺开：
 *
 * | id | 名称 | 状态 | 租户 | deleted | 产品 | 分类 |
 * | --- | --- | --- | --- | --- | --- | --- |
 * | 1001 | 在线设备 | `ONLINE` | 2002 | 0 | 9001 | 9101 |
 * | 1002 | 心跳丢失设备 | `HEARTBEAT_LOST` | 2002 | 0 | 9001 | 9101 |
 * | 1003 | 历史小写 | `online` | 2002 | 0 | 9001 | 9101 |
 * | 1004 | 已删除在线 | `ONLINE` | 2002 | 1 | 9001 | 9101 |
 * | 1005 | 别的租户在线 | `ONLINE` | 2003 | 0 | 9001 | 9101 |
 * | 1006 | 别的产品在线 | `ONLINE` | 2002 | 0 | 9002 | — |
 *
 * 1006 不建分类映射：用来证明「按分类筛」不会把没有该分类的行带进来。
 */
const SEED: readonly string[] = [
  `INSERT INTO iot_product (id, name, deleted, node_type, namespace, tenant_id)
   VALUES (${PRODUCT_ID}, '演示产品', 0, 'PRODUCT', 'iot', 2002)`,
  `INSERT INTO iot_product (id, name, deleted, node_type, namespace, tenant_id)
   VALUES (${OTHER_PRODUCT_ID}, '另一产品', 0, 'PRODUCT', 'iot', 2002)`,
  `INSERT INTO iot_device_category (id, name, namespace, node_type)
   VALUES (${CATEGORY_ID}, '配电柜', 'iot', 'DEVICE_CATEGORY')`,
  ...['1001', '1002', '1003', '1004', '1005'].map((id) =>
    `INSERT INTO iot_device_product_link (device_id, product_id) VALUES (${id}, ${PRODUCT_ID})`),
  `INSERT INTO iot_device_product_link (device_id, product_id) VALUES (1006, ${OTHER_PRODUCT_ID})`,
  ...['1001', '1002', '1003', '1004', '1005'].map((id) =>
    `INSERT INTO device_category_mapping (device_id, iot_device_category_do_id) VALUES (${id}, ${CATEGORY_ID})`),
  `INSERT INTO iot_device (id, name, deleted, status, device_status, node_type, namespace, tenant_id)
   VALUES (1001, '在线设备', 0, 1, 'ONLINE', 'DEVICE', 'iot', 2002)`,
  `INSERT INTO iot_device (id, name, deleted, status, device_status, node_type, namespace, tenant_id)
   VALUES (1002, '心跳丢失设备', 0, 1, 'HEARTBEAT_LOST', 'DEVICE', 'iot', 2002)`,
  `INSERT INTO iot_device (id, name, deleted, status, device_status, node_type, namespace, tenant_id)
   VALUES (1003, '历史小写', 0, 1, 'online', 'DEVICE', 'iot', 2002)`,
  `INSERT INTO iot_device (id, name, deleted, status, device_status, node_type, namespace, tenant_id)
   VALUES (1004, '已删除在线', 1, 1, 'ONLINE', 'DEVICE', 'iot', 2002)`,
  `INSERT INTO iot_device (id, name, deleted, status, device_status, node_type, namespace, tenant_id)
   VALUES (1005, '别的租户在线', 0, 1, 'ONLINE', 'DEVICE', 'iot', 2003)`,
  `INSERT INTO iot_device (id, name, deleted, status, device_status, node_type, namespace, tenant_id)
   VALUES (1006, '别的产品在线', 0, 1, 'ONLINE', 'DEVICE', 'iot', 2002)`,
]

interface Fixture {
  readonly read: GrmAssetReadService
  readonly dispose: () => Promise<void>
}

async function openDatabase(): Promise<Fixture> {
  const raw = createMemoryDatabase().native
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-device-status-filter-tests', models)
  await db.ready()
  for (const statement of SCHEMA) await db.connection().query(statement)
  for (const statement of SEED) await db.connection().query(statement)
  return {
    read: new GrmAssetReadService(db),
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

function idsOf(page: AssetPage<DeviceView>): string[] {
  return page.list.map((row) => row.id)
}

describe('设备读侧的 `deviceStatus` 精确筛选', () => {
  test('`ONLINE` 只回当前租户、未删除的大写行', async () => {
    const fixture = await openDatabase()
    try {
      const page = await fixture.read.devicePage(1, 10, { deviceStatus: ['ONLINE'] }, '2002')
      // 读侧一致按 `id desc` 排序（与 JVM 的分页口径同一条）。
      expect(idsOf(page)).toEqual(['1006', '1001'])
      expect(page.total).toBe('2')
    } finally {
      await fixture.dispose()
    }
  })

  test('历史小写 `online` 按原样匹配，不与 `ONLINE` 合并', async () => {
    const fixture = await openDatabase()
    try {
      const page = await fixture.read.devicePage(1, 10, { deviceStatus: ['online'] }, '2002')
      expect(idsOf(page)).toEqual(['1003'])
    } finally {
      await fixture.dispose()
    }
  })

  test('状态与产品、分类同时给出时条件同时生效', async () => {
    const fixture = await openDatabase()
    try {
      const conditions: AssetConditions = {
        deviceStatus: ['ONLINE'],
        productId: [PRODUCT_ID],
        categoryId: [CATEGORY_ID],
      }
      const page = await fixture.read.devicePage(1, 10, conditions, '2002')
      // 1006 是产品 9002、没有分类；1004 已删除；1005 属于别的租户。
      expect(idsOf(page)).toEqual(['1001'])
    } finally {
      await fixture.dispose()
    }
  })

  test('状态与关键词同时给出：关键词仍按名称包含匹配', async () => {
    const fixture = await openDatabase()
    try {
      const conditions: AssetConditions = {
        deviceStatus: ['HEARTBEAT_LOST'],
        deviceName: ['心跳'],
      }
      const page = await fixture.read.devicePage(1, 10, conditions, '2002')
      expect(idsOf(page)).toEqual(['1002'])
    } finally {
      await fixture.dispose()
    }
  })

  test('不传状态时当前租户的未删除行都在，已删除与其他租户永不出现', async () => {
    const fixture = await openDatabase()
    try {
      const page = await fixture.read.devicePage(1, 10, {}, '2002')
      expect(idsOf(page)).toEqual(['1006', '1003', '1002', '1001'])
      expect(page.total).toBe('4')
    } finally {
      await fixture.dispose()
    }
  })

  test('未知状态返回空页，不会退化成不过滤', async () => {
    const fixture = await openDatabase()
    try {
      const page = await fixture.read.devicePage(1, 10, { deviceStatus: ['UNKNOWN'] }, '2002')
      expect(page.list).toEqual([])
      expect(page.total).toBe('0')
    } finally {
      await fixture.dispose()
    }
  })
})

/**
 * 控制器白名单：service 单测证明「读侧会用这个键」，这一条证明「HTTP 层没丢它」。
 *
 * `AssetRoutes` 的 `deviceHttpPlugin.handle()` 是适配器真正调用的入口。用替身读服务
 * 只回答「收到了什么条件」，这样失败时能直接看到参数在控制器那一跳就消失了，
 * 而不是在几十行 SQL 之后才发现。
 */
describe('设备 page 的查询参数白名单', () => {
  const disposed: (() => Promise<void>)[] = []
  afterEach(async () => {
    while (disposed.length > 0) await disposed.pop()?.()
  })

  test('`deviceStatus` 被转成读侧条件，`status` 仍不参与', async () => {
    const root = new Context()
    const di = await root.plugin(InversifyBackend)
    disposed.push(async () => {
      await di.dispose()
    })
    let captured: AssetConditions | undefined
    const read = {
      devicePage: async (
        _pageNo: number,
        _pageSize: number,
        conditions: AssetConditions,
        _tenantId: string | null,
      ): Promise<AssetPage<DeviceView>> => {
        captured = conditions
        return { list: [], total: '0' }
      },
    }
    const routes = new AssetRoutes(read as never, {} as never, {} as never, {} as never)
    root.di.bindInstance(GRM_DB, {} as never)
    const request = new Request(
      'http://contract.test/iot/device/page?pageNo=1&pageSize=10&deviceStatus=ONLINE&status=0',
    )
    const context: HttpContext = {
      principal: { userId: 1, userType: 0, tenantId: '2002', permissions: [], roles: [] },
      visitTenantId: '2002',
    }
    await routes.deviceHttpPlugin.handle({
      request,
      path: '/iot/device/page',
      query: new URL(request.url).searchParams,
      context,
    })
    expect(captured).toEqual({ deviceStatus: ['ONLINE'] })
  })
})
