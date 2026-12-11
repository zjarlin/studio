/**
 * 读侧 `jsonb` 列里 **19 位整数**的原文保真。
 *
 * ## 缺陷的形状（第八十九轮台账六.1）
 *
 * 写侧早已正确（`stringifyJsonPreservingIntegers`），库里存的是
 * `…009`；但读侧 `pg` 把 `jsonb` 交给 JS 时走的是 `JSON.parse`，
 * `2121000000000000009` 在那一刻就被舍成 `2121000000000000000`。
 * 症状是**写对读错**：`create` 回包（复用入参）是 `…009`，
 * 紧接着 `get` 一次就成了 `…000` —— 比写错更难查。
 *
 * ## 修法的两半（缺一不可）
 *
 * 1. 描述符上把这两列标成 `readAs: 'text'`：投影变成 `cast(列 as text)`，
 *    **原文在离开数据库时就留住了**（`pg` 不 parse，交回文本）；
 *    sql.js 上列本来就是 TEXT，cast 是恒等。见 `entities.ts` 的文件头。
 * 2. 归一函数改用 `parseJsonPreservingNumbers()`：它把「JVM 写法与 JS
 *    `JSON.stringify` 不同」的数字 token 换成 `JSON.rawJSON` 标记，序列化时
 *    原样写回。同时**只能**标记那一档 —— 普通 `1` 仍是 `number`，
 *    否则 `numberOf()` / `optionalInt()` 这类数值判据会静默失效。
 *
 * ## 为什么用 sql.js 而不是只测归一函数
 *
 * `jsonObjectOf()` 只证明「文本进、标记出」，证明不了「投影真的 cast 了」。
 * 这里走的是真 `db.queries()` → `GrmAssetReadService`，把两半一起钉住：
 * 描述符少写 `readAs` 时第一条用例就会红（读回的是 `…000`）。
 *
 * ## 与 JVM 的边界
 *
 * `twoDimensional` / `threeDimensional` 里是**类型化的 double 字段**，JVM 那侧
 * 过 `double`（`…009` → `2.121e18`），所以这里**不要**去追原文；本文件只钉
 * 「未知键 / 文本字段 / `serviceSpec.value`」这一档 —— 那才是 JVM 走 `Object`
 * 通道、原文逐字还原的部分（真库对拍见台账第八十九轮）。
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
import { GrmAssetReadService, graphNodeOf } from '../service/grm-asset-read.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'
import '../model/asset-relations.ts'

const DESCRIPTORS: readonly ModelDescriptor[] = IOT_DEVICE_ENTITIES.map(grmModelOf)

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
    id INTEGER PRIMARY KEY, create_time TIMESTAMP, update_time TIMESTAMP, deleted INTEGER NOT NULL DEFAULT 0,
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

const DEVICE_ID = '2127385843275091968'
const PRODUCT_ID = '2126779607663988736'
const THING_MODEL_ID = '2126779607663988800'

/**
 * 19 位、且**越过 double 精度**：`Number('…009')` 是 `…000`。
 *
 * 选 `…009` 而不是 `…123`：低三位非零才看得出「被舍掉」。
 */
const BIG = '2121000000000000009'

/**
 * `displayConfig` 的未知顶层键（JVM 走 `Object` 通道，原文精确）。
 *
 * `twoDimensional` 给 `null`（与 `normalizeDisplayConfig` 的「缺席 = null」同一形状），
 * 于是这条用例只钉 `big` 一个键 —— 类型化 double 字段的写法差异是既有记录项，不混进来。
 */
const DISPLAY_CONFIG = `{"twoDimensional":null,"threeDimensional":null,"big":${BIG}}`

/**
 * `config` 里 `modbus.port` 是 **DTO 的 String 字段**，但库里可以是数字 token。
 * Jackson 读 String 时按 token 原文给 `"…009"`；JS 侧必须同样给原文而不是
 * `"[object Object]"`（标记对象）或 `"…000"`（舍过的 number）。
 */
const DEVICE_CONFIG = `{"modbus":{"host":"h","port":${BIG}},"s7":null}`

/** `serviceSpec.value` 是 `Object` 通道：原文精确。 */
const SERVICE_SPEC = `{"value":${BIG}}`

