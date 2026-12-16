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
  `CREATE TABLE iot_product_thing_model (product_id INTEGER NOT NULL, thing_model_id INTEGER NOT NULL)`,
  `CREATE TABLE iot_product_protocol (product_id INTEGER NOT NULL, protocol_id INTEGER NOT NULL)`,
  // 树写入只关心关系边；列形状照迁移末态，便于断言跨租户入边是否被误删。
  `CREATE TABLE base_node_relation (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP,
    update_time TIMESTAMP,
    graph_id INTEGER,
    graph_version INTEGER NOT NULL DEFAULT 1,
    from_node_id INTEGER NOT NULL,
    to_node_id INTEGER NOT NULL,
    relation TEXT,
    slot TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0
  )`,
]

const DEVICE_ID = '2127385843275091968'

interface Fixture {
  readonly db: Db
  readonly write: GrmAssetWriteService
  readonly dispose: () => Promise<void>
}

async function openDatabase(): Promise<Fixture> {
  const raw = createMemoryDatabase().native
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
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
    principal: { userId: Number(userId), tenantId: String(tenantId) },
    visitTenantId: String(tenantId),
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

  test('更新名称时排除自身，不在同类下把自己判成重复', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.db.connection().query(
        `INSERT INTO iot_device_category (id, name, namespace, node_type)
         VALUES (9201, '更新分类', 'iot', 'DEVICE_CATEGORY')`,
      )
      await fixture.db.connection().query(
        `INSERT INTO device_category_mapping (device_id, iot_device_category_do_id)
         VALUES (${DEVICE_ID}, 9201)`,
      )
      const affected = await fixture.write.updateDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        name: '更新后的设备',
        categoryIds: ['9201'],
      })
      expect(affected).toBeGreaterThan(0)
      expect(await columnOf(fixture, 'name')).toBe('更新后的设备')
    } finally {
      await fixture.dispose()
    }
  })

  test('更新名称与同分类另一设备冲突时拒绝写入', async () => {
    const fixture = await openDatabase()
    const otherId = '2127385843275091969'
    try {
      await fixture.db.connection().query(
        `INSERT INTO iot_device_category (id, name, namespace, node_type)
         VALUES (9202, '冲突分类', 'iot', 'DEVICE_CATEGORY')`,
      )
      await fixture.db.connection().query(
        `INSERT INTO device_category_mapping (device_id, iot_device_category_do_id)
         VALUES (${DEVICE_ID}, 9202), (${otherId}, 9202)`,
      )
      await fixture.db.connection().query(
        `INSERT INTO iot_device (id, name, deleted, status, node_type, namespace, tenant_id, create_time)
         VALUES (${otherId}, '同类设备', 0, 1, 'DEVICE', 'iot', 2002, '2026-11-30 12:54:44')`,
      )
      await expect(fixture.write.updateDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        name: '同类设备',
        categoryIds: ['9202'],
      })).rejects.toThrow('同一设备类型下设备名称不能重复：同类设备')
      expect(await columnOf(fixture, 'name')).toBe('种子设备')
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

describe('关联集合的**删除**真的落库了（三删一留）', () => {
  /**
   * 缺陷现场（真库 `:48201` 对 `:48098`，同一份请求各打一次）：
   *
   * ```
   * POST /iot/product/create {name, thingModels:[A,B,C]}     两侧都落 3 行
   * PUT  /iot/product/update {id, thingModels:[A]}           两侧都回 {"data":3}
   *   JVM : iot_product_thing_model 剩 1 行（A）
   *   TS  : 剩 3 行 —— 一行没删
   * ```
   *
   * 成因是 `replaceAssociations()` 里 `whereIn()` 的三个参数写反了：
   *
   * ```ts
   * // 改前：IN 一个属主 + 等值目标，而「删多个」时等值那格只能传 undefined
   * .whereIn(ownerProperty, [ownerId], { [targetProperty]: removed.length === 1 ? removed[0] : undefined })
   * .catch(() => 0)
   * // 改后：IN 被删的那几个目标 + 等值属主 —— 与同仓另外三处关联删除同一个顺序
   * .whereIn(targetPropertyOf(model), removed, { [ownerProperty]: ownerId })
   * ```
   *
   * `undefined` 绑不进占位符（`sql.js`：`tried to bind a value of an unknown type
   * (undefined)`；PG 同理），异常又被 `.catch(() => 0)` 吞掉 —— 于是 **200 + 正确的
   * `data` 条数 + 库没变**。这是三层判据里只有「落库」那一层能看见的形状：
   * 信封对、写后读也对（`get` 会照库回 3 个），只有直接数关联表才看得见。
   *
   * 为什么这条用例必须用**三条**而不是两条：删两条时 `removed.length === 2`，
   * 走的就是 `undefined` 那条路；删一条时改前改后都对（`whereIn(属主, [id], {目标: x})`
   * 恰好也能删对那一行）。用两条测会**恒过**。
   */
  test('设备：3 个物模型 → 只留 1 个，关联表真的剩 1 行', async () => {
    const fixture = await openDatabase()
    try {
      for (const thingModelId of ['3001', '3002', '3003']) {
        await fixture.db.connection().query(
          `INSERT INTO iot_device_thing_model (device_id, thing_model_id) VALUES (${DEVICE_ID}, ${thingModelId})`,
        )
      }
      const affected = await fixture.write.updateDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        thingModels: [{ id: '3001' }],
      })
      // 回包的条数两侧本来就一致（改前也回 1 + 2）—— 所以这一条**不是**判据。
      expect(affected).toBe(3)
      const result = await fixture.db.connection().query(
        `SELECT thing_model_id AS value FROM iot_device_thing_model WHERE device_id = ${DEVICE_ID}`,
      )
      expect((result.rows as Record<string, unknown>[]).map((row) => String(row.value))).toEqual(['3001'])
    } finally {
      await fixture.dispose()
    }
  })

  test('产品：3 个协议 → 全清空，关联表剩 0 行', async () => {
    const fixture = await openDatabase()
    try {
      const productId = '2126779607663988736'
      for (const protocolId of ['4001', '4002', '4003']) {
        await fixture.db.connection().query(
          `INSERT INTO iot_product_protocol (product_id, protocol_id) VALUES (${productId}, ${protocolId})`,
        )
      }
      const affected = await fixture.write.updateProduct(contextOf('1', 2002), {
        id: productId,
        protocols: [],
      })
      expect(affected).toBe(1 + 3)
      const result = await fixture.db.connection().query(
        `SELECT protocol_id AS value FROM iot_product_protocol WHERE product_id = ${productId}`,
      )
      expect(result.rows).toEqual([])
    } finally {
      await fixture.dispose()
    }
  })

  test('产品：3 个物模型 → 只留 1 个（与设备同一条路径的另一半）', async () => {
    const fixture = await openDatabase()
    try {
      const productId = '2126779607663988736'
      for (const thingModelId of ['5001', '5002', '5003']) {
        await fixture.db.connection().query(
          `INSERT INTO iot_product_thing_model (product_id, thing_model_id) VALUES (${productId}, ${thingModelId})`,
        )
      }
      await fixture.write.updateProduct(contextOf('1', 2002), {
        id: productId,
        thingModels: [{ id: '5002' }],
      })
      const result = await fixture.db.connection().query(
        `SELECT thing_model_id AS value FROM iot_product_thing_model WHERE product_id = ${productId}`,
      )
      expect((result.rows as Record<string, unknown>[]).map((row) => String(row.value))).toEqual(['5002'])
    } finally {
      await fixture.dispose()
    }
  })

  /**
   * 「删」与「插」同一次里都发生：留 1 加 1 删 2 —— 两侧的顺序（先删后插）必须一致，
   * 否则「把 A 换成 B」在唯一索引上会先撞冲突再成功，或者反过来先成功再冲突。
   */
  test('删 2 加 1 同时发生：结果是 {留的, 新的}', async () => {
    const fixture = await openDatabase()
    try {
      for (const thingModelId of ['3001', '3002', '3003']) {
        await fixture.db.connection().query(
          `INSERT INTO iot_device_thing_model (device_id, thing_model_id) VALUES (${DEVICE_ID}, ${thingModelId})`,
        )
      }
      const affected = await fixture.write.updateDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        thingModels: [{ id: '3001' }, { id: '3009' }],
      })
      expect(affected).toBe(1 + 2 + 1)
      const result = await fixture.db.connection().query(
        `SELECT thing_model_id AS value FROM iot_device_thing_model WHERE device_id = ${DEVICE_ID}`,
      )
      const ids = (result.rows as Record<string, unknown>[]).map((row) => String(row.value)).sort()
      expect(ids).toEqual(['3001', '3009'])
    } finally {
      await fixture.dispose()
    }
  })
})

