/**
 * 设备 `displayConfig` 的 tagged 形状（`{"type":"2d"}` / `{"type":"3d"}`）。
 *
 * ## 为什么需要这一份
 *
 * 冻结 Kotlin 的 `IotDeviceDisplayConfigDeserializer` 在**反序列化时**就完成 tagged
 * 展开：`{"type":"2d",...}` 落库成 `{"twoDimensional":{...},"threeDimensional":null}`，
 * `type` 键不会留在 jsonb 里。TS 修前只把输入当普通 JSON 对象原样落库，读回时
 * 又把 `type` / `x` 当未知顶层键带出去，于是同一份请求体两侧给出两种形状。
 *
 * 本文的判据全部来自 `:48099` 真机实测（2026-12-08，冻结 JVM + `wt_imp_jvm`）：
 *
 * | 输入 | 落库 / 读回 |
 * | --- | --- |
 * | `{"type":"2d","x":1,"y":2,"width":3,"height":4}` | 两维复合对象，`threeDimensional: null` |
 * | `{"type":"3d","x":1,"z":3,"moduleName":"cab"}` | 三维复合对象，`twoDimensional: null` |
 * | `{"type":"  "}` | 复合分支，`type` 原样保留 |
 * | `{"type":"4d"}` | 400 `不支持的设备展示配置类型: 4d` |
 * | `{"twoDimensional":5}` | 400 `设备展示配置字段 twoDimensional 必须是 JSON 对象` |
 * | `{"type":"2d","x":"abc"}` | 400 `设备展示配置字段 x 必须是数字` |
 * | `{"type":"2d","x":"NaN"}` | 200；读回 `{"x":"NaN"}` |
 *
 * ## 为什么分三组
 *
 * 1. **纯函数**：输入 → 复合对象的展开规则，不含库；
 * 2. **写侧接线**：`readAssetBody()` 真的把展开后的文本放进 `values`，且 create /
 *    update 之后 `get` 回读一致（只测纯函数会漏掉「没接上」的那一类缺陷）；
 * 3. **读侧兜底**：库里已经有 tagged 文本（历史行 / 外部写入）时，`get` 与
 *    `graphNodeOf` 仍按 JVM 的形状输出。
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
import { receiveJsonBody } from '@zjarlin/platform-http/backend'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { displayConfigShapeOf } from '../service/display-config-shape.ts'
import {
  DEVICE_FIELDS,
  readAssetBody,
  type AssetBodyValues,
} from '../service/asset-body-rules.ts'
import { GrmAssetReadService, graphNodeOf, normalizeDisplayConfig } from '../service/grm-asset-read.ts'
import { GrmAssetWriteService } from '../service/grm-asset-write.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'

const DESCRIPTORS: readonly ModelDescriptor[] = IOT_DEVICE_ENTITIES.map(grmModelOf)

/** 只建本文件会写的三张表；`iot_device` 的列必须齐全（写侧按实体清单拼列）。 */
const SCHEMA: readonly string[] = [
  // 与 `device-write-wiring.test.ts` 的 DDL 同形：写侧按实体清单读/写这些列，
  // 漏一列就是 `no such column`，用例看起来跑了其实没跑。
  `CREATE TABLE iot_device (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP, update_time TIMESTAMP, updater TEXT,
    creator TEXT, name TEXT, deleted INTEGER NOT NULL DEFAULT 0, online_time TIMESTAMP,
    offline_time TIMESTAMP, active_time TIMESTAMP, keepalive_time INTEGER, latitude REAL,
    longitude REAL, device_key TEXT, serial_number TEXT, industry_type TEXT,
    node_type TEXT NOT NULL, product_id INTEGER, area_id INTEGER, address TEXT, config TEXT,
    video_url TEXT, image TEXT, rated_current REAL, status INTEGER NOT NULL,
    install_date TEXT, device_status TEXT, display_config TEXT, rule_plan_id INTEGER,
    topology_limit_current REAL, namespace TEXT, tenant_id INTEGER
  )`,
  `CREATE TABLE iot_product (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP, update_time TIMESTAMP, updater TEXT,
    creator TEXT, deleted INTEGER NOT NULL DEFAULT 0, remark TEXT, name TEXT, product_key TEXT,
    category_id INTEGER, manufacturer TEXT, model TEXT, icon TEXT, description TEXT,
    protocol_id INTEGER, data_format INTEGER, net_type INTEGER, auth_type INTEGER, config TEXT,
    state INTEGER, use_scenarios TEXT, image TEXT, namespace TEXT, node_type TEXT NOT NULL,
    tenant_id INTEGER
  )`,
  `CREATE TABLE iot_device_category (id INTEGER PRIMARY KEY, name TEXT, namespace TEXT NOT NULL, node_type TEXT NOT NULL)`,
  `CREATE TABLE device_category_mapping (
    device_id INTEGER NOT NULL, iot_device_category_do_id INTEGER NOT NULL,
    PRIMARY KEY (device_id, iot_device_category_do_id)
  )`,
  // 产品关联在 SQLite 夹具里是一张同名列的表（生产迁移里是视图）。
  `CREATE TABLE iot_device_product_link (device_id INTEGER NOT NULL, product_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_device_thing_model (device_id INTEGER NOT NULL, thing_model_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_device_protocol (device_id INTEGER NOT NULL, protocol_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_product_thing_model (product_id INTEGER NOT NULL, thing_model_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_product_protocol (product_id INTEGER NOT NULL, protocol_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_node (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, source_type TEXT, source_id INTEGER,
    tenant_id INTEGER, archived INTEGER
  )`,
  `CREATE TABLE iot_assembly_state (owner_id INTEGER PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 0)`,
]