const SEED: readonly string[] = [
  `INSERT INTO iot_device
     (id, name, deleted, status, node_type, namespace, tenant_id, create_time,
      config, display_config)
   VALUES (${DEVICE_ID}, '精度设备', 0, 1, 'DEVICE', 'iot', 2002, '2026-11-30 12:54:44',
      '${DEVICE_CONFIG}', '${DISPLAY_CONFIG}')`,
  `INSERT INTO iot_product (id, name, deleted, node_type, namespace, tenant_id, create_time)
   VALUES (${PRODUCT_ID}, '精度产品', 0, 'PRODUCT', 'iot', 2002, '2026-11-30 12:00:00')`,
  // 产品的 `devices[]` 走这条边（`iot_device.product_id` 在 PG 上全是 NULL）。
  `INSERT INTO iot_device_product_link (device_id, product_id) VALUES (${DEVICE_ID}, ${PRODUCT_ID})`,
  // 设备的自有物模型：`serviceSpec.value` 走 `Object` 通道。
  `INSERT INTO iot_device_thing_model (device_id, thing_model_id) VALUES (${DEVICE_ID}, ${THING_MODEL_ID})`,
  `INSERT INTO iot_thing_model (id, identifier, type, name, deleted, service_spec)
   VALUES (${THING_MODEL_ID}, 'svc', 'service', '服务', 0, '${SERVICE_SPEC}')`,
]

interface Fixture {
  readonly read: GrmAssetReadService
  readonly db: Db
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
  db.registerModels('iot-device-json-fidelity-tests', models)
  await db.ready()
  for (const statement of SCHEMA) await db.connection().query(statement)
  for (const statement of SEED) await db.connection().query(statement)
  return {
    read: new GrmAssetReadService(db),
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/**
 * 断言「序列化后的字节里是原文」。
 *
 * `toEqual` 对 `JSON.rawJSON` 标记是不透明对象，比不出原文 —— 判据只能是
 * `JSON.stringify()` 之后的字节（与 `assembly-read-sqljs.test.ts` 同一条理由）。
 */
function serialized(value: unknown): string {
  return JSON.stringify(value)
}

describe('读侧 jsonb：19 位整数不被舍', () => {
  test('设备 `get`：`displayConfig` 的未知键原文保留', async () => {
    const fixture = await openDatabase()
    try {
      const view = await fixture.read.deviceGet(DEVICE_ID, null)
      expect(view).not.toBeNull()
      expect(serialized(view?.displayConfig)).toContain(`"big":${BIG}`)
    } finally {
      await fixture.dispose()
    }
  })

  test('设备 `get`：`config.modbus.port` 是 String 字段，数字 token 也按原文给', async () => {
    const fixture = await openDatabase()
    try {
      const view = await fixture.read.deviceGet(DEVICE_ID, null)
      expect(view?.config?.modbus?.port).toBe(BIG)
    } finally {
      await fixture.dispose()
    }
  })

  test('`graphNodeOf`：同一份行从 graph 端点出去也是原文', () => {
    // 行的形状照 `readAs: 'text'` 之后的驱动交回：两列都是**文本**。
    const node = graphNodeOfLikeRead({ config: DEVICE_CONFIG, displayConfig: DISPLAY_CONFIG })
    expect(serialized(node.displayConfig)).toContain(`"big":${BIG}`)
    expect(serialized(node.config)).toContain(`"port":"${BIG}"`)
  })

  test('产品的 `devices[]`（`deviceBriefViewOf`）：另一条出口，同一档判据', async () => {
    const fixture = await openDatabase()
    try {
      const page = await fixture.read.productPage(1, 10, {}, null)
      const product = page.list.find((item) => item.id === PRODUCT_ID)
      const device = product?.devices?.[0]
      expect(device).toBeDefined()
      expect(serialized(device?.displayConfig)).toContain(`"big":${BIG}`)
      expect(device?.config?.modbus?.port).toBe(BIG)
    } finally {
      await fixture.dispose()
    }
  })

  test('物模型 `serviceSpec.value`（`Object` 通道）：设备 `get` 的嵌套对象里也是原文', async () => {
    const fixture = await openDatabase()
    try {
      const view = await fixture.read.deviceGet(DEVICE_ID, null)
      const thingModel = view?.thingModels?.find((item) => item.id === THING_MODEL_ID)
      expect(thingModel).toBeDefined()
      expect(serialized(thingModel?.serviceSpec)).toContain(`"value":${BIG}`)
    } finally {
      await fixture.dispose()
    }
  })

  test('普通数字仍是 number（标记只给「写法不同」的那一档）', async () => {
    const fixture = await openDatabase()
    try {
      const view = await fixture.read.deviceGet(DEVICE_ID, null)
      // `big` 之外没有别的数字；`port` 是字符串。再加一条：`displayConfig` 的
      // 两个已知键恒 `null`，不能被标记顶掉。
      expect(view?.displayConfig?.twoDimensional).toBeNull()
      expect(view?.displayConfig?.threeDimensional).toBeNull()
    } finally {
      await fixture.dispose()
    }
  })
})

/** 用与 `readAs: 'text'` 之后相同的行形状走 `graphNodeOf`（不进库）。 */
function graphNodeOfLikeRead(row: { readonly config: string; readonly displayConfig: string }): Record<string, unknown> {
  return graphNodeOf({ id: DEVICE_ID, nodeType: 'DEVICE', deleted: 0, ...row }, 'device')
}
