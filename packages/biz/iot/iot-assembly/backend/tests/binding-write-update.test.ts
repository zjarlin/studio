/**
 * `BindingWriteService.update` 的**「没提交的列沿用库里现值」**那一条判据。
 *
 * ## 这一组守的是什么（实测缺陷）
 *
 * `configuration` 在真库上是 `jsonb`。`pg` 驱动把它解析成 **JS 值**，而 sql.js
 * 那侧这一列是 TEXT、交回原文。改前写侧对「库里读回的那份」一律走
 * `String(value)`，于是 update 在 PG 上把 `"[object Object]"` 写进 `jsonb` 列：
 *
 * ```
 * POST /iot/thing-binding/create {"ownerNodeId":…}         → 200
 * PUT  /iot/thing-binding/update {"id":…,"ownerNodeId":…}  → 500
 *   error: invalid input syntax for type json   code 22P02
 *   detail: "Token \"object\" is invalid."
 * ```
 *
 * 两条绑定表都中招。**sql.js 上永远绿** —— 那是 TEXT 列，写回 `[object Object]`
 * 不报错，只是静默把配置写坏。所以判据必须两种形态都钉住：
 *
 * | 形态 | 来源 | 期望 |
 * | --- | --- | --- |
 * | 字符串原文 | sql.js（TEXT） | 原样写回 |
 * | 已解析的 JS 值 | PG（`jsonb`） | `JSON.stringify()` 后写回 |
 *
 * 第二条在 sql.js 上**造不出来**（同一列拿不到对象），所以第二组用例拿真 PG 跑，
 * 由 `GRM_PG_TEST_URL` 控制：不设就不跑，CI 上没有 PG 也不会红。
 */
import initSqlJs from 'sql.js'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/grm-db/backend'
import { BindingWriteService } from '../service/binding-write-service.ts'
import { IOT_ASSEMBLY_ENTITIES } from '../entities.ts'
import { IOT_DEVICE_ENTITIES } from '../../../iot-device/backend/entities.ts'

const DESCRIPTORS: readonly ModelDescriptor[] = [
  ...IOT_ASSEMBLY_ENTITIES.map(grmModelOf),
  ...IOT_DEVICE_ENTITIES.map(grmModelOf),
]

/** PG 最终态的两张绑定表（列形状照 `\d iot_{driver,thing}_binding`）。 */
const SCHEMA: readonly string[] = [
  `CREATE TABLE iot_driver_binding (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater INTEGER, creator INTEGER, tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 1,
    owner_node_id INTEGER NOT NULL, capability_key TEXT, capability_version TEXT,
    configuration TEXT NOT NULL
  )`,
  `CREATE TABLE iot_thing_binding (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater INTEGER, creator INTEGER, tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 1,
    owner_node_id INTEGER NOT NULL, thing_model_id INTEGER NOT NULL, connection_binding_id INTEGER,
    capability_key TEXT, capability_version TEXT, configuration TEXT NOT NULL
  )`,
  `CREATE TABLE iot_thing_model (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater INTEGER, creator INTEGER, name TEXT, deleted INTEGER NOT NULL,
    description TEXT, identifier TEXT NOT NULL, type TEXT NOT NULL, access_mode TEXT,
    data_type TEXT, unit TEXT, event_spec TEXT, service_spec TEXT, property_spec TEXT, protocol_spec TEXT
  )`,
]

interface Fixture {
  readonly db: Db
  readonly service: BindingWriteService
  dispose(): Promise<void>
}

let fixture: Fixture | undefined

beforeAll(async () => {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'sqljs',
    options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-assembly-binding-write-tests', models)
  await db.ready()
  // sql.js 的 `prepare()` 只跑第一条语句，其余静默丢弃 —— 必须逐条执行。
  for (const statement of SCHEMA) await db.connection().query(statement)
  raw.run(`INSERT INTO iot_thing_model(id, create_time, deleted, identifier, type)
           VALUES (770001, '2026-11-01 00:00:00', 0, 'probe', 'PROPERTY')`)
  fixture = { db, service: new BindingWriteService(db), dispose: async () => { await fiber.dispose() } }
})

afterAll(async () => {
  await fixture?.dispose()
})

/**
 * 读回某一行的 `configuration`。
 *
 * `connection().query()` 返回的是 `{ rows, rowCount }`（不是行数组，也不是 sql.js
 * `exec()` 的 `[{columns, values}]`）—— 第一版这里写成 `query(...)[0]`，于是三种
 * 方言上都是 `row[0]` 取到 `undefined`，三条用例齐红。返回类型也一并钉住：sql.js
 * 交回**原文**（TEXT 列），PG 交回**解析好的 JS 值**（`jsonb`），这一处分叉正是
 * 本组用例要守的东西，所以先断言「行确实在」再交出去。
 */
async function configurationOf(target: Fixture, table: string, id: unknown): Promise<unknown> {
  const result = await target.db.connection().query<{ configuration: unknown }>(
    `select configuration from ${table} where id = '${String(id)}'`,
  )
  expect(result.rowCount).toBe(1)
  return result.rows[0]!.configuration
}

