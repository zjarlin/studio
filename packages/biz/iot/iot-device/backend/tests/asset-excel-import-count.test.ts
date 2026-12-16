/**
 * 设备导入的**返回值语义**：Jimmer 的 `getTotalAffectedRowCount()`，不是「插了几台设备」。
 *
 * ## 为什么需要这一条
 *
 * 第四十二轮补设备 import 的**成功路径**对拍时，两侧入库结果逐列一致，但 `data`
 * 三格全不同：
 *
 * | 提交（真库 `wt_imp_jvm` / `wt_imp_ts`，同一份 .xls） | JVM | TS（修前） |
 * | --- | --- | --- |
 * | 1 行（1 分类 + 1 产品） | `3` | `1` |
 * | 2 行（同一分类、同一产品） | `6` | `2` |
 * | 3 行（2 个分类、同一产品） | `9` | `3` |
 *
 * 差的那一部分是**关联表**：JVM 最后一句是
 * `sqlClient.saveEntities(devices).getTotalAffectedRowCount()`，它把翻成 SQL 的
 * 每一行都算进去 —— `iot_device` 1 行 + `device_category_mapping` 1 行 +
 * `base_node_relation` 1 行 = 3。TS 原来回的是 `rows.length`，
 * 于是「3 行」从 `9` 变成 `3`。
 *
 * ## 为什么用 sql.js 而不是真 PG
 *
 * 判据是**计数**，两种方言上是同一件事（关联表的行数），没有 PG 独有的分支
 * （不像时间精度 / `jsonb` / `boolean` 那三条）。用 sql.js 能在毫秒级跑满
 * 「1 行 / N 行 / 同分类 / 不同分类」四格，而真 PG 每次要跑 422 条 `ALTER`。
 *
 * ## 触发器照 PG 的**行为**复刻
 *
 * 真 PG 上 `iot_device` / `iot_product` 各有一支 `AFTER INSERT OR UPDATE` 触发器
 * `iot_register_asset_node('DEVICE'/'PRODUCT')` 自动写 `iot_node`。sql.js 的迁移链
 * 不建它，而 `linkProduct()` 第一步就是按 `(source_type, source_id)` 取节点 ——
 * 取不到会抛 `设备节点不存在`。
 *
 * 所以这里用 sql.js 自己的 `CREATE TRIGGER` 写一支**同形**的：`AFTER INSERT` →
 * 插一条 `iot_node`。这样夹具表达的是「PG 上会发生的事」，而不是「测试替产品
 * 补一步」。`iot_node.id` 用 `AUTOINCREMENT`（PG 那边是雪花号，具体值不是判据）。
 */
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import {
  DictData,
  LowcodeRuntimeContract,
  UserMessage,
  grmModelOf,
} from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { writeWorkbook } from '@zjarlin/system-api/backend'
import { AssetExcelService } from '../service/asset-excel.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'
import '../model/asset-relations.ts'

/**
 * 三张**系统**表也要注册实体，不是「顺手多写」：
 *
 * - `LowcodeRuntimeContract`：`requireExcelSpec()` 从它读 excel 段，缺了第一步就 500；
 * - `DictData`：设备导入要把 `common_status` 的 label 翻成 `1/0`；
 * - `UserMessage`：导入完成后的通知写这张表（`publishDeviceImportNotice`）。
 *
 * 宿主侧这三张由各自的包注册（`system-contract-crud` / `system-dict` /
 * `system-message`），本用例只起 IoT 那半边，所以显式补齐。
 */
const DESCRIPTORS: readonly ModelDescriptor[] = [
  ...IOT_DEVICE_ENTITIES.map(grmModelOf),
  grmModelOf(LowcodeRuntimeContract),
  grmModelOf(DictData),
  grmModelOf(UserMessage),
]