describe('`delete` 的幂等性（第二次必须回 false）', () => {
  /**
   * JVM 实测（`:48098`）连删同一个 id 两次：`200 {"data":true}` → `200 {"data":false}`。
   *
   * 成因是 Jimmer 的 `@LogicalDeleted` 给 `UPDATE` **自动补** `deleted <> 1`，
   * 于是已删的行不命中、受影响 0 行。修前 TS 两次都回 `true`：
   *
   * ```
   * .updates(PRODUCT).where({ id }).set({ deleted: 1 })            // 改前
   * .updates(PRODUCT).where({ id, deleted: 0 }).set({ deleted: 1 }) // 改后
   * ```
   *
   * 同仓 `system-foundation` 的 `deleteAll()` 一直是后者。这条缺陷在**单次删除**上
   * 完全不可见，所以三层对拍里只有「删两次」这一格抓得住 —— 上一轮的写侧对拍
   * 每条用例都只删一次。
   */
  test('产品：第二次 `deleteProducts` 回 false', async () => {
    const fixture = await openDatabase()
    try {
      const id = '2126779607663988736'
      expect(await fixture.write.deleteProducts(contextOf('1', 2002), [id])).toBe(true)
      expect(await fixture.write.deleteProducts(contextOf('1', 2002), [id])).toBe(false)
      // 行还在（逻辑删），`deleted` 是 1。
      const result = await fixture.db.connection().query(
        `SELECT deleted AS value FROM iot_product WHERE id = ${id}`,
      )
      expect((result.rows[0] as Record<string, unknown>).value).toBe(1)
    } finally {
      await fixture.dispose()
    }
  })

  test('设备：第二次 `deleteDevices` 回 false', async () => {
    const fixture = await openDatabase()
    try {
      expect(await fixture.write.deleteDevices(contextOf('1', 2002), [DEVICE_ID])).toBe(true)
      expect(await fixture.write.deleteDevices(contextOf('1', 2002), [DEVICE_ID])).toBe(false)
      expect(await columnOf(fixture, 'deleted')).toBe(1)
    } finally {
      await fixture.dispose()
    }
  })

  /**
   * `delete-list` 的混合形状：一个已删 + 一个没删 → 回 `true`（命中了后者），
   * 且**后者真的被删了**。这一格同时钉住「不是简单的『有已删就回 false』」。
   */
  test('delete-list 混一个已删 + 一个新行 ⇒ true，且新行被删', async () => {
    const fixture = await openDatabase()
    try {
      const created = await fixture.write.createProduct(contextOf('1', 2002), {
        name: '混删产品', productKey: 'mix-del',
      })
      const fresh = String(created.id)
      const seeded = '2126779607663988736'
      await fixture.write.deleteProducts(contextOf('1', 2002), [seeded])
      expect(await fixture.write.deleteProducts(contextOf('1', 2002), [seeded, fresh])).toBe(true)
      const result = await fixture.db.connection().query(
        `SELECT id, deleted FROM iot_product WHERE id IN (${seeded}, ${fresh}) ORDER BY id`,
      )
      expect((result.rows as Record<string, unknown>[]).map((row) => Number(row.deleted))).toEqual([1, 1])
    } finally {
      await fixture.dispose()
    }
  })
})