describe('update：没提交的 configuration 沿用库里现值（sql.js / TEXT 列）', () => {
  test('thing-binding：只提交 ownerNodeId，configuration 原样保留', async () => {
    const created = await fixture!.service.create('thing', {
      ownerNodeId: '9001', thingModelId: '770001', configuration: { x: 1 },
    }, 2002)
    await fixture!.service.update('thing', { id: created.id, ownerNodeId: '9001' }, 2002)
    expect(await configurationOf(fixture!, 'iot_thing_binding', created.id)).toBe('{"x":1}')
  })

  test('driver-binding：同上', async () => {
    const created = await fixture!.service.create('connection', {
      ownerNodeId: '9002', configuration: { transport: 'POLLING' },
    }, 2002)
    await fixture!.service.update('connection', { id: created.id, ownerNodeId: '9002' }, 2002)
    expect(await configurationOf(fixture!, 'iot_driver_binding', created.id)).toBe('{"transport":"POLLING"}')
  })

  test('提交了新 configuration ⇒ 用新的（「沿用」只在没提交时）', async () => {
    const created = await fixture!.service.create('connection', {
      ownerNodeId: '9003', configuration: { old: true },
    }, 2002)
    await fixture!.service.update('connection', {
      id: created.id, ownerNodeId: '9003', configuration: { next: 1 },
    }, 2002)
    expect(await configurationOf(fixture!, 'iot_driver_binding', created.id)).toBe('{"next":1}')
  })
})

/**
 * 不依赖任何方言：**直接把「库里读回的那份是 JS 值」这一形态喂给 update**。
 *
 * 上面 sql.js 那组只覆盖到「读回是字符串」，而改前的 `textOrNull()` 对字符串
 * 本来就走原文 —— 所以那组在改前**也是绿的**（已实测回退一遍确认）。真正炸的是
 * 另一种形态：`pg` 把 `jsonb` 解析成对象后，`textOrNull()` 走 `String(value)`
 * 得到字面量 `"[object Object]"`。
 *
 * 这里用一个只实现 `queriesIn` / `updatesIn` / `transaction` 三件事的假连接，
 * 把「读回是对象」直接交给服务 —— 于是这条判据在**任何**机器上都能跑，
 * 不需要 PG、不需要 sql.js，也不会因为 CI 上没有 PG 而静默跳过。
 */
describe('update：库里读回的是已解析的 JS 值（假连接，无方言依赖）', () => {
  interface Captured {
    readonly fields: Record<string, unknown> | undefined
  }

  function harnessOf(columnValue: unknown): { db: unknown; captured: Captured } {
    const captured: { fields?: Record<string, unknown> } = {}
    const db = {
      transaction: async <T>(fn: (session: unknown) => Promise<T>): Promise<T> => fn({}),
      queriesIn: (_session: unknown, _entity: string, _properties: readonly string[]) => ({
        list: async () => [{
          id: '900001', tenantId: 2002, status: 1, ownerNodeId: '9101',
          capabilityKey: null, capabilityVersion: null,
          thingModelId: '770001', connectionBindingId: null,
          configuration: columnValue,
        }],
      }),
      updatesIn: (_session: unknown, _entity: string) => ({
        where: (_key: unknown) => ({
          set: async (fields: Record<string, unknown>) => { captured.fields = fields },
        }),
      }),
    }
    return { db, captured: captured as Captured }
  }

  test('jsonb 读回的对象 ⇒ 写回合法 JSON 原文，不是 "[object Object]"', async () => {
    const { db, captured } = harnessOf({ x: 1 })
    const service = new BindingWriteService(db as never)
    await service.update('thing', { id: '900001' }, 2002)
    // 改前这里拿到的是 `'[object Object]'` —— 写进 jsonb 列就是 22P02。
    expect(captured.fields?.configuration).toBe('{"x":1}')
  })

  test('jsonb 读回的数组 / 标量 ⇒ 同样 JSON.stringify（不折叠成 {}）', async () => {
    const arrayCase = harnessOf([1, 2])
    await new BindingWriteService(arrayCase.db as never).update('thing', { id: '900001' }, 2002)
    expect(arrayCase.captured.fields?.configuration).toBe('[1,2]')

    const scalarCase = harnessOf('zz')
    await new BindingWriteService(scalarCase.db as never).update('thing', { id: '900001' }, 2002)
    // 字符串原文（sql.js 形态）原样写回，不能二次 stringify 成 `"\"zz\""`。
    expect(scalarCase.captured.fields?.configuration).toBe('zz')
  })

  test('读回是 null / 空串 ⇒ {}（列 NOT NULL，不能写 null）', async () => {
    for (const value of [null, undefined, '']) {
      const { db, captured } = harnessOf(value)
      await new BindingWriteService(db as never).update('thing', { id: '900001' }, 2002)
      expect(captured.fields?.configuration).toBe('{}')
    }
  })
})