/**
 * 建表：只建这条用例真会写的表，列形状照迁移末态。
 *
 * `iot_device` / `iot_product` 的列必须**齐全**（写侧拼 `INSERT` 时按实体清单拼），
 * 少一列就是 `no such column` —— 那正是「看起来覆盖、其实没跑到」的形状。
 */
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
  `CREATE TABLE iot_protocol (id INTEGER PRIMARY KEY, name TEXT, protocol_type INTEGER, deleted INTEGER, status INTEGER)`,
  `CREATE TABLE iot_device_category (id INTEGER PRIMARY KEY, name TEXT, namespace TEXT NOT NULL, node_type TEXT NOT NULL)`,
  `CREATE TABLE device_category_mapping (
    device_id INTEGER NOT NULL, iot_device_category_do_id INTEGER NOT NULL,
    PRIMARY KEY (device_id, iot_device_category_do_id)
  )`,
  `CREATE TABLE iot_node (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, source_type TEXT, source_id INTEGER,
    tenant_id INTEGER, archived INTEGER
  )`,
  // 与 PG 的 `trg_iot_device_node` 同形：插入设备就登记一条节点。
  `CREATE TRIGGER trg_iot_device_node AFTER INSERT ON iot_device FOR EACH ROW
   BEGIN INSERT INTO iot_node (kind, source_type, source_id, tenant_id, archived)
   VALUES ('DEVICE', 'iot_device', new.id, new.tenant_id, 0); END`,
  `CREATE TRIGGER trg_iot_product_node AFTER INSERT ON iot_product FOR EACH ROW
   BEGIN INSERT INTO iot_node (kind, source_type, source_id, tenant_id, archived)
   VALUES ('PRODUCT', 'iot_product', new.id, new.tenant_id, 0); END`,
  `CREATE TABLE base_node_relation (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP, update_time TIMESTAMP, graph_id INTEGER,
    graph_version INTEGER NOT NULL DEFAULT 1, from_node_id INTEGER NOT NULL,
    to_node_id INTEGER NOT NULL, relation TEXT, slot TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE iot_assembly_state (owner_id INTEGER PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 0)`,
  // 三张系统表：列照实体清单（`BASE_AUDIT` 的 14 列 + 各自的可空列）。
  `CREATE TABLE system_user_message (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater BIGINT, creator BIGINT, content TEXT, read_status INTEGER NOT NULL,
    read_time TEXT, source_id INTEGER, title TEXT, type TEXT NOT NULL,
    urgent_status TEXT, params TEXT, user_id INTEGER, tenant_id INTEGER
  )`,
  `CREATE TABLE system_dict_data (
    id INTEGER PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater BIGINT, creator BIGINT, deleted INTEGER NOT NULL DEFAULT 0,
    color_type TEXT, css_class TEXT, dict_type TEXT NOT NULL, label TEXT NOT NULL,
    remark TEXT, sort INTEGER, status INTEGER NOT NULL, value TEXT NOT NULL
  )`,
  `CREATE TABLE lowcode_runtime_contract (
    contract_key TEXT PRIMARY KEY, target_module TEXT, route_config TEXT, contract_config TEXT
  )`,
]

/**
 * 契约快照：`MODEL:iotDevice` 的 excel 段（13 导入列 + 8 导出列）。
 *
 * 设备是 `customImport/customExport = true`，列由功能包常量走，但
 * `requireExcelSpec()` 仍要读到这一段，否则第一步就 500。产品同理。
 */
const DEVICE_CONTRACT: Readonly<Record<string, unknown>> = {
  modelCode: 'iotDevice',
  className: 'IotDevice',
  properties: [],
  excel: {
    importEnabled: true,
    exportEnabled: true,
    customExport: true,
    fileName: 'Device.xls',
    templateFileName: 'Device导入模板.xls',
    sheetName: '数据',
    templateSheetName: '数据',
    importColumns: [
      { name: 'name', description: '设备名称。', required: true, type: 'string' },
      { name: 'deviceKey', description: '设备编码。', required: true, type: 'string' },
      { name: 'categoryNames', description: '设备类型。', required: true, type: 'string' },
      { name: 'status', description: '设备启用状态。', required: true, type: 'integer', dictionaryCode: 'common_status' },
      { name: 'keepaliveTime', description: '心跳保活时间。', required: true, type: 'integer' },
      { name: 'address', description: '设备地址。', type: 'string' },
      { name: 'installDate', description: '安装日期。', type: 'string', format: 'date' },
      { name: 'productName', description: '所属产品。', required: true, type: 'string' },
      { name: 'connectionAddress', description: '连接地址。', type: 'string' },
      { name: 'port', description: '端口。', type: 'integer' },
      { name: 'plcType', description: 'PLC型号。', type: 'integer', dictionaryCode: 'iot_s7_plc_type' },
      { name: 'modbusUnitId', description: '从站ID。', type: 'integer' },
      { name: 'modbusBaseAddress', description: '起始地址。', type: 'integer' },
    ],
    exportColumns: [
      { name: 'deviceKey', description: '设备编码。', type: 'string' },
      { name: 'name', description: '设备名称。', type: 'string' },
      { name: 'categoryNames', description: '设备类型。', type: 'string' },
      { name: 'address', description: '设备地址。', type: 'string' },
      { name: 'status', description: '设备启用状态。', type: 'integer', dictionaryCode: 'common_status' },
      { name: 'keepaliveTime', description: '心跳保活时间。', type: 'integer' },
      { name: 'productName', description: '所属产品。', type: 'string' },
      { name: 'productModel', description: '产品型号。', type: 'string' },
    ],
  },
}

