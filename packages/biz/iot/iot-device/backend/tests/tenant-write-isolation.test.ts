/**
 * P0 写侧租户隔离回归：跨租户的 update / upsert / delete / 关联与分类替换
 * 只能落在当前访问租户，仓库里已有行与关联一律不动。
 */
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { GrmAssetWriteService } from '../service/grm-asset-write.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'

const DESCRIPTORS: readonly ModelDescriptor[] = IOT_DEVICE_ENTITIES.map(grmModelOf)

const SCHEMA: readonly string[] = [
  `CREATE TABLE iot_device (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP, update_time TIMESTAMP, updater TEXT, creator TEXT,
    name TEXT, deleted INTEGER NOT NULL DEFAULT 0, online_time TIMESTAMP, offline_time TIMESTAMP,
    active_time TIMESTAMP, keepalive_time INTEGER, latitude REAL, longitude REAL, device_key TEXT,
    serial_number TEXT, industry_type TEXT, node_type TEXT NOT NULL, product_id INTEGER,
    area_id INTEGER, address TEXT, config TEXT, video_url TEXT, image TEXT, rated_current REAL,
    status INTEGER NOT NULL, install_date TEXT, device_status TEXT, display_config TEXT,
    rule_plan_id INTEGER, topology_limit_current REAL, namespace TEXT, tenant_id INTEGER
  )`,
  `CREATE TABLE iot_product (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP, update_time TIMESTAMP, updater TEXT, creator TEXT,
    deleted INTEGER NOT NULL DEFAULT 0, remark TEXT, name TEXT, product_key TEXT, category_id INTEGER,
    manufacturer TEXT, model TEXT, icon TEXT, description TEXT, protocol_id INTEGER,
    data_format INTEGER, net_type INTEGER, auth_type INTEGER, config TEXT, state INTEGER,
    use_scenarios TEXT, image TEXT, namespace TEXT, node_type TEXT NOT NULL, tenant_id INTEGER
  )`,
  `CREATE TABLE iot_device_category (id INTEGER PRIMARY KEY, name TEXT, namespace TEXT NOT NULL, node_type TEXT NOT NULL)`,
  `CREATE TABLE device_category_mapping (
    device_id INTEGER NOT NULL, iot_device_category_do_id INTEGER NOT NULL,
    PRIMARY KEY (device_id, iot_device_category_do_id)
  )`,
  `CREATE TABLE iot_device_thing_model (device_id INTEGER NOT NULL, thing_model_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_device_protocol (device_id INTEGER NOT NULL, protocol_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_product_thing_model (product_id INTEGER NOT NULL, thing_model_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_product_protocol (product_id INTEGER NOT NULL, protocol_id INTEGER NOT NULL)`,
]

const TENANT = 2002
const OTHER_TENANT = 3003
const PRODUCT_ID = '2126779607663988736'
const DEVICE_ID = '2127385843275091968'

const SEED: readonly string[] = [
  `INSERT INTO iot_device (id, name, deleted, status, node_type, namespace, tenant_id, create_time)
   VALUES (${DEVICE_ID}, '种子设备', 0, 1, 'DEVICE', 'iot', ${TENANT}, '2026-11-30 12:54:44')`,
  `INSERT INTO iot_product (id, name, deleted, node_type, namespace, tenant_id)
   VALUES (${PRODUCT_ID}, '种子产品', 0, 'PRODUCT', 'iot', ${TENANT})`,
  `INSERT INTO iot_device_category (id, name, namespace, node_type) VALUES (9101, '原分类', 'iot', 'DEVICE_CATEGORY')`,
  `INSERT INTO iot_device_category (id, name, namespace, node_type) VALUES (9102, '新分类', 'iot', 'DEVICE_CATEGORY')`,
  `INSERT INTO device_category_mapping (device_id, iot_device_category_do_id) VALUES (${DEVICE_ID}, 9101)`,
  `INSERT INTO iot_device_thing_model (device_id, thing_model_id) VALUES (${DEVICE_ID}, 7001)`,
  `INSERT INTO iot_product_thing_model (product_id, thing_model_id) VALUES (${PRODUCT_ID}, 8001)`,
  `INSERT INTO iot_product_protocol (product_id, protocol_id) VALUES (${PRODUCT_ID}, 9001)`,
]