/**
 * PG 那半边：拿**真的 `jsonb` 列**跑同一条路径。
 *
 * ## 为什么要真 PG，而且必须自己建表
 *
 * 假连接那组已经钉住了「读回是 JS 值」的**分支选择**，但它证明不了 `pg` 驱动真的
 * 把 `jsonb` 解析成对象 —— 那是本缺陷的前提。反过来，光有 sql.js 也证明不了：
 * 那列是 TEXT，读回永远是字符串，`textOrNull()` 恰好是对的。
 *
 * 夹具**自建**表而不是依赖库里已有的表：迁移链跑到哪一步因环境而异，
 * 早先这组假定「库里有 iot_*_binding」于是 `beforeAll` 一建连接就撞 42P01，
 * 而 `bun test` 的报错位置在夹具、看着像用例写错了。表名一律 `probe_` 前缀，
 * 且库名必须带 `probe` / `test` —— 防止有人把 `GRM_PG_TEST_URL` 指向真库后
 * 这里的 `DROP TABLE` 把业务表删掉。
 */
const PG_URL = process.env.GRM_PG_TEST_URL
const pgTest = PG_URL === undefined ? test.skip : test

/** 真库的列形状，只有类型说真话：`configuration` 是 `jsonb`（不是 TEXT）。 */
const PG_SCHEMA: readonly string[] = [
  'DROP TABLE IF EXISTS iot_thing_binding',
  'DROP TABLE IF EXISTS iot_driver_binding',
  `CREATE TABLE iot_driver_binding (
    id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater BIGINT, creator BIGINT, tenant_id BIGINT,
    deleted INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 1,
    owner_node_id BIGINT NOT NULL, capability_key TEXT, capability_version TEXT,
    configuration JSONB NOT NULL
  )`,
  `CREATE TABLE iot_thing_binding (
    id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater BIGINT, creator BIGINT, tenant_id BIGINT,
    deleted INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 1,
    owner_node_id BIGINT NOT NULL, thing_model_id BIGINT NOT NULL, connection_binding_id BIGINT,
    capability_key TEXT, capability_version TEXT,
    configuration JSONB NOT NULL
  )`,
]

/** 探针用的两张表（服务按描述符写的就是这两个真名，不能换前缀）。 */
const PG_TABLES: readonly string[] = ['iot_thing_binding', 'iot_driver_binding']

/**
 * 库名护栏：`GRM_PG_TEST_URL` 指错库时这里会 `DROP TABLE`，必须在**建立连接之前**拦住。
 *
 * 表名用真名（服务按描述符拼的就是 `iot_thing_binding`），所以护栏是唯一的边界：
 * 库名必须带 `probe` / `test`，因此「指向真库」在握手阶段就被拒掉，而不是等
 * `DROP TABLE` 执行完才发现。
 */
function assertProbeDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, '')
  if (!/probe|test/i.test(name)) {
    throw new Error(
      `GRM_PG_TEST_URL 指向的库名是 "${name}"，不含 probe / test。`
      + ' 这一组会 DROP TABLE（探针库里的 probe_ 前缀表），'
      + '指到真库上就是删业务表 —— 请改指到一个专用探针库。',
    )
  }
}

describe('update：jsonb 列读回的是 JS 值（真 PG）', () => {
  let pg: Fixture | undefined
  beforeAll(async () => {
    if (PG_URL === undefined) return
    assertProbeDatabase(PG_URL)
    const root = new Context()
    const fiber: Fiber = await root.plugin(Db, {
      driver: 'postgres',
      options: { url: PG_URL, max: 2, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
    } as never)
    const { postgresDriver } = await import('@zjarlin/grm-db/postgres')
    const db = root.grmDb
    db.useDriver(postgresDriver)
    const { models } = splitModelsOfDescriptors(DESCRIPTORS)
    db.registerModels('probe-binding-update-tests', models)
    await db.ready()
    for (const statement of PG_SCHEMA) await db.connection().query(statement)
    pg = { db, service: new BindingWriteService(db), dispose: async () => { await fiber.dispose() } }
  })
  afterAll(async () => {
    if (pg !== undefined) {
      for (const table of PG_TABLES) {
        await pg.db.connection().query(`DROP TABLE IF EXISTS ${table}`)
      }
    }
    await pg?.dispose()
  })

  pgTest('thing-binding：jsonb 读回是对象，写回去必须是合法 JSON（22P02 回归）', async () => {
    const created = await pg!.service.create('thing', {
      ownerNodeId: '9101', thingModelId: '962000003001', configuration: { x: 1 },
    }, 2002)
    // 改前这一行抛 `invalid input syntax for type json`（code 22P02）。
    await pg!.service.update('thing', { id: created.id, ownerNodeId: '9101' }, 2002)
    // PG 交回的是**解析好的对象**；键值必须原样（`[object Object]` 或 `"{}"` 都算红）。
    expect(await configurationOf(pg!, 'iot_thing_binding', created.id)).toEqual({ x: 1 })
  })

  pgTest('driver-binding：同上', async () => {
    const created = await pg!.service.create('connection', {
      ownerNodeId: '9102', configuration: { transport: 'POLLING' },
    }, 2002)
    await pg!.service.update('connection', { id: created.id, ownerNodeId: '9102' }, 2002)
    expect(await configurationOf(pg!, 'iot_driver_binding', created.id)).toEqual({ transport: 'POLLING' })
  })
})