const PRODUCT_CONTRACT: Readonly<Record<string, unknown>> = {
  modelCode: 'iotProduct',
  className: 'IotProduct',
  properties: [],
  excel: {
    importEnabled: true,
    exportEnabled: true,
    fileName: 'Product.xls',
    templateFileName: 'Product导入模板.xls',
    sheetName: '数据',
    templateSheetName: '数据',
    importColumns: ['remark', 'name', 'productKey', 'model', 'icon', 'description', 'image']
      .map((name) => ({ name, description: name, type: 'string' })),
    exportColumns: ['remark', 'name', 'productKey', 'model', 'icon', 'description', 'image']
      .map((name) => ({ name, description: name, type: 'string' })),
  },
}

/** 模板的 13 个表头（`DEVICE_IMPORT_COLUMNS` 的标题序，从 `deviceImportTemplate()` 拿）。 */
const TITLES = [
  '*设备名称', '*设备编码', '*设备类型', '*设备启用状态', '*心跳保活时间', '设备地址', '安装日期',
  '*所属产品', '连接地址', '端口', 'PLC型号', '从站ID', '起始地址',
] as const

const PRODUCT_ID = '2126779607663988736'
const PROTOCOL_ID = '962000005000'

/** 产品是 S7（`protocol_type = 5`），于是 `*所属产品` 能被解析、从站ID/起始地址必须空。 */
const SEED: readonly string[] = [
  `INSERT INTO iot_protocol (id, name, protocol_type, deleted, status) VALUES (${PROTOCOL_ID}, '西门子 S7 协议', 5, 0, 1)`,
  `INSERT INTO iot_product (id, name, model, deleted, node_type, namespace, tenant_id, protocol_id, create_time)
   VALUES (${PRODUCT_ID}, 'r368S7P', 'S7-1200', 0, 'PRODUCT', 'iot', 2002, ${PROTOCOL_ID}, '2026-11-30 12:00:00')`,
  // 分类用真库里的名字（`变电站` = id 1、`低压受总` = id 2）。
  `INSERT INTO iot_device_category (id, name, namespace, node_type) VALUES (1, '变电站', 'iot', 'DEVICE_CATEGORY')`,
  `INSERT INTO iot_device_category (id, name, namespace, node_type) VALUES (2, '低压受总', 'iot', 'DEVICE_CATEGORY')`,
  // `common_status` 字典：`开启` → `1`、`关闭` → `0`（真库 label 就是这样）。
  `INSERT INTO system_dict_data (id, create_time, deleted, dict_type, label, value, sort, status)
   VALUES (1, '2026-11-30 12:00:00', 0, 'common_status', '开启', '1', 1, 1)`,
  `INSERT INTO system_dict_data (id, create_time, deleted, dict_type, label, value, sort, status)
   VALUES (2, '2026-11-30 12:00:00', 0, 'common_status', '关闭', '0', 2, 1)`,
  `INSERT INTO lowcode_runtime_contract (contract_key, target_module, route_config)
   VALUES ('MODEL:iotDevice', 'iot', '${JSON.stringify(DEVICE_CONTRACT).replace(/'/g, "''")}')`,
  `INSERT INTO lowcode_runtime_contract (contract_key, target_module, route_config)
   VALUES ('MODEL:iotProduct', 'iot', '${JSON.stringify(PRODUCT_CONTRACT).replace(/'/g, "''")}')`,
]

