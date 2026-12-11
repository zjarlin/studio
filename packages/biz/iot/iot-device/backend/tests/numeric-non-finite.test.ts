/**
 * `double precision` 与 `numeric` 两个列类型上**非有限数**的读侧判据。
 *
 * ## 为什么这不是「格式化差异」而是数据丢失
 *
 * `double precision` 的 `Infinity` / `-Infinity` / `NaN` 真的能落库（实测直接
 * `update iot_device set rated_current='Infinity'` 成功），而 JSON 没有 `Infinity`
 * 字面量 —— Jackson 的 `Double` 序列化出来是带引号的 `"Infinity"`。修前 TS 侧
 * 把这一档折成「没有值」，于是**整个键从响应里消失**：库里有值、响应里没有。
 *
 * ## 两档的实测矩阵（`:48099`，直接打库 + 打端点）
 *
 * | 列 | 库类型 | 值 | 能否落库 | JVM 读该行 |
 * | --- | --- | --- | --- | --- |
 * | `rated_current` / `topology_limit_current` | `double precision` | `'Infinity'` | 能 | `"Infinity"`（字符串） |
 * | 同上 | 同上 | `'-Infinity'` | 能 | `"-Infinity"` |
 * | 同上 | 同上 | `'NaN'` | 能 | `"NaN"` |
 * | `latitude` / `longitude` | `numeric(19,2)` | `'Infinity'` | **不能**（`numeric field overflow`） | —（进不了库） |
 * | 同上 | 同上 | `'NaN'` | 能 | **500**（`Bad value for type BigDecimal : NaN`） |
 *
 * ## ⚠️ 这一节曾经写错，是本文件的重点
 *
 * 早前台账把 `numeric` 那一档记成「非有限数让整键缺席」。逐值实测推翻了它：
 * `'Infinity'` 根本落不了库，`'NaN'` 则是**读就 500**，不是缺席。两句话的差别
 * 不是措辞：前者说「TS 该少一个键」，后者说「JVM 整个端点崩」。
 *
 * TS 侧对 `numeric` 的 `NaN` 给 200 + 键缺席，是**有意偏离**（不去复刻一次
 * 未捕获异常把整页打成 500），记在台账的「有意偏离」里。
 *
 * ## 为什么同时测 `graphNodeOf` 与真服务
 *
 * `graphNodeOf` 是 `graph` / `tree` 四条端点的投影，`decorateDevices` /
 * `deviceBriefViewOf` 是 `page` / `get` / `simple-list` / `list-by-condition` 三条
 * 的投影 —— **三处各自调用一次** `doubleOf()`。测判据函数只证明它自己是对的，
 * 把某一处的调用摘掉这条不会红；所以下面每一格都各自走一遍真入口。
 *
 * ## 两种输入形状都要覆盖
 *
 * PG 的驱动把 `float8` 解析成 JS `number`（`Infinity` 就是 `Infinity`），而
 * sql.js 只能把它存成**文本** `'Infinity'`。两条路径都进 `String(...)` 分支之前
 * 不同、之后相同 —— 但只测其中一条会让另一条静默退化。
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

/**
 * 建表：列形状照迁移末态。
 *
 * 产品那几张也建出来，是因为 {@link deviceBriefViewOf}（产品 `devices[]` 的元素）
 * 需要走一遍 `decorateProducts` —— 它的第二条 `in (…)` 会打到
 * `iot_product_thing_model` / `iot_product_protocol` / `iot_device_product_link`。
 * 表缺了不是「跳过」，是 `no such table`。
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
  // PG 那边是视图；sql.js 的迁移链同样建视图。夹具用同名的**表**表达同一件事
  // （列集合一致，读侧只 `select`）。
  `CREATE TABLE iot_device_product_link (device_id INTEGER NOT NULL, product_id INTEGER NOT NULL)`,
  `CREATE TABLE system_area (
    id INTEGER PRIMARY KEY, create_time TEXT, update_time TEXT,
    updater INTEGER, creator INTEGER, name TEXT, type INTEGER, parent_id INTEGER
  )`,
]

const DEVICE_ID = '2127385843275091968'
const PRODUCT_ID = '2126779607663988736'

/**
 * 一台设备：四个数值列全给上。
 *
 * `rated_current` / `topology_limit_current` 给**文本** `'Infinity'`（sql.js 落不进去
 * JS 的 `Infinity`：绑定 `Infinity` 会变成 `NULL`，那是 sql.js 的限制不是产品行为）；
 * `latitude` / `longitude` 给 `'Infinity'` 模拟 PG 的 `numeric` 交回 `"Infinity"` 字符串。
 *
 * `status` / `node_type` / `deleted` 三个 NOT NULL 列照库给值，否则读侧的条件
 * （`deleted <> 1`）与 `optionalInt` 都拿不到判据。
 */