describe('两个 JSONB 列真的落库了（缺陷 17）', () => {
  /**
   * `config` / `displayConfig` 原来**不在任何字段白名单里**，`devicePatch()` 从不把
   * 它们收进 `values`，于是 `INSERT` / `UPDATE` 里根本没有这两列。症状是静默丢字段：
   * 请求 200、回包里也看不出来，只有下一次 `get` 才发现少了一半。
   *
   * 真库对拍（`wt_asset_cmp_ts` vs JVM `wt_asset_cmp_jvm`）改前：
   *
   * ```
   * POST /iot/device/create {displayConfig:{twoDimensional:{x:1,width:3}}}
   *   TS  : 200，get 回 displayConfig = null，库里 display_config 为空
   *   JVM : 200，get 回 {"twoDimensional":{"x":1.0,…},"threeDimensional":null}
   * ```
   *
   * 为什么用 `updateDevice` 而不是 `createDevice`：夹具里 `SEED` 已经 `INSERT` 了
   * `DEVICE_ID` 那一行，再 `create` 就是主键冲突（`UNIQUE constraint failed`）。
   * 而两个入口走的是**同一个** `devicePatch()`、写的是同一批列，覆盖等价。
   * 顺带把「改」那条路也钉住 —— 缺陷 12 / 16 的教训正是「只验一条入口」。
   */
  test('`config` 落库为 JSON 文本（不是 "[object Object]"、不是丢了）', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.write.updateDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        config: { modbus: { host: '1.2.3.4' } },
      })
      const stored = await columnOf(fixture, 'config')
      expect(typeof stored).toBe('string')
      expect(JSON.parse(String(stored))).toEqual({ modbus: { host: '1.2.3.4' } })
      // 这一条是缺陷 11 那个坏法的回归哨：`String(value)` 给的是这个字面量。
      expect(String(stored)).not.toContain('[object Object]')
    } finally {
      await fixture.dispose()
    }
  })

  test('`displayConfig` 同样落库（改前整个键消失）', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.write.updateDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        displayConfig: { twoDimensional: { x: 1, width: 3 } },
      })
      const stored = await columnOf(fixture, 'display_config')
      expect(stored).not.toBeNull()
      // 落库前按 JVM 反序列化补全：四键恒出、另一维显式 null。
      expect(JSON.parse(String(stored))).toEqual({
        twoDimensional: { x: 1, y: null, height: null, width: 3 },
        threeDimensional: null,
      })
    } finally {
      await fixture.dispose()
    }
  })

  /**
   * **两列的字符串判据相反**，这是第一版写错的地方。
   *
   * 我第一版把两列合成一条「字符串原样落」，理由写的是「Jackson 对 `jsonb` 接受
   * JSON 文本」—— 那只对 `displayConfig` 成立。逐形状复测 JVM（`:48098`）：
   *
   * ```
   * config='{}' / '{"modbus":{}}' / 'abc' / ''  → 全 400
   *     Cannot construct instance of `...IotDeviceConfig`
   * displayConfig='{"twoDimensional":{"x":1}}'  → 200，读回真对象
   * displayConfig='' / 'null' / 'abc' / '[1,2]' → 400（两条不同文案）
   * ```
   *
   * 这条用例把两侧反过来钉：`config` 收字符串必须是 400（**改前是第一版的行为：
   * 200 且原样落库**），`displayConfig` 收合法 JSON 文本必须落成真对象。
   */
  test('`config` 收字符串 ⇒ 400（第一版曾放行并原样落库）', async () => {
    const fixture = await openDatabase()
    try {
      let failed: unknown
      await fixture.write
        .updateDevice(contextOf('1', 2002), { id: DEVICE_ID, config: '{"modbus":{}}' })
        .catch((error: unknown) => { failed = error })
      expect(failed).toBeDefined()
      expect(String((failed as { message?: string })?.message)).toContain('config')
      // 抛了就不能写：列必须保持原样（种子行这两列本来就是 NULL）。
      expect(await columnOf(fixture, 'config')).toBeNull()
    } finally {
      await fixture.dispose()
    }
  })

  test('`displayConfig` 收 JSON 对象文本 ⇒ 200，落成复合对象（不二次 encode）', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.write.updateDevice(contextOf('1', 2002), {
        id: DEVICE_ID,
        displayConfig: '{"twoDimensional":{"x":1}}',
      })
      const stored = await columnOf(fixture, 'display_config')
      // 落库不是原样文本：JVM 在反序列化时补全复合形状（`:48099` 实测）。
      // 二次 encode（多一层引号）仍然不允许 —— 列里必须是对象，不是字符串。
      expect(stored).toBe(
        '{"twoDimensional":{"x":1,"y":null,"height":null,"width":null},"threeDimensional":null}',
      )
      expect(JSON.parse(String(stored))).toEqual({
        twoDimensional: { x: 1, y: null, height: null, width: null },
        threeDimensional: null,
      })
    } finally {
      await fixture.dispose()
    }
  })

  test('`displayConfig` 收空串 ⇒ 400（JVM：设备展示配置字符串不能为空）', async () => {
    const fixture = await openDatabase()
    try {
      let failed: unknown
      await fixture.write
        .updateDevice(contextOf('1', 2002), { id: DEVICE_ID, displayConfig: '' })
        .catch((error: unknown) => { failed = error })
      expect(failed).toBeDefined()
      expect(await columnOf(fixture, 'display_config')).toBeNull()
    } finally {
      await fixture.dispose()
    }
  })

  /**
   * 数组与标量：JVM 两列都 400。第一版的 `JSON.stringify(value)` 会把 `[1,2]` 落成
   * `'[1,2]'`（jsonb 接受数组字面量）—— 于是「TS 收了一个 JVM 拒绝的形状」。
   */
  test('数组 / 标量进任何一列 ⇒ 400（JVM 两列都拒）', async () => {
    for (const [key, value] of [['config', [1, 2]], ['config', 5], ['displayConfig', [1, 2]], ['displayConfig', true]] as const) {
      const fixture = await openDatabase()
      try {
        let failed: unknown
        await fixture.write
          .updateDevice(contextOf('1', 2002), { id: DEVICE_ID, [key]: value })
          .catch((error: unknown) => { failed = error })
        expect(failed).toBeDefined()
        expect(String((failed as { message?: string })?.message)).toContain(key)
      } finally {
        await fixture.dispose()
      }
    }
  })

  /**
   * `null` 落真正的 `NULL`，不是字符串 `"null"`。
   *
   * 先写一个非空值，再置 `null` —— 顺序不能反，否则这条用例在「窗口里本来是 NULL」
   * 的夹具上会**恒真**（不管被测代码写没写这一列都过）。这是第三十轮那条
   * 「先造出差异，再断言差异消失」的同一条纪律。
   */
  test('`null` 落 NULL，不是字符串 "null"', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.write.updateDevice(contextOf('1', 2002), { id: DEVICE_ID, config: { a: 1 } })
      expect(await columnOf(fixture, 'config')).not.toBeNull()
      await fixture.write.updateDevice(contextOf('1', 2002), { id: DEVICE_ID, config: null })
      expect(await columnOf(fixture, 'config')).toBeNull()
    } finally {
      await fixture.dispose()
    }
  })

  /**
   * 写回包里的两列是**对象**，不是入库那段 JSON 文本。
   *
   * 这是同一条缺陷的另一半，也是「库里对了 ≠ 回包对了」的现成例子：`values` 里装的是
   * 入库文本，`deviceWriteView()` 原来把它原样吐出去，于是同一份数据在 `create` 回包里
   * 是字符串、在 `get` 里是对象。JVM 两处都是对象，且**未知键在被 DTO 丢掉**：
   *
   * ```
   * create {"config":{"aaa":1}}        JVM 回 {"modbus":null,"s7":null}
   * create {"displayConfig":{"aaa":1}} JVM 回 {"twoDimensional":null,"threeDimensional":null,"aaa":1}
   * ```
   *
   * 后一条同时也是「两个 DTO 的未知键处理相反」的证据：`config` 丢、`displayConfig` 留。
   */
  test('写回包的两列是对象（不是 JSON 文本），且未知键按各自 DTO 处理', async () => {
    const fixture = await openDatabase()
    try {
      const created = await fixture.write.createDevice(contextOf('1', 2002), {
        name: '回包设备',
        deviceKey: 'view36',
        config: { aaa: 1 },
        displayConfig: { aaa: 1 },
      })
      // `config`：未知键 `aaa` 被 DTO 丢掉，只剩两个恒在的子对象。
      expect(created.config).toEqual({ modbus: null, s7: null })
      // `displayConfig`：未知键保留，且排在两个已知键之后。
      expect(created.displayConfig).toEqual({ twoDimensional: null, threeDimensional: null, aaa: 1 })
      // 关键断言：回包里两列都**不是**字符串。
      expect(typeof created.config).toBe('object')
      expect(typeof created.displayConfig).toBe('object')
    } finally {
      await fixture.dispose()
    }
  })

  /**
   * `iot_product.config` 是 **String 列**（JVM `IotProductDraft.Builder["config"]`），
   * 传对象直接 400 `Cannot deserialize value of type java.lang.String from Object value`。
   * 改前 TS 走 `textOrNull()` → `String({a:1})` → 落 `"[object Object]"` 且回 200。
   *
   * 于是**同一个属性名 `config` 在三处有三种语义**：产品是 String（要字符串）、
   * 设备是 jsonb（要对象、拒字符串）、设备 `displayConfig` 是 jsonb（要对象、
   * 也收 JSON 文本）。所以这里断言的是**拒绝**，不是归一。
   */
  test('产品 `config` 传对象 ⇒ 400（改前落 "[object Object]" 且回 200）', async () => {
    const fixture = await openDatabase()
    try {
      let failed: unknown
      await fixture.write
        .createProduct(contextOf('1', 2002), { name: 'obj', config: { a: 1 } })
        .catch((error: unknown) => { failed = error })
      expect(failed).toBeDefined()
      expect(String((failed as { message?: string })?.message)).toContain('config')
    } finally {
      await fixture.dispose()
    }
  })
})