interface Fixture {
  readonly db: Db
  readonly excel: AssetExcelService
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
  db.registerModels('iot-device-import-count-tests', models)
  await db.ready()
  // sql.js 的 `prepare()` 只跑串里第一条，必须逐条执行。
  for (const statement of SCHEMA) await db.connection().query(statement)
  for (const statement of SEED) await db.connection().query(statement)
  return {
    db,
    excel: new AssetExcelService(db),
    dispose: async () => {
      await fiber.dispose()
    },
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

/** 一行导入的设备（只给必填 + S7 需要的列；从站ID/起始地址必须留空）。 */
function rowOf(name: string, key: string, category: string): string[] {
  const values: Record<string, string> = {
    '*设备名称': name,
    '*设备编码': key,
    '*设备类型': category,
    '*设备启用状态': '开启',
    '*心跳保活时间': '120',
    '设备地址': '',
    '安装日期': '',
    '*所属产品': 'r368S7P',
    '连接地址': '10.0.0.1',
    '端口': '',
    'PLC型号': '',
    '从站ID': '',
    '起始地址': '',
  }
  return TITLES.map((title) => values[title] ?? '')
}

function workbookOf(rows: readonly string[][]): Uint8Array {
  return writeWorkbook('导入.xls', [{ name: '数据', titles: [...TITLES], rows: [...rows] }])
}

/** 把某一行里的一列改成另一值（`rowOf` 产生的行是不可变的标题序，这里复制一份）。 */
function withCell(row: readonly string[], title: string, value: string): string[] {
  const index = TITLES.indexOf(title as typeof TITLES[number])
  if (index < 0) throw new Error(`没有这一列：${title}`)
  const next = [...row]
  next[index] = value
  return next
}

/** 六张会被导入写到的表：计数用于证明整批回滚没有留下任何半份数据。 */
const ROLLBACK_TABLES = [
  'iot_device',
  'device_category_mapping',
  'base_node_relation',
  'iot_assembly_state',
  'iot_node',
  'system_user_message',
] as const

async function tableCounts(fixture: Fixture): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const table of ROLLBACK_TABLES) {
    const result = await fixture.db.connection().query<{ total: unknown }>(`SELECT COUNT(*) AS total FROM ${table}`)
    counts[table] = Number(result.rows[0]?.total)
  }
  return counts
}

/** 导入一批设备，回 `data`（Jimmer 的 `totalAffectedRowCount`）。 */
async function importDevices(
  fixture: Fixture,
  rows: readonly string[][],
  updateSupport = false,
  tenantId = 2002,
): Promise<number> {
  return fixture.excel.importDevice(workbookOf(rows), updateSupport, contextOf(tenantId))
}

describe('设备导入的返回值 = Jimmer `getTotalAffectedRowCount()`', () => {
  /**
   * 真库实测（`wt_imp_jvm`，`POST /iot/device/import`）：一行 → `{"code":0,"data":3}`。
   * 拆解：`iot_device` 1 + `device_category_mapping` 1 + `base_node_relation` 1。
   */
  test('1 行 = 3（设备 1 + 分类边 1 + 产品边 1）', async () => {
    const fixture = await openDatabase()
    try {
      const affected = await importDevices(fixture, [rowOf('计数甲', 'count-alpha', '变电站')])
      expect(affected).toBe(3)
    } finally {
      await fixture.dispose()
    }
  })

  /**
   * 真库实测：两行同分类 → `{"code":0,"data":6}`。**不是 2** —— 修前 TS 就是这样错的。
   */
  test('2 行（同分类）= 6', async () => {
    const fixture = await openDatabase()
    try {
      const affected = await importDevices(fixture, [
        rowOf('计数乙', 'count-beta', '变电站'),
        rowOf('计数丙', 'count-gamma', '变电站'),
      ])
      expect(affected).toBe(6)
    } finally {
      await fixture.dispose()
    }
  })

  /** 真库实测：三行（2 个分类、同一产品）→ `{"code":0,"data":9}`。 */
  test('3 行（2 个分类）= 9', async () => {
    const fixture = await openDatabase()
    try {
      const affected = await importDevices(fixture, [
        rowOf('计数丁', 'count-delta', '变电站'),
        rowOf('计数戊', 'count-epsilon', '变电站'),
        rowOf('计数己', 'count-zeta', '低压受总'),
      ])
      expect(affected).toBe(9)
    } finally {
      await fixture.dispose()
    }
  })

  test('更新已有设备时，装配 revision 保留 19 位整数精度', async () => {
    const fixture = await openDatabase()
    try {
      await importDevices(fixture, [rowOf('精度设备', 'precision-device', '变电站')])
      const nodeRows = await fixture.db.connection().query<{ id: unknown }>(
        `SELECT id FROM iot_node WHERE source_type = 'iot_device'
         AND source_id = (SELECT id FROM iot_device WHERE device_key = ?)`,
        ['precision-device'],
      )
      const nodeId = nodeRows.rows[0]?.id
      expect(nodeId).toBeDefined()
      await fixture.db.connection().query(
        'UPDATE iot_assembly_state SET revision = ?, enabled = ? WHERE owner_id = ?',
        ['9007199254740993', 1, nodeId],
      )

      await fixture.excel.importDevice(
        workbookOf([rowOf('精度设备', 'precision-device', '变电站')]),
        true,
        contextOf(2002),
      )

      const revisionRows = await fixture.db.connection().query<{ revision: unknown }>(
        `SELECT CAST(revision AS TEXT) AS revision FROM iot_assembly_state WHERE owner_id = ?`,
        [nodeId],
      )
      expect(String(revisionRows.rows[0]?.revision)).toBe('9007199254740994')
    } finally {
      await fixture.dispose()
    }
  })
})

