/**
 * `GrmAssetWriteService` 的**接线**用例（跑真 sql.js + 真迁移形状的表）。
 *
 * 「判据函数被测 ≠ 它被用」—— 这是第三十二轮回退验证里唯一一处「测试看起来覆盖、
 * 其实没有」的漏洞：`dropNotNullNulls` 自己被 32 条用例钉住，但
 * `updateDevice()` 里**那一行调用**删掉之后，`bun test` 一条都不红。
 *
 * 所以这个文件不测纯函数（那是 `asset-write-rules.test.ts` 的事），只问一件事：
 * 服务方法有没有把那些判据**用上**，并且结果真的落到库里。
 *
 * 每个 `test` 的注释里是 JVM 实测（`PORT=48098`）的原样结果。
 */
import initSqlJs from 'sql.js'
import { describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/grm-db/backend'
import type { HttpContext } from '@zjarlin/platform-http/shared'
import { GrmAssetWriteService } from '../service/grm-asset-write.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'

const DESCRIPTORS: readonly ModelDescriptor[] = IOT_DEVICE_ENTITIES.map(grmModelOf)

/**
 * 建表语句：只建本组用例真会写的表，列形状照迁移的最终态。
 *
 * `iot_device` 的列**必须齐全**（写侧的可写列白名单会拼进 `UPDATE ... SET`）：
 * 少一列就是 `no such column`，而那正是「看起来覆盖、其实没跑到」的另一种形状。
 */
const SCHEMA: readonly string[] = [
  `CREATE TABLE iot_device (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP,
    update_time TIMESTAMP,
    updater TEXT,
    creator TEXT,
    name TEXT,
    deleted INTEGER NOT NULL DEFAULT 0,
    online_time TIMESTAMP,
    offline_time TIMESTAMP,
    active_time TIMESTAMP,
    keepalive_time INTEGER,
    latitude REAL,
    longitude REAL,
    device_key TEXT,
    serial_number TEXT,
    industry_type TEXT,
    node_type TEXT NOT NULL,
    product_id INTEGER,
    area_id INTEGER,
    address TEXT,
    config TEXT,
    video_url TEXT,
    image TEXT,
    rated_current REAL,
    status INTEGER NOT NULL,
    install_date TEXT,
    device_status TEXT,
    display_config TEXT,
    rule_plan_id INTEGER,
    topology_limit_current REAL,
    namespace TEXT,
    tenant_id INTEGER
  )`,
  `CREATE TABLE iot_product (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP,
    update_time TIMESTAMP,
    updater TEXT,
    creator TEXT,
    deleted INTEGER NOT NULL DEFAULT 0,
    remark TEXT,
    name TEXT,
    product_key TEXT,
    category_id INTEGER,
    manufacturer TEXT,
    model TEXT,
    icon TEXT,
    description TEXT,
    protocol_id INTEGER,
    data_format INTEGER,
    net_type INTEGER,
    auth_type INTEGER,
    config TEXT,
    state INTEGER,
    use_scenarios TEXT,
    image TEXT,
    namespace TEXT,
    node_type TEXT NOT NULL,
    tenant_id INTEGER
  )`,
  `CREATE TABLE iot_device_category (
    id INTEGER PRIMARY KEY,
    name TEXT,
    namespace TEXT NOT NULL,
    node_type TEXT NOT NULL
  )`,
  `CREATE TABLE device_category_mapping (
    device_id INTEGER NOT NULL,
    iot_device_category_do_id INTEGER NOT NULL,
    PRIMARY KEY (device_id, iot_device_category_do_id)
  )`,
  `CREATE TABLE iot_device_thing_model (device_id INTEGER NOT NULL, thing_model_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_device_protocol (device_id INTEGER NOT NULL, protocol_id INTEGER NOT NULL)`,
]

const DEVICE_ID = '2127385843275091968'

interface Fixture {
  readonly db: Db
  readonly write: GrmAssetWriteService
  readonly dispose: () => Promise<void>
}

async function openDatabase(): Promise<Fixture> {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'sqljs',
    options: {
      sqlJsDatabase: raw,
      naming: namingOverridesOfDescriptors(DESCRIPTORS),
    },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-device-wiring-tests', models)
  await db.ready()
  // sql.js 的 `prepare()` 只跑串里的第一条，必须逐条执行。
  for (const statement of SCHEMA) await db.connection().query(statement)
  for (const statement of SEED) await db.connection().query(statement)
  return {
    db,
    write: new GrmAssetWriteService(db),
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/** 一条设备（`status = 1`、`node_type = 'DEVICE'`）+ 一条产品（`node_type = 'PRODUCT'`）。 */
const SEED: readonly string[] = [
  // `create_time` 必须有值：`upsert` 已有行的回包把它当**原值**回（`dateTimeText()`），
  // 种子不给的话回包里这个键会整个缺席 —— 那是夹具的问题，不是产品的问题。
  `INSERT INTO iot_device (id, name, deleted, status, node_type, namespace, tenant_id, create_time)
   VALUES (${DEVICE_ID}, '种子设备', 0, 1, 'DEVICE', 'iot', 2002, '2026-11-30 12:54:44')`,
  `INSERT INTO iot_product (id, name, deleted, node_type, namespace, tenant_id)
   VALUES (2126779607663988736, '种子产品', 0, 'PRODUCT', 'iot', 2002)`,
]

/** 一个最小的 `HttpContext`：写侧只从它取 `userIdOf` / `visitTenantIdOf`。 */
function contextOf(userId: string, tenantId: number): HttpContext {
  return {
    request: new Request('http://127.0.0.1/'),
    headers: new Headers({ 'tenant-id': String(tenantId), 'visit-tenant-id': String(tenantId) }),
    principal: { userId: Number(userId) },
  } as unknown as HttpContext
}

async function columnOf(fixture: Fixture, column: string): Promise<unknown> {
  const result = await fixture.db.connection().query(
    `SELECT ${column} AS value FROM iot_device WHERE id = ${DEVICE_ID}`,
  )
  return (result.rows[0] as Record<string, unknown>).value
}

describe('`updateDevice()` 真的用上了那些判据', () => {
  /**
   * 判据：**实体接口上的非空属性**收到显式 `null` 时不写那一列。
   *
   * JVM 实测：`PUT /iot/device/update {"id":D,"status":null}` → `200 {"data":1}`，
   * 库里 `status` 不变（`1`）。修前 TS 是 500（把 NULL 写进 not-null 列）。
   *
   * 这条用例的存在理由是「接线」：把 `dropNotNullNulls(...)` 那一层从
   * `updateDevice` 里摘掉，它必须红。
   */
  test('`{"status":null}` 不写那一列（JVM：200 且列不变）', async () => {
    const fixture = await openDatabase()
    try {
      const affected = await fixture.write.updateDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        status: null,
      })
      expect(affected).toBe(1)
      expect(await columnOf(fixture, 'status')).toBe(1)
    } finally {
      await fixture.dispose()
    }
  })

  /**
   * 判据：`nodeType` **在**可写列里（`update` / `upsert` 已有行都写）。
   *
   * JVM 实测：`PUT /iot/device/update {"id":D,"nodeType":"ZZZ"}` → 落 `ZZZ`。
   * 修前 TS 落原值 `DEVICE` —— 而三层对拍里只有「增删集合」看得见（行没变），
   * 所以它藏了很久。
   */
  test('`{"nodeType":"ZZZ"}` 真的写进去（JVM：落 ZZZ）', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.write.updateDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        nodeType: 'ZZZ',
      })
      expect(await columnOf(fixture, 'node_type')).toBe('ZZZ')
    } finally {
      await fixture.dispose()
    }
  })

  /**
   * 判据：`name` 在实体接口上是**可空**（`BaseNode` 的 `String?`），所以显式
   * `null` 真的落 NULL —— 与 `status` / `nodeType` 相反的那一半。
   *
   * 这一条与上两条成对存在：只有「该折的折、不该折的不折」都被钉住，
   * `PRODUCT_NOT_NULL` / `DEVICE_NOT_NULL` 这张表才有意义。
   */
  test('`{"name":null}` 真的落 NULL（`name` 在实体上可空）', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.write.updateDevice(contextOf('1', 2002), { id: DEVICE_ID, name: null })
      expect(await columnOf(fixture, 'name')).toBeNull()
    } finally {
      await fixture.dispose()
    }
  })
})

