/**
 * `BindingPageService` 的**响应形状**守卫（真 sql.js + 真模型端口）。
 *
 * ## 这一组用例守的是什么
 *
 * `GET /iot/driver-binding/page` 与 `GET /iot/thing-binding/page` 是协议接入面板的
 * 首屏两条读。它们的响应形状有四处**不报错但读错数据**的陷阱，全部实测过
 * （JVM `:48095` + 库 `wt_user_probe`，见台账第二十四轮）：
 *
 * | 陷阱 | 症状 | 这一组怎么钉住 |
 * | --- | --- | --- |
 * | 投影漏键 | 整键缺席（`ownerNodeId` 漏了 ⇒ 绑定挂不回装配树） | 键集断言 |
 * | `jsonOf()` 吞标量 | `configuration: "zz"` 变 `{}`（**把数据读错**） | 标量 / 数组 / 对象三形状 |
 * | `timestamp` 走 `String()` | `Mon Nov 30 2026 …` 而不是 `yyyy-MM-dd HH:mm:ss` | 时间格式 |
 * | 关联目标被逻辑删除 | 该给 `thingModelId: null` 却给了原 id（把不可见外键当可见） | `deleted` 三值 |
 *
 * 每一条都在真 sql.js 上跑：`jsonb` 在那边是 TEXT（原文），与 PG 交 `Date` / JS 值
 * 的路径不同，只跑一种方言会漏掉另一半（`jsonOf()` 的 `typeof value !== 'string'`
 * 分支就是只在 PG 上走的那一半）。
 *
 * ## 为什么不断言「有没有发第二条 SQL」
 *
 * 关联的取法（一趟 `in (…)` vs 逐行）是性能取向，不是协议；协议只关心响应。
 * 钉住语句条数会让「以后改成一次批量」变成改用例，而它本来不该被看见。
 */