describe('设备导入的整批原子性（Kotlin `transaction { ... }`）', () => {
  /**
   * 第二行在**写库阶段**失败，第一行必须跟着回滚。
   *
   * 失败点的选择：分类/字典错误发生在 `toImportedDevice`，那时还没有任何写入，
   * 证明不了事务。这里给第二个产品造「有产品行、没有 `iot_node`」的形状 ——
   * 第一行正常写设备、分类映射、产品边、装配状态；第二行走到 `linkProduct`
   * 的 `产品节点不存在` 才抛。整批事务下，第一行的四张表写入必须一起消失。
   */
  test('第二行落库失败时，第一行的设备/分类/产品边/装配状态与通知全部回滚', async () => {
    const fixture = await openDatabase()
    try {
      // 第二个可导入产品：协议同为 S7，但没有 `iot_node`（触发器只给种子产品建了节点）。
      await fixture.db.connection().query(
        `INSERT INTO iot_protocol (id, name, protocol_type, deleted, status)
         VALUES (962000006000, '西门子 S7 协议（回滚）', 5, 0, 1)`,
      )
      await fixture.db.connection().query(
        `INSERT INTO iot_product (id, name, model, deleted, node_type, namespace, tenant_id, protocol_id, create_time)
         VALUES (2126779607663988740, 'rollback-no-node', 'S7-1200', 0, 'PRODUCT', 'iot', 2002,
                 962000006000, '2026-11-30 12:00:00')`,
      )
      await fixture.db.connection().query(
        `DELETE FROM iot_node WHERE source_type = 'iot_product' AND source_id = 2126779607663988740`,
      )
      const secondProduct = 'rollback-no-node'
      const before = await tableCounts(fixture)

      let caught: unknown
      try {
        await importDevices(fixture, [
          rowOf('回滚甲', 'rollback-alpha', '变电站'),
          withCell(rowOf('回滚乙', 'rollback-beta', '变电站'), '*所属产品', secondProduct),
        ])
      } catch (error) {
        caught = error
      }
      expect(caught).toBeDefined()
      expect(String(caught)).toContain('产品节点不存在')

      expect(await tableCounts(fixture)).toEqual(before)
      // 显式点出「第一行没留下」：若只比较总数，两张表一增一减也可能碰巧相等。
      const alpha = await fixture.db.connection().query<{ total: unknown }>(
        `SELECT COUNT(*) AS total FROM iot_device WHERE device_key = 'rollback-alpha'`,
      )
      expect(Number(alpha.rows[0]?.total)).toBe(0)
    } finally {
      await fixture.dispose()
    }
  })
})