describe('`upsertDevice()`（命中已有行）与 `update` 用同一批判据', () => {
  /**
   * JVM 实测：`POST /iot/device/upsert {"id":D,"status":null}` → `200`，回包
   * `{id, createTime, updateTime, updater, tenantId, updaterId}`（**没有** `status`），
   * 库里 `status` 不变。
   *
   * 「`upsert` 与 `update` 落到同一个 `prepareUpdate`」是这一轮最贵的一条教训：
   * 两处缺陷（`null` 折叠、回包视图）都是「`update` 上修了、`upsert` 漏了」。
   */
  test('`{"status":null}` 不写那一列，且回包不含 status', async () => {
    const fixture = await openDatabase()
    try {
      const view = await fixture.write.upsertDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        status: null,
      })
      expect(await columnOf(fixture, 'status')).toBe(1)
      expect('status' in view).toBe(false)
    } finally {
      await fixture.dispose()
    }
  })

  /**
   * 同一份 draft 视图：`upsert` 已有行的回包键序与 `create` **逐字相同**。
   *
   * JVM 实测 `{"id":D,"status":2}` →
   * `id, createTime, updateTime, updater, status, tenantId, updaterId`。
   * 修前 TS 把 `status` 插在 `id` 后面（「摊平 scalars + 固定尾巴」），
   * 而且派生视图（`categoryIds` / `thingModels` …）整个缺失。
   */
  test('回包键序 = draft 视图的声明序', async () => {
    const fixture = await openDatabase()
    try {
      const view = await fixture.write.upsertDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        status: 2,
      })
      expect(Object.keys(view)).toEqual([
        'id', 'createTime', 'updateTime', 'updater', 'status', 'tenantId', 'updaterId',
      ])
    } finally {
      await fixture.dispose()
    }
  })
})