interface Fixture {
  readonly db: Db
  readonly write: GrmAssetWriteService
  readonly dispose: () => Promise<void>
}

async function openDatabase(): Promise<Fixture> {
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: raw.native, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-device-tenant-isolation-tests', models)
  await db.ready()
  for (const statement of SCHEMA) await db.connection().query(statement)
  for (const statement of SEED) await db.connection().query(statement)
  return {
    db,
    write: new GrmAssetWriteService(db),
    dispose: async () => { await fiber.dispose() },
  }
}

function contextOf(tenantId: number): HttpContext {
  return {
    request: new Request('http://127.0.0.1/'),
    headers: new Headers({ 'tenant-id': String(tenantId), 'visit-tenant-id': String(tenantId) }),
    principal: { userId: 1, tenantId: String(tenantId) },
    visitTenantId: String(tenantId),
  } as unknown as HttpContext
}

async function rowsOf(fixture: Fixture, sql: string): Promise<readonly Record<string, unknown>[]> {
  return (await fixture.db.connection().query(sql)).rows as readonly Record<string, unknown>[]
}

describe('产品写侧跨租户隔离', () => {
  test('外租户 update 不改主行、关联，也不新增关联', async () => {
    const fixture = await openDatabase()
    try {
      const affected = await fixture.write.updateProduct(contextOf(OTHER_TENANT), {
        id: PRODUCT_ID,
        name: '越权名称',
        thingModels: [{ id: '8101' }],
        protocols: [{ id: '9101' }],
      })
      expect(affected).toBe(0)
      expect(await rowsOf(fixture,
        `SELECT name, tenant_id FROM iot_product WHERE id = ${PRODUCT_ID}`,
      )).toEqual([{ name: '种子产品', tenant_id: TENANT }])
      expect(await rowsOf(fixture,
        `SELECT thing_model_id FROM iot_product_thing_model WHERE product_id = ${PRODUCT_ID} ORDER BY thing_model_id`,
      )).toEqual([{ thing_model_id: 8001 }])
      expect(await rowsOf(fixture,
        `SELECT protocol_id FROM iot_product_protocol WHERE product_id = ${PRODUCT_ID} ORDER BY protocol_id`,
      )).toEqual([{ protocol_id: 9001 }])
    } finally {
      await fixture.dispose()
    }
  })

  test('外租户 upsert 撞全局主键后整体回滚，不改归属与关联', async () => {
    const fixture = await openDatabase()
    try {
      let failed: unknown
      await fixture.write.upsertProduct(contextOf(OTHER_TENANT), {
        id: PRODUCT_ID,
        name: '越权 upsert',
        thingModels: [{ id: '8102' }],
      }).catch((error: unknown) => { failed = error })
      expect(failed).toBeDefined()
      expect(await rowsOf(fixture,
        `SELECT name, tenant_id FROM iot_product WHERE id = ${PRODUCT_ID}`,
      )).toEqual([{ name: '种子产品', tenant_id: TENANT }])
      expect(await rowsOf(fixture,
        `SELECT thing_model_id FROM iot_product_thing_model WHERE product_id = ${PRODUCT_ID} ORDER BY thing_model_id`,
      )).toEqual([{ thing_model_id: 8001 }])
    } finally {
      await fixture.dispose()
    }
  })

  test('外租户 delete 不改产品及其引用', async () => {
    const fixture = await openDatabase()
    try {
      expect(await fixture.write.deleteProducts(contextOf(OTHER_TENANT), [PRODUCT_ID])).toBe(false)
      expect(await rowsOf(fixture,
        `SELECT name, deleted, tenant_id FROM iot_product WHERE id = ${PRODUCT_ID}`,
      )).toEqual([{ name: '种子产品', deleted: 0, tenant_id: TENANT }])
      expect(await rowsOf(fixture,
        `SELECT thing_model_id FROM iot_product_thing_model WHERE product_id = ${PRODUCT_ID}`,
      )).toHaveLength(1)
    } finally {
      await fixture.dispose()
    }
  })
})