import { createMemoryDatabase, type MemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import { BindingPageService } from '../service/binding-page-service.ts'
import { IOT_ASSEMBLY_ENTITIES } from '../assembly-entities.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'

/**
 * 描述符：本包 15 张 + `iot-device` 的全部。
 *
 * 后者不只是为了 `iot_thing_model`（嵌套关联）—— `thingBinding` 的读路径本身不碰
 * `iot_device`，但装配层的注册清单是「本包 ∪ 设备包」一起来的，用例照同一份来才
 * 能证明「模型名在装配后互相可见」。
 */
const DESCRIPTORS: readonly ModelDescriptor[] = [
  ...IOT_ASSEMBLY_ENTITIES.map(grmModelOf),
  ...IOT_DEVICE_ENTITIES.map(grmModelOf),
]

/**
 * 只建本组用例读到的两张表 + 物模型表。
 *
 * 列形状照 PG 的最终态（`\d iot_thing_binding` / `\d iot_thing_model`）：
 * `configuration` 是 TEXT（sql.js 侧对应 PG 的 jsonb，两种方言都交原文）、
 * `create_time` 是 TIMESTAMP（sql.js 里是 TEXT，PG 里 `pg` 解析成 `Date`）。
 */
const SCHEMA: readonly string[] = [
  `CREATE TABLE iot_driver_binding (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP NOT NULL,
    update_time TIMESTAMP,
    updater INTEGER,
    creator INTEGER,
    tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0,
    status INTEGER NOT NULL DEFAULT 1,
    owner_node_id INTEGER NOT NULL,
    capability_key TEXT,
    capability_version TEXT,
    configuration TEXT NOT NULL
  )`,
  `CREATE TABLE iot_thing_binding (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP NOT NULL,
    update_time TIMESTAMP,
    updater INTEGER,
    creator INTEGER,
    tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0,
    status INTEGER NOT NULL DEFAULT 1,
    owner_node_id INTEGER NOT NULL,
    thing_model_id INTEGER NOT NULL,
    connection_binding_id INTEGER,
    capability_key TEXT,
    capability_version TEXT,
    configuration TEXT NOT NULL
  )`,
  `CREATE TABLE iot_thing_model (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP NOT NULL,
    update_time TIMESTAMP,
    updater INTEGER,
    creator INTEGER,
    name TEXT,
    deleted INTEGER NOT NULL,
    description TEXT,
    identifier TEXT NOT NULL,
    type TEXT NOT NULL,
    access_mode TEXT,
    data_type TEXT,
    unit TEXT,
    event_spec TEXT,
    service_spec TEXT,
    property_spec TEXT,
    protocol_spec TEXT
  )`,
]

/** 一行绑定的 ids：故意用 19 位雪花值，验证「编号不走 JS number」。 */
const DRIVER_A = '8990000000000000301'
const DRIVER_B = '8990000000000000302'
const THING = '8810000000000000046'
const THING_ORPHAN = '8810000000000000047'
const MODEL = '8810000000000000041'
const MODEL_DELETED = '8810000000000000042'

interface Fixture {
  readonly raw: MemoryDatabase
  readonly db: Db
  readonly service: BindingPageService
  dispose(): Promise<void>
}

let fixture: Fixture | undefined

function insert(table: string, values: Readonly<Record<string, unknown>>): void {
  const columns = Object.keys(values)
  const placeholders = columns.map(() => '?').join(',')
  fixture!.raw.run(
    `INSERT INTO ${table}(${columns.join(',')}) VALUES (${placeholders})`,
    columns.map((column) => values[column] as never),
  )
}

beforeAll(async () => {
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: raw.native, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-assembly-binding-page-tests', models)
  await db.ready()
  // sql.js 的 `prepare()` 只跑串里第一条语句，其余静默丢弃 —— 必须逐条执行。
  for (const statement of SCHEMA) await db.connection().query(statement)
  fixture = { raw, db, service: new BindingPageService(db), dispose: async () => { await fiber.dispose() } }

  // 驱动绑定三行：一行全列有值、一行 `update_time` 为 NULL（键必须缺席）、
  // 一行 `configuration` 是**标量**（修复前被折叠成 `{}`）。
  insert('iot_driver_binding', {
    id: DRIVER_A, create_time: '2026-11-30 06:58:23.485896',
    update_time: '2026-11-30 06:58:23.485896', tenant_id: 2002, deleted: 0, status: 1,
    owner_node_id: 5, capability_key: 'ck', capability_version: 'cv',
    configuration: '{"a":1}',
  })
  insert('iot_driver_binding', {
    id: DRIVER_B, create_time: '2026-11-30 07:11:49.07076',
    update_time: null, tenant_id: 2002, deleted: 0, status: 1,
    owner_node_id: 6, capability_key: null, capability_version: null,
    configuration: '"zz"',
  })

  // 物模型两行：一行可见、一行 `deleted = 1`（关联目标不可见）。
  insert('iot_thing_model', {
    id: MODEL, create_time: '2026-11-29 21:07:36', deleted: 0,
    access_mode: 'R', data_type: 'INT', description: 'zzTmDesc', identifier: 'zzTmId',
    name: 'zzTmName', type: 'PROPERTY', unit: 'C',
    protocol_spec: '{"s7":{"byteOffset":0}}', event_spec: '{}',
    service_spec: '{"value":1,"extra":2}', property_spec: '{}',
  })
  insert('iot_thing_model', {
    id: MODEL_DELETED, create_time: '2026-11-29 21:07:37', deleted: 1,
    identifier: 'gone', name: 'gone', type: 'PROPERTY',
  })

  // 点位绑定三行：
  // - `THING` 指向可见物模型（`thingModel` 对象 + id）；
  // - `THING_ORPHAN` 指向**被逻辑删除**的物模型（`thingModel` 缺席、`thingModelId` 是 null）；
  // - 第三行 `tenant_id = 3000`（别的租户，按 2002 读时应不可见）。
  insert('iot_thing_binding', {
    id: THING, create_time: '2026-11-29 21:07:36', tenant_id: 2002, deleted: 0, status: 1,
    owner_node_id: '2126663081984217088', thing_model_id: MODEL,
    connection_binding_id: DRIVER_A, capability_key: 'zzCap', configuration: '{"x":1}',
  })
  insert('iot_thing_binding', {
    id: THING_ORPHAN, create_time: '2026-11-29 21:07:37', tenant_id: 2002, deleted: 0, status: 1,
    owner_node_id: '2126663081984217088', thing_model_id: MODEL_DELETED,
    connection_binding_id: null, capability_key: null, configuration: '[]',
  })
  insert('iot_thing_binding', {
    id: '8810000000000000048', create_time: '2026-11-29 21:07:38', tenant_id: 3000, deleted: 0,
    status: 1, owner_node_id: 100, thing_model_id: MODEL,
    configuration: '{"other":true}',
  })
})

afterAll(async () => {
  await fixture?.dispose()
})

describe('driver-binding 分页（真 sql.js）', () => {
  test('键集与键序：JVM 实测的 9 个键，一个不多一个不少', async () => {
    const page = await fixture!.service.driverPage({ pageNo: 1, pageSize: 20 }, '2002')
    // 按 `id DESC`：B 在 A 前面。
    expect(page.total).toBe('2')
    expect(page.list.map((row) => Object.keys(row))).toEqual([
      // `update_time` / `capabilityKey` / `capabilityVersion` 为 NULL ⇒ 整键缺席。
      ['id', 'createTime', 'tenantId', 'status', 'ownerNodeId', 'configuration'],
      [
        'id', 'createTime', 'updateTime', 'tenantId', 'status', 'ownerNodeId',
        'capabilityKey', 'capabilityVersion', 'configuration',
      ],
    ])
  })

  test('编号列是十进制字符串（19 位雪花号不经 JS number）', async () => {
    const page = await fixture!.service.driverPage({ pageNo: 1, pageSize: 20 }, '2002')
    expect(page.list.map((row) => row.id)).toEqual([DRIVER_B, DRIVER_A])
    expect(page.list[1]!.ownerNodeId).toBe('5')
  })

  test('时间截到秒：库里的微秒不出现，也不是 Date 的 toString()', async () => {
    const page = await fixture!.service.driverPage({ pageNo: 1, pageSize: 20 }, '2002')
    // 库里是 `07:11:49.07076`，响应里只有秒。
    expect(page.list[0]!.createTime).toBe('2026-11-30 07:11:49')
    expect(page.list[1]!.createTime).toBe('2026-11-30 06:58:23')
    expect(page.list[1]!.updateTime).toBe('2026-11-30 06:58:23')
  })

  test('configuration 标量原样透传，不折叠成 {}', async () => {
    const page = await fixture!.service.driverPage({ pageNo: 1, pageSize: 20 }, '2002')
    // 修复前这里两条都是 `{}`：`"zz"` 被当成「非对象」丢掉，`{}` 与「没有配置」
    // 在前端不可分辨，而它们其实是**有值但形状不同**。
    expect(page.list[0]!.configuration).toBe('zz')
    expect(page.list[1]!.configuration).toEqual({ a: 1 })
  })

  test('租户过滤：别的租户的行不出现，但 total 是同一份判据', async () => {
    const all = await fixture!.service.driverPage({ pageNo: 1, pageSize: 20 }, null)
    const mine = await fixture!.service.driverPage({ pageNo: 1, pageSize: 20 }, '2002')
    // 两行都是 2002，所以条数相同 —— 这条钉的是「不给租户时也不漏行」。
    expect(all.total).toBe('2')
    expect(mine.total).toBe('2')
  })
})

describe('thing-binding 分页（真 sql.js）', () => {
  test('键集与键序：关联对象排在它的 id 视图之前，connectionBindingId 在 ownerNodeId 之后', async () => {
    const page = await fixture!.service.thingPage({ pageNo: 1, pageSize: 20 }, '2002')
    expect(page.total).toBe('2')
    const withModel = page.list.find((row) => row.id === THING)!
    expect(Object.keys(withModel)).toEqual([
      'id', 'createTime', 'tenantId', 'status', 'ownerNodeId',
      // `connectionBindingId` 在 `ownerNodeId` **之后**、`capabilityKey` 之前。
      'connectionBindingId', 'capabilityKey', 'configuration',
      // 关联对象 → 它的 id 视图。
      'thingModel', 'thingModelId',
    ])
  })

  test('嵌套 thingModel 与 /iot/thing-model/get 逐字段相同（四个 *Spec 各自归一）', async () => {
    const page = await fixture!.service.thingPage({ pageNo: 1, pageSize: 20 }, '2002')
    const model = page.list.find((row) => row.id === THING)!.thingModel as Record<string, unknown>
    expect(Object.keys(model)).toEqual([
      'id', 'createTime', 'accessMode', 'dataType', 'description', 'identifier',
      'name', 'type', 'unit',
      // `protocolSpec`：两个子键**恒在**，`s7` 的四个子键也恒在（库里只给了
      // `byteOffset`，其余三个补 `null`）。原样透传会少三个键。
      'protocolSpec', 'eventSpec', 'serviceSpec', 'propertySpec',
    ])
    expect(model.protocolSpec).toEqual({
      modbus: null,
      s7: { area: null, areaNumber: null, byteOffset: 0, bitOffset: null },
    })
    // `eventSpec` / `propertySpec` 的 DTO 没有可序列化字段 → 列非空就给 `{}`。
    expect(model.eventSpec).toEqual({})
    expect(model.propertySpec).toEqual({})
    // `serviceSpec` 只留 `value`（库里那个 `extra` 被丢掉）。
    expect(model.serviceSpec).toEqual({ value: 1 })
  })

  test('关联目标被逻辑删除：thingModel 缺席，thingModelId 是 null（键仍在）', async () => {
    const page = await fixture!.service.thingPage({ pageNo: 1, pageSize: 20 }, '2002')
    const orphan = page.list.find((row) => row.id === THING_ORPHAN)!
    expect('thingModel' in orphan).toBe(false)
    // 关键：不是原 id。交原 id 等于「把一条不可见的外键当成可见」——
    // 前端拿它去 `/iot/thing-model/get` 会 404，而「绑到了已删除的物模型上」
    // 这个状态在页面上就看不出来了。
    expect(orphan.thingModelId).toBeNull()
    // `connectionBindingId` 为 NULL ⇒ 整键缺席（与 `thingModelId` 的 null 不同）。
    expect('connectionBindingId' in orphan).toBe(false)
  })

  test('configuration 是数组时原样透传（不折叠、不摊平）', async () => {
    const page = await fixture!.service.thingPage({ pageNo: 1, pageSize: 20 }, '2002')
    expect(page.list.find((row) => row.id === THING_ORPHAN)!.configuration).toEqual([])
  })

  test('租户过滤：别的租户的绑定不出现', async () => {
    const page = await fixture!.service.thingPage({ pageNo: 1, pageSize: 20 }, '2002')
    expect(page.list.map((row) => row.id)).not.toContain('8810000000000000048')
    expect(page.total).toBe('2')
    const everything = await fixture!.service.thingPage({ pageNo: 1, pageSize: 20 }, null)
    expect(everything.total).toBe('3')
  })
})