describe('设备导入的租户边界', () => {
  test('同主键跨租户节点不能复用，也不会删除对方的设备产品边', async () => {
    const fixture = await openDatabase()
    try {
      const sharedId = '2126779607663988799'
      await fixture.db.connection().query(
        `INSERT INTO iot_product
          (id, name, model, deleted, node_type, namespace, tenant_id, protocol_id, create_time)
         VALUES (${sharedId}, '独占产品', 'S7-1200', 0, 'PRODUCT', 'iot', 2002,
                 ${PROTOCOL_ID}, '2026-12-01 00:00:00')`,
      )
      await fixture.db.connection().query(
        `INSERT INTO iot_device
          (id, name, deleted, status, node_type, namespace, device_key, create_time)
         VALUES (${sharedId}, '对方设备', 0, 1, 'DEVICE', 'iot',
                 'shared-node-device', '2026-12-01 00:00:00')`,
      )
      const productNode = await fixture.db.connection().query<{ id: unknown }>(
        `SELECT id FROM iot_node WHERE source_type = 'iot_product' AND source_id = ${sharedId}`,
      )
      const deviceNode = await fixture.db.connection().query<{ id: unknown }>(
        `SELECT id FROM iot_node WHERE source_type = 'iot_device' AND source_id = ${sharedId}`,
      )
      await fixture.db.connection().query(
        `UPDATE iot_node SET tenant_id = 3003 WHERE id IN (?, ?)`,
        [String(productNode.rows[0]!.id), String(deviceNode.rows[0]!.id)],
      )
      await fixture.db.connection().query(
        `INSERT INTO base_node_relation
          (id, create_time, graph_version, from_node_id, to_node_id, relation, slot, sort)
         VALUES (980001, '2026-12-01 00:00:00', 1, ?, ?, 'PRODUCT', '', 0)`,
        [String(deviceNode.rows[0]!.id), String(productNode.rows[0]!.id)],
      )

      let caught: unknown
      try {
        await importDevices(fixture, [
          withCell(rowOf('越权设备', 'isolation-device', '变电站'), '*所属产品', '独占产品'),
        ], false, 2002)
      } catch (error) {
        caught = error
      }
      expect(caught).toBeDefined()
      expect(String(caught)).toContain(`产品节点不存在：${sharedId}`)
      expect(Number((await fixture.db.connection().query<{ total: unknown }>(
        `SELECT COUNT(*) AS total FROM base_node_relation WHERE id = 980001`,
      )).rows[0]?.total)).toBe(1)
      expect(Number((await fixture.db.connection().query<{ total: unknown }>(
        `SELECT COUNT(*) AS total FROM iot_device WHERE device_key = 'isolation-device'`,
      )).rows[0]?.total)).toBe(0)
    } finally {
      await fixture.dispose()
    }
  })

  test('跨租户同编码导入各自新增，不覆盖对方设备', async () => {
    const fixture = await openDatabase()
    try {
      const otherId = '2126779607663988741'
      await fixture.db.connection().query(
        `INSERT INTO iot_product
          (id, name, model, deleted, node_type, namespace, tenant_id, protocol_id, create_time)
         VALUES (${otherId}, 'r368S7P', 'S7-1200', 0, 'PRODUCT', 'iot', 3003,
                 ${PROTOCOL_ID}, '2026-11-30 12:00:00')`,
      )
      const source = await fixture.db.connection().query<{ id: unknown }>(
        `INSERT INTO iot_device
          (id, name, deleted, status, node_type, namespace, tenant_id, device_key, create_time)
         VALUES (2126779607663988742, '租户甲设备', 0, 1, 'DEVICE', 'iot', 2002,
                 'dup-device', '2026-12-01 00:00:00')
         RETURNING id`,
      )
      const originalId = String(source.rows[0]!.id)

      const affected = await importDevices(fixture, [
        rowOf('租户乙覆盖', 'dup-device', '变电站'),
      ], true, 3003)
      expect(affected).toBe(3)

      const rows = await fixture.db.connection().query<{
        id: unknown
        name: unknown
        tenant_id: unknown
        deleted: unknown
      }>(
        `SELECT id, name, tenant_id, deleted FROM iot_device
         WHERE device_key = 'dup-device' ORDER BY tenant_id`,
      )
      expect(rows.rows.map((row) => ({
        name: String(row.name),
        tenantId: Number(row.tenant_id),
        deleted: Number(row.deleted),
      }))).toEqual([
        { name: '租户甲设备', tenantId: 2002, deleted: 0 },
        { name: '租户乙覆盖', tenantId: 3003, deleted: 0 },
      ])
      expect(String(rows.rows[0]!.id)).toBe(originalId)
    } finally {
      await fixture.dispose()
    }
  })

  test('同租户软删设备在 updateSupport 下恢复并更新', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.db.connection().query(
        `INSERT INTO iot_device
          (id, name, deleted, status, node_type, namespace, tenant_id, device_key, create_time)
         VALUES (3003, '软删设备', 1, 1, 'DEVICE', 'iot', 2002,
                 'revive-device', '2026-12-01 00:00:00')`,
      )

      const affected = await importDevices(fixture, [
        rowOf('恢复后的设备', 'revive-device', '变电站'),
      ], true, 2002)
      expect(affected).toBe(3)

      const rows = await fixture.db.connection().query<{
        id: unknown
        name: unknown
        tenant_id: unknown
        deleted: unknown
      }>(
        `SELECT id, name, tenant_id, deleted FROM iot_device
         WHERE device_key = 'revive-device'`,
      )
      expect(rows.rows.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        tenantId: Number(row.tenant_id),
        deleted: Number(row.deleted),
      }))).toEqual([{
        id: '3003',
        name: '恢复后的设备',
        tenantId: 2002,
        deleted: 0,
      }])
    } finally {
      await fixture.dispose()
    }
  })
})