const DEVICE_ID = '8120000000000000901'

async function openDatabase(): Promise<{
  readonly db: Db
  readonly read: GrmAssetReadService
  readonly write: GrmAssetWriteService
  readonly dispose: () => Promise<void>
}> {
  const raw = createMemoryDatabase().native
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-display-config-shape-tests', models)
  await db.ready()
  for (const statement of SCHEMA) await db.connection().query(statement)
  return {
    db,
    read: new GrmAssetReadService(db),
    write: new GrmAssetWriteService(db),
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

function contextOf(): HttpContext {
  return {
    request: new Request('http://127.0.0.1/'),
    headers: new Headers({ 'tenant-id': '2002', 'visit-tenant-id': '2002' }),
    principal: { userId: 1 },
  } as unknown as HttpContext
}

function bodyOf(json: string): Readonly<Record<string, unknown>> {
  return receiveJsonBody(json, 'application/json')
}

function read(fields: typeof DEVICE_FIELDS, body: Readonly<Record<string, unknown>>): AssetBodyValues {
  return readAssetBody(fields, body, {})
}

function expect400(run: () => unknown, contains?: string): void {
  let caught: unknown
  try {
    run()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeDefined()
  expect(isPlatformError(caught)).toBe(true)
  if (isPlatformError(caught)) {
    expect(caught.status).toBe(400)
    if (contains !== undefined) expect(caught.message).toContain(contains)
  }
}

/** 库里写一行只有 id 的种子设备，后续 update 走同一列。 */
async function seedDevice(db: Db): Promise<void> {
  await db.connection().query(
    `INSERT INTO iot_device (id, name, device_key, deleted, status, namespace, node_type, tenant_id,
       create_time)
     VALUES (?, '展示配置设备', 'display-shape', 0, 1, 'iot', 'DEVICE', 2002, '2026-12-08 12:00:00')`,
    [DEVICE_ID],
  )
  await db.connection().query(
    `INSERT INTO iot_node (kind, source_type, source_id, tenant_id, archived)
     VALUES ('DEVICE', 'iot_device', ?, 2002, 0)`,
    [DEVICE_ID],
  )
}

async function storedColumn(db: Db): Promise<unknown> {
  const result = await db.connection().query(
    `SELECT display_config AS value FROM iot_device WHERE id = ${DEVICE_ID}`,
  )
  return (result.rows[0] as Record<string, unknown>).value
}

describe('`displayConfigShapeOf()`：tagged → 复合对象', () => {
  test('`type:"2d"` 取自身四键，三维显式 null', () => {
    expect(displayConfigShapeOf({ type: '2d', x: 1, y: 2, width: 3, height: 4 })).toEqual({
      twoDimensional: { x: 1, y: 2, height: 4, width: 3 },
      threeDimensional: null,
    })
  })

  test('`type:"3d"` 取自身五键，二维显式 null', () => {
    expect(displayConfigShapeOf({
      type: '3d', x: 1, y: 2, z: 3, angle: 4, moduleName: 'cabinet',
    })).toEqual({
      twoDimensional: null,
      threeDimensional: { x: 1, y: 2, z: 3, angle: 4, moduleName: 'cabinet' },
    })
  })

  test('`type` 前后空白被 trim；大小写敏感', () => {
    expect(displayConfigShapeOf({ type: ' 2d ', x: 1 }).twoDimensional)
      .toEqual({ x: 1, y: null, height: null, width: null })
    expect400(() => displayConfigShapeOf({ type: '2D', x: 1 }), '不支持的设备展示配置类型: 2D')
  })

  test('空串 / 纯空白 `type` 走复合分支，`type` 原样保留', () => {
    expect(displayConfigShapeOf({ type: '  ', x: 9 })).toEqual({
      twoDimensional: null,
      threeDimensional: null,
      type: '  ',
      x: 9,
    })
  })

  test('`type:null` 走复合分支；数字 / 布尔 / 未知串 400', () => {
    expect(displayConfigShapeOf({ type: null, twoDimensional: { x: 1 } }).twoDimensional)
      .toEqual({ x: 1, y: null, height: null, width: null })
    expect400(() => displayConfigShapeOf({ type: 2 }), '不支持的设备展示配置类型: 2')
    expect400(() => displayConfigShapeOf({ type: true }), '不支持的设备展示配置类型: true')
    expect400(() => displayConfigShapeOf({ type: '4d' }), '不支持的设备展示配置类型: 4d')
    expect400(() => displayConfigShapeOf({ type: { a: 1 } }), '不支持的设备展示配置类型')
  })

  test('复合分支：两个已知键必须是对象或 null', () => {
    expect400(() => displayConfigShapeOf({ twoDimensional: 5 }), 'twoDimensional 必须是 JSON 对象')
    expect400(() => displayConfigShapeOf({ threeDimensional: [1] }), 'threeDimensional 必须是 JSON 对象')
    expect(displayConfigShapeOf({ twoDimensional: null, aaa: 1 })).toEqual({
      twoDimensional: null,
      threeDimensional: null,
      aaa: 1,
    })
  })

  test('坐标：字符串数字宽口径，空串 / null 折 null，非数字 400', () => {
    expect(displayConfigShapeOf({ type: '2d', x: '7.5', width: '', y: null }).twoDimensional)
      .toEqual({ x: 7.5, y: null, height: null, width: null })
    expect(displayConfigShapeOf({ type: '2d', x: '1d', y: '.5', width: '+1', height: '1e3' }).twoDimensional)
      .toEqual({ x: 1, y: 0.5, height: 1000, width: 1 })
    for (const bad of ['abc', '0x10', '1,5', '--1']) {
      expect400(() => displayConfigShapeOf({ type: '2d', x: bad }), 'x 必须是数字')
    }
    for (const bad of [true, [1], {}]) {
      expect400(() => displayConfigShapeOf({ type: '2d', x: bad }), 'x 必须是数字')
    }
  })

  test('非有限数写成读回时的字符串形状（不是 JSON.stringify 的 null）', () => {
    expect(displayConfigShapeOf({ type: '2d', x: 'NaN' }).twoDimensional)
      .toEqual({ x: 'NaN', y: null, height: null, width: null })
    expect(displayConfigShapeOf({ type: '3d', angle: 'Infinity' }).threeDimensional)
      .toEqual({ x: null, y: null, z: null, angle: 'Infinity', moduleName: null })
  })

  test('`moduleName` 只收字符串（空串合法）', () => {
    expect(displayConfigShapeOf({ type: '3d', moduleName: '' }).threeDimensional)
      .toEqual({ x: null, y: null, z: null, angle: null, moduleName: '' })
    expect400(() => displayConfigShapeOf({ type: '3d', moduleName: 5 }), 'moduleName 必须是字符串')
  })
})

describe('写侧接线：入库文本就是展开后的复合对象', () => {
  test('对象输入：`type:"2d"` 落成两维复合对象', () => {
    const body = bodyOf('{"displayConfig":{"type":"2d","x":1,"y":2,"width":3,"height":4}}')
    expect(read(DEVICE_FIELDS, body).values.displayConfig)
      .toBe('{"twoDimensional":{"x":1,"y":2,"height":4,"width":3},"threeDimensional":null}')
  })

  test('字符串输入：走同一条 tagged 解析', () => {
    const body = bodyOf('{"displayConfig":"{\\"type\\":\\"3d\\",\\"x\\":1,\\"z\\":3,\\"moduleName\\":\\"cab\\"}"}')
    expect(read(DEVICE_FIELDS, body).values.displayConfig)
      .toBe('{"twoDimensional":null,"threeDimensional":{"x":1,"y":null,"z":3,"angle":null,"moduleName":"cab"}}')
  })

  test('未知 `type` 在写侧就是 400，不会落库', () => {
    expect400(
      () => read(DEVICE_FIELDS, bodyOf('{"displayConfig":{"type":"4d","x":1}}')),
      '不支持的设备展示配置类型: 4d',
    )
  })

  test('create 之后 `get` 回读：形状与落库文本一致，`type` 不出现', async () => {
    const fixture = await openDatabase()
    try {
      const created = await fixture.write.createDevice(contextOf(), {
        name: 'tagged-2d',
        deviceKey: 'tagged-2d',
        displayConfig: { type: '2d', x: 1, y: 2, width: 3, height: 4 },
      })
      expect(created.displayConfig).toEqual({
        twoDimensional: { x: 1, y: 2, height: 4, width: 3 },
        threeDimensional: null,
      })
      const view = await fixture.read.deviceGet(String(created.id), null)
      expect(view?.displayConfig).toEqual({
        twoDimensional: { x: 1, y: 2, height: 4, width: 3 },
        threeDimensional: null,
      })
      const stored = await fixture.db.connection().query(
        `SELECT display_config AS value FROM iot_device WHERE id = ${String(created.id)}`,
      )
      // SQLite 的列是 TEXT：直接断言落库文本里没有 `type` 键。
      expect(String((stored.rows[0] as Record<string, unknown>).value)).not.toContain('"type"')
    } finally {
      await fixture.dispose()
    }
  })

  test('update 已有设备：`type:"3d"` 覆盖旧值，读回三维形状', async () => {
    const fixture = await openDatabase()
    try {
      await seedDevice(fixture.db)
      await fixture.write.updateDevice(contextOf(), {
        id: DEVICE_ID,
        displayConfig: { type: '3d', x: 1, z: 3, moduleName: 'cab' },
      })
      const view = await fixture.read.deviceGet(DEVICE_ID, null)
      expect(view?.displayConfig).toEqual({
        twoDimensional: null,
        threeDimensional: { x: 1, y: null, z: 3, angle: null, moduleName: 'cab' },
      })
      expect(JSON.parse(String(await storedColumn(fixture.db)))).toEqual({
        twoDimensional: null,
        threeDimensional: { x: 1, y: null, z: 3, angle: null, moduleName: 'cab' },
      })
    } finally {
      await fixture.dispose()
    }
  })
})

describe('读侧兜底：库里已有的 tagged 文本', () => {
  test('`normalizeDisplayConfig()` 把 tagged 文本折叠成复合形状', () => {
    const tagged = '{"type":"2d","x":1,"y":2,"width":3,"height":4}'
    expect(normalizeDisplayConfig(tagged)).toEqual({
      twoDimensional: { x: 1, y: 2, height: 4, width: 3 },
      threeDimensional: null,
    })
  })

  test('坏 tagged 值让这一列缺席，不让整个 `get` 失败', () => {
    expect(normalizeDisplayConfig('{"type":"4d","x":1}')).toBeUndefined()
  })

  test('历史 tagged 行经 `graphNodeOf` 出去也是复合形状', () => {
    const node = graphNodeOf({
      id: DEVICE_ID,
      nodeType: 'DEVICE',
      deleted: 0,
      config: '{"modbus":null,"s7":null}',
      displayConfig: '{"type":"3d","x":1,"moduleName":"cab"}',
    }, 'device')
    expect(node.displayConfig).toEqual({
      twoDimensional: null,
      threeDimensional: { x: 1, y: null, z: null, angle: null, moduleName: 'cab' },
    })
  })
})