const SEED: readonly string[] = [
  `INSERT INTO iot_device
     (id, name, deleted, status, node_type, namespace, tenant_id, create_time,
      rated_current, topology_limit_current, latitude, longitude)
   VALUES (${DEVICE_ID}, '无穷大设备', 0, 1, 'DEVICE', 'iot', 2002, '2026-11-30 12:54:44',
      'Infinity', '-Infinity', 'Infinity', 'NaN')`,
  `INSERT INTO iot_product (id, name, deleted, node_type, namespace, tenant_id, create_time)
   VALUES (${PRODUCT_ID}, '无穷大产品', 0, 'PRODUCT', 'iot', 2002, '2026-11-30 12:00:00')`,
  // 产品的 `devices[]` 走这条边（`iot_device.product_id` 在 PG 上全是 NULL）。
  `INSERT INTO iot_device_product_link (device_id, product_id) VALUES (${DEVICE_ID}, ${PRODUCT_ID})`,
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
  db.registerModels('iot-device-non-finite-tests', models)
  await db.ready()
  // sql.js 的 `prepare()` 只跑串里的第一条，必须逐条执行。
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
 * 再种一台设备（`id` 由调用方给），四个数值列都不给 = NULL。
 *
 * 不复用上面那台：每个 `test` 都从一份新 sql.js 库开始（`openDatabase()` 里新建），
 * 但**同一个** `test` 里改行会让前后两句断言变成时态耦合。
 */
const NULL_DEVICE_ID = '2127385843275091969'

async function insertDeviceWithoutNumbers(fixture: Fixture, id: string): Promise<void> {
  await fixture.db.connection().query(
    `INSERT INTO iot_device (id, name, deleted, status, node_type, namespace, tenant_id, create_time)
     VALUES (${id}, '无值设备', 0, 1, 'DEVICE', 'iot', 2002, '2026-11-30 12:54:44')`,
  )
}

/**
 * `double precision` 那一档：非有限数变成**字符串**。
 *
 * `Infinity` / `-Infinity` / `NaN` 三条都测，是因为 JS 的 `Number()` 对它们
 * 全部返回非有限数，而输出形状取决于**哪一个** —— 写成 `'Infinity'` 一档会让
 * `NaN` 与 `-Infinity` 都拿到 `'Infinity'`。
 */
describe('`double precision` 列：非有限数是字符串', () => {
  test('`graphNodeOf`：`Infinity` / `-Infinity` / `NaN` 三值各自成串（number 输入）', () => {
    // PG 驱动的形状：`float8` 解析成 JS `number`。
    const row = {
      id: DEVICE_ID, nodeType: 'DEVICE', deleted: 0,
      ratedCurrent: Infinity, topologyLimitCurrent: -Infinity,
    }
    const node = graphNodeOf(row, 'device')
    expect(node.ratedCurrent).toBe('Infinity')
    expect(node.topologyLimitCurrent).toBe('-Infinity')

    const nan = graphNodeOf({ id: DEVICE_ID, ratedCurrent: Number.NaN }, 'device')
    expect(nan.ratedCurrent).toBe('NaN')
  })

  test('`graphNodeOf`：文本输入（sql.js / 字符串列）走同一条判据', () => {
    const node = graphNodeOf(
      { id: DEVICE_ID, ratedCurrent: 'Infinity', topologyLimitCurrent: ' NaN ' },
      'device',
    )
    expect(node.ratedCurrent).toBe('Infinity')
    // 前导空格要先 `trim()`：`Number(' NaN ')` 是 `NaN`，而 `text !== 'NaN'` 的
    // 比较用的是**未 trim** 的原文 —— 不 trim 这一格会走成「非法值 → 键缺席」。
    expect(node.topologyLimitCurrent).toBe('NaN')
  })

  test('设备 `get`：库里的 `Infinity` 读出来是 `"Infinity"` 而不是消失', async () => {
    const fixture = await openDatabase()
    try {
      const view = await fixture.read.deviceGet(DEVICE_ID, null)
      expect(view).not.toBeNull()
      expect(view?.ratedCurrent).toBe('Infinity')
      expect(view?.topologyLimitCurrent).toBe('-Infinity')
    } finally {
      await fixture.dispose()
    }
  })

  test('产品的 `devices[]`（`deviceBriefViewOf`）：同一档判据，不能只修主路径', async () => {
    const fixture = await openDatabase()
    try {
      const page = await fixture.read.productPage(1, 10, {}, null)
      const product = page.list.find((item) => item.id === PRODUCT_ID)
      expect(product).toBeDefined()
      const device = product?.devices?.[0]
      expect(device?.ratedCurrent).toBe('Infinity')
      expect(device?.topologyLimitCurrent).toBe('-Infinity')
      // 同一台设备上的 `numeric` 列**必须仍然缺席** —— 这一句是两档的分界线：
      // 把 `doubleOf` 顺手也套到 `latitude` 上，它就会从「缺席」变成 `'Infinity'`。
      expect(Object.keys(device ?? {})).not.toContain('latitude')
      expect(Object.keys(device ?? {})).not.toContain('longitude')
    } finally {
      await fixture.dispose()
    }
  })
})

/**
 * `numeric` / `BigDecimal` 那一档：非有限数**不出键**（TS 的有意偏离）。
 *
 * ## 这里测的不是「复刻 JVM」，而是「不复刻那个 500」
 *
 * 实测矩阵见文件头：`'Infinity'` 落不了库；`'NaN'` 能落库但 JVM 读该行**直接
 * 500**（`PSQLException: Bad value for type BigDecimal : NaN`，整个 `get` /
 * `graph` / 全量 `page` 全崩）。TS 选择给 200 + 键缺席。
 *
 * 所以这条断言钉的是**偏离本身**：值不是 `'Infinity'`、不是 `0`、不是 `null`，
 * 而是「没有这个键」。改成 `doubleOf` 会让它变成 `'Infinity'`（更远离 JVM 的真实
 * 行为：那边是崩），改成 `?? 0` 会让它变成 `0`（凭空造数据）。
 *
 * ## `numeric` 的 `'Infinity'` 在真库里不可能出现
 *
 * 这一格只作为**防御**测：`update … set latitude='Infinity'` 被 PG 以
 * `numeric field overflow` 拒绝，所以生产库里永远没有这种行。但 sql.js 夹具可以
 * 造出来，而夹具不该假设「上界一定被守住」—— 判据在两种方言上要一致。
 */
describe('`numeric` 列：非有限数不出键（有意偏离：JVM 是 500）', () => {
  test('`graphNodeOf`：`latitude` / `longitude` 不出键（`Infinity` 与 `NaN` 都一样）', () => {
    expect(Object.keys(graphNodeOf({ id: DEVICE_ID, latitude: Infinity }, 'device'))).not.toContain('latitude')
    expect(Object.keys(graphNodeOf({ id: DEVICE_ID, longitude: 'NaN' }, 'device'))).not.toContain('longitude')
  })

  test('设备 `get`：库里的 `latitude` 是 `Infinity`、`longitude` 是 `NaN` 时两个键都缺席（TS 给 200，JVM 会 500）', async () => {
    const fixture = await openDatabase()
    try {
      const view = await fixture.read.deviceGet(DEVICE_ID, null)
      const keys = Object.keys(view ?? {})
      expect(keys).not.toContain('latitude')
      expect(keys).not.toContain('longitude')
    } finally {
      await fixture.dispose()
    }
  })
})

/**
 * 有限值一格都不能变 —— 两档判据都从这里分叉，改判据时最容易顺手弄坏的是**正常值**。
 */
describe('有限值与空值不受影响', () => {
  test('`graphNodeOf`：四列都是有限数时照出数字', () => {
    const node = graphNodeOf(
      { id: DEVICE_ID, ratedCurrent: 3.5, topologyLimitCurrent: '4.5', latitude: 1.5, longitude: '2.5' },
      'device',
    )
    expect(node.ratedCurrent).toBe(3.5)
    expect(node.topologyLimitCurrent).toBe(4.5)
    expect(node.latitude).toBe(1.5)
    expect(node.longitude).toBe(2.5)
  })

  /**
   * 非数字文本仍然缺席。
   *
   * 这一格在**真库上不可达**：`float8` 与 `numeric` 都拒收 `'abc'`
   * （`invalid input syntax for type double precision` / `numeric`）。留着它是
   * 因为 `displayConfig` 的 `x` / `width` 走的是同一个 `numberOf()`，而那几格来自
   * `jsonb` —— 那边**什么都能存**（实测 `{"x":"abc"}` 落库成功，JVM 读回时
   * 500：`Cannot convert … to IotDeviceDisplayConfig`）。TS 在那一档也选择宽松。
   */
  test('`graphNodeOf`：非数字文本仍然缺席（`abc` 这类，真库上只在 jsonb 里可达）', () => {
    const keys = Object.keys(graphNodeOf(
      { id: DEVICE_ID, ratedCurrent: 'abc', topologyLimitCurrent: 'x', latitude: 'nope', longitude: '-y' },
      'device',
    ))
    for (const key of ['ratedCurrent', 'topologyLimitCurrent', 'latitude', 'longitude']) {
      expect(keys).not.toContain(key)
    }
  })

  /**
   * `'NaN'` 与 `' NaN '` 是**同一个值**（判据先 `trim()` 再比）。
   *
   * 这一条钉的是 `doubleOf()` 里 `Number.isNaN(parsed) && text !== 'NaN'` 的
   * 顺序：`text` 已经是 trim 过的，所以带空包的 `' NaN '` 也认。若有人把 trim
   * 从上面挪到 `String(value)` 之外（或改成拿未 trim 的原文比对），带空格的
   * `NaN` 会静默变成「非法值 → 键缺席」，而它在 `float8` 里是**同一行数据**。
   */
  test('`graphNodeOf`：`NaN` 带空格仍是 `NaN` 而不是非法值', () => {
    expect(graphNodeOf({ id: DEVICE_ID, ratedCurrent: ' NaN ' }, 'device').ratedCurrent).toBe('NaN')
    expect(graphNodeOf({ id: DEVICE_ID, ratedCurrent: '\tNaN\n' }, 'device').ratedCurrent).toBe('NaN')
  })

  test('设备 `get`：库里四列都是 NULL 时四个键都缺席', async () => {
    const fixture = await openDatabase()
    try {
      await insertDeviceWithoutNumbers(fixture, NULL_DEVICE_ID)
      const view = await fixture.read.deviceGet(NULL_DEVICE_ID, null)
      expect(view).not.toBeNull()
      const keys = Object.keys(view ?? {})
      for (const key of ['ratedCurrent', 'topologyLimitCurrent', 'latitude', 'longitude']) {
        expect(keys).not.toContain(key)
      }
    } finally {
      await fixture.dispose()
    }
  })
})