describe('设备写侧跨租户隔离', () => {
  test('外租户 update 不改主行、关联与分类映射', async () => {
    const fixture = await openDatabase()
    try {
      const affected = await fixture.write.updateDevice(contextOf(OTHER_TENANT), {
        id: DEVICE_ID,
        name: '越权设备',
        thingModels: [{ id: '7101' }],
        protocols: [{ id: '7102' }],
        categoryIds: ['9102'],
      })
      expect(affected).toBe(0)
      expect(await rowsOf(fixture,
        `SELECT name, tenant_id FROM iot_device WHERE id = ${DEVICE_ID}`,
      )).toEqual([{ name: '种子设备', tenant_id: TENANT }])
      expect(await rowsOf(fixture,
        `SELECT thing_model_id FROM iot_device_thing_model WHERE device_id = ${DEVICE_ID} ORDER BY thing_model_id`,
      )).toEqual([{ thing_model_id: 7001 }])
      expect(await rowsOf(fixture,
        `SELECT protocol_id FROM iot_device_protocol WHERE device_id = ${DEVICE_ID}`,
      )).toEqual([])
      expect(await rowsOf(fixture,
        `SELECT iot_device_category_do_id FROM device_category_mapping WHERE device_id = ${DEVICE_ID}`,
      )).toEqual([{ iot_device_category_do_id: 9101 }])
    } finally {
      await fixture.dispose()
    }
  })

  test('外租户 upsert 撞全局主键后整体回滚，不改归属与分类映射', async () => {
    const fixture = await openDatabase()
    try {
      let failed: unknown
      await fixture.write.upsertDevice(contextOf(OTHER_TENANT), {
        id: DEVICE_ID,
        name: '越权 upsert 设备',
        thingModels: [{ id: '7103' }],
        categoryIds: ['9102'],
      }).catch((error: unknown) => { failed = error })
      expect(failed).toBeDefined()
      expect(await rowsOf(fixture,
        `SELECT name, tenant_id FROM iot_device WHERE id = ${DEVICE_ID}`,
      )).toEqual([{ name: '种子设备', tenant_id: TENANT }])
      expect(await rowsOf(fixture,
        `SELECT thing_model_id FROM iot_device_thing_model WHERE device_id = ${DEVICE_ID}`,
      )).toEqual([{ thing_model_id: 7001 }])
      expect(await rowsOf(fixture,
        `SELECT iot_device_category_do_id FROM device_category_mapping WHERE device_id = ${DEVICE_ID}`,
      )).toEqual([{ iot_device_category_do_id: 9101 }])
    } finally {
      await fixture.dispose()
    }
  })

  test('外租户 delete 不改设备、关联与映射', async () => {
    const fixture = await openDatabase()
    try {
      expect(await fixture.write.deleteDevices(contextOf(OTHER_TENANT), [DEVICE_ID])).toBe(false)
      expect(await rowsOf(fixture,
        `SELECT name, deleted, tenant_id FROM iot_device WHERE id = ${DEVICE_ID}`,
      )).toEqual([{ name: '种子设备', deleted: 0, tenant_id: TENANT }])
      expect(await rowsOf(fixture,
        `SELECT iot_device_category_do_id FROM device_category_mapping WHERE device_id = ${DEVICE_ID}`,
      )).toEqual([{ iot_device_category_do_id: 9101 }])
    } finally {
      await fixture.dispose()
    }
  })
})