describe('树写入的租户隔离', () => {
  const VISIBLE_SOURCE = '910000001001'
  const VISIBLE_PARENT = '910000001002'
  const CROSS_TENANT_NODE = '910000001003'

  /** 每个用例都自己造树，避免不同断言之间共享边或残留节点。 */
  async function seedTree(fixture: Fixture): Promise<void> {
    await fixture.db.connection().query(
      `INSERT INTO iot_device
        (id, name, deleted, status, node_type, namespace, tenant_id, create_time)
       VALUES
        (${VISIBLE_SOURCE}, '当前租户源节点', 0, 1, 'DEVICE', 'iot', 2002, '2026-12-01 00:00:00'),
        (${VISIBLE_PARENT}, '当前租户目标节点', 0, 1, 'DEVICE', 'iot', 2002, '2026-12-01 00:00:00'),
        (${CROSS_TENANT_NODE}, '外租户节点', 0, 1, 'DEVICE', 'iot', 3003, '2026-12-01 00:00:00')`,
    )
    await fixture.db.connection().query(
      `INSERT INTO base_node_relation
        (id, graph_id, graph_version, from_node_id, to_node_id, relation, slot, sort, create_time, update_time)
       VALUES
        (801, NULL, 1, ${VISIBLE_PARENT}, ${VISIBLE_SOURCE}, 'contains', '', 0,
         '2026-12-01 00:00:00', '2026-12-01 00:00:00'),
        (802, NULL, 1, ${CROSS_TENANT_NODE}, ${VISIBLE_SOURCE}, 'contains', '', 0,
         '2026-12-01 00:00:00', '2026-12-01 00:00:00')`,
    )
  }

  async function treeEdges(fixture: Fixture): Promise<readonly Record<string, unknown>[]> {
    const result = await fixture.db.connection().query(
      `SELECT id, from_node_id, to_node_id, graph_id, relation
       FROM base_node_relation ORDER BY id`,
    )
    return result.rows as readonly Record<string, unknown>[]
  }

  test('change-parent 挂到根只删同租户可见入边，跨租户入边保留', async () => {
    const fixture = await openDatabase()
    try {
      await seedTree(fixture)
      expect(await fixture.write.changeParentDevice(
        contextOf('1', 2002),
        { nodeId: VISIBLE_SOURCE, parentId: null },
      )).toBe(true)

      const edges = await treeEdges(fixture)
      expect(edges).toHaveLength(1)
      expect(String(edges[0]!.id)).toBe('802')
      expect(String(edges[0]!.from_node_id)).toBe(CROSS_TENANT_NODE)
      expect(String(edges[0]!.to_node_id)).toBe(VISIBLE_SOURCE)
    } finally {
      await fixture.dispose()
    }
  })

  test('move inner 只替换同租户可见入边，跨租户入边保留', async () => {
    const fixture = await openDatabase()
    try {
      await seedTree(fixture)
      expect(await fixture.write.moveDevice(
        contextOf('1', 2002),
        { sourceId: VISIBLE_SOURCE, targetId: VISIBLE_PARENT, dropType: 'inner' },
      )).toBe(true)

      const edges = await treeEdges(fixture)
      expect(edges).toHaveLength(2)
      expect(edges).toContainEqual(expect.objectContaining({
        id: 802,
        from_node_id: Number(CROSS_TENANT_NODE),
        to_node_id: Number(VISIBLE_SOURCE),
        relation: 'contains',
      }))
      const visibleEdge = edges.find((edge) => String(edge.id) !== '802')
      expect(visibleEdge).toBeDefined()
      expect(Number(visibleEdge!.from_node_id)).toBe(Number(VISIBLE_PARENT))
      expect(Number(visibleEdge!.to_node_id)).toBe(Number(VISIBLE_SOURCE))
      expect(String(visibleEdge!.relation)).toBe('contains')
    } finally {
      await fixture.dispose()
    }
  })

  test('外租户节点既不能当源，也不能当目标', async () => {
    const fixture = await openDatabase()
    try {
      await seedTree(fixture)
      let sourceError: unknown
      await fixture.write.changeParentDevice(
        contextOf('1', 2002),
        { nodeId: CROSS_TENANT_NODE, parentId: null },
      ).catch((error: unknown) => { sourceError = error })
      expect(String((sourceError as Error | undefined)?.message))
        .toBe(`源节点不存在：${CROSS_TENANT_NODE}`)

      let targetError: unknown
      await fixture.write.changeParentDevice(
        contextOf('1', 2002),
        { nodeId: VISIBLE_SOURCE, parentId: CROSS_TENANT_NODE },
      ).catch((error: unknown) => { targetError = error })
      expect(String((targetError as Error | undefined)?.message))
        .toBe(`目标节点不存在：${CROSS_TENANT_NODE}`)

      expect(await treeEdges(fixture)).toHaveLength(2)
    } finally {
      await fixture.dispose()
    }
  })
})
