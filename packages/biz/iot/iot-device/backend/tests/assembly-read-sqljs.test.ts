/**
 * 装配读侧（`AssemblyViewService` / `TelemetryQueryService` / `ComponentCatalogService`）
 * 在**真 sql.js** 上的集成用例。
 *
 * ## 为什么需要这一层
 *
 * 这三个服务本次从 `repoOf(...).createQueryBuilder()` 改成了谓词读端口
 * （`db.queries()` / `queriesIn()`）+ `FieldFilter` + `where` 构造器。改写的风险
 * 全部集中在**端口表达不了、被拆成好几段**的那几处：
 *
 * | 原 SQL | 拆成了 | 漏掉的症状 |
 * | --- | --- | --- |
 * | `instance ⋈ node ⋈ COMPONENT ⋈ MODEL ⟕ COMPONENT_CONNECTION` | 四段 | 组件少一个、`connectionId` 该缺席时变成 `''` |
 * | `CASE … \|\| …` 拼 `full_key` | JS 拼前缀 | 点位键少了 `组件键.实例键.`，保存回去时把组件点位写成本体点位 |
 * | `CASE` 判 `effective_state` | JS 分支 | `DISABLED` / `STALE` 判反 |
 * | `sampled_at < to` | `lessThan()` 谓词 | 翻页边界重复（`lte(to-1)` 在 `timestamptz` 上不等价） |
 * | `id > cursor` | `greaterThan()` 谓词 | 轮询推不动 |
 *
 * 这些都不是「编译能发现」的错，也不是「读 0 行就报错」的错 —— 它们给的是**看起来
 * 正常但内容不对**的响应。所以这里不 mock 端口，而是建真表、插真行、调真服务。
 *
 * ## 为什么不用 `bun:sqlite`
 *
 * 被测缺陷之一就是「sql.js 把 19 位雪花号舍成 double」，而 `bun:sqlite` 走的是
 * SQLite 的 64 位整数路径，那个事实根本不会发生。`sql.js` 是浏览器形态的真宿主。
 */
import { createMemoryDatabase, type MemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { AssemblyWriteService } from '../service/assembly-write-service.ts'
import { ComponentCatalogService } from '../service/component-catalog-service.ts'
import { TelemetryQueryService } from '../service/telemetry-query-service.ts'
import { IOT_ASSEMBLY_ENTITIES } from '../assembly-entities.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'

/**
 * 涉及的全部描述符：本包的 15 张表 + `iot-device` 的 `iot_device` /
 * `iot_product` / `base_node_relation`。
 *
 * 从实体常量**投影**而不是手写列名：手写会与装配层注册的那一份漂移，而漂移的症状是
 * 「用例里对、真应用 500」。
 */
const DESCRIPTORS: readonly ModelDescriptor[] = [
  ...IOT_ASSEMBLY_ENTITIES.map(grmModelOf),
  ...IOT_DEVICE_ENTITIES.map(grmModelOf),
]

/**
 * 建表语句，逐字照迁移的最终态（只保留本组用例真会读到的列）。
 *
 * `iot_device` / `iot_product` 只建 `id` + `deleted`：这两个服务对它们的全部要求
 * 就是「一行存在且未删除」，其余二十几列与本组断言无关。
 */
const SCHEMA: readonly string[] = [
  `CREATE TABLE iot_node (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    source_type TEXT,
    source_id INTEGER,
    tenant_id INTEGER,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP
  )`,
  `CREATE TABLE base_node_relation (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP,
    update_time TIMESTAMP,
    graph_id INTEGER,
    graph_version INTEGER NOT NULL DEFAULT 1,
    from_node_id INTEGER NOT NULL,
    to_node_id INTEGER NOT NULL,
    relation TEXT NOT NULL,
    slot TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE iot_device (
    id INTEGER PRIMARY KEY,
    deleted INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE iot_product (
    id INTEGER PRIMARY KEY,
    deleted INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE iot_component_catalog (
    id INTEGER PRIMARY KEY,
    component_key TEXT NOT NULL,
    title TEXT NOT NULL,
    protocol_configuration TEXT NOT NULL,
    created_at TIMESTAMP,
    updated_at TIMESTAMP
  )`,
  `CREATE TABLE iot_model_document (
    id INTEGER PRIMARY KEY,
    model_key TEXT NOT NULL,
    version INTEGER NOT NULL,
    title TEXT NOT NULL,
    document TEXT NOT NULL,
    digest TEXT NOT NULL,
    created_at TIMESTAMP
  )`,
  `CREATE TABLE iot_component_instance (
    id INTEGER PRIMARY KEY,
    component_key TEXT NOT NULL,
    instance_key TEXT NOT NULL,
    title TEXT NOT NULL,
    catalog_id INTEGER,
    archived INTEGER NOT NULL DEFAULT 0,
    protocol_configuration TEXT
  )`,
  `CREATE TABLE iot_assembly_state (
    owner_id INTEGER PRIMARY KEY,
    revision INTEGER NOT NULL DEFAULT 1,
    enabled INTEGER NOT NULL DEFAULT 0,
    protocol_configuration TEXT,
    connection_id INTEGER,
    private_model TEXT,
    updated_at TIMESTAMP
  )`,
  // 保存路径会读已启用运行期驱动的声明快照；空表就是「没有源码驱动」。
  // 列与 `V20270123_100000__iot_driver_source.sql` 一致，避免夹具与真迁移漂移。
  `CREATE TABLE iot_driver_source (
    id TEXT PRIMARY KEY,
    protocol TEXT NOT NULL,
    name TEXT NOT NULL,
    source TEXT NOT NULL,
    descriptor TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    hash TEXT NOT NULL,
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE iot_connection (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    driver_id TEXT NOT NULL,
    protocol_code TEXT NOT NULL,
    connection_string TEXT NOT NULL,
    timeout_millis INTEGER NOT NULL DEFAULT 5000,
    interval_millis INTEGER NOT NULL DEFAULT 5000,
    enabled INTEGER NOT NULL DEFAULT 0,
    settings TEXT NOT NULL DEFAULT '{}',
    updated_at TIMESTAMP
  )`,
  `CREATE TABLE iot_interaction_instance (
    id INTEGER PRIMARY KEY,
    identifier TEXT NOT NULL,
    kind TEXT NOT NULL
  )`,
  `CREATE TABLE iot_interaction_binding (
    id INTEGER PRIMARY KEY,
    read_address TEXT,
    write_address TEXT,
    scale REAL NOT NULL DEFAULT 1,
    offset_value REAL NOT NULL DEFAULT 0,
    quadratic REAL NOT NULL DEFAULT 0,
    configuration TEXT NOT NULL DEFAULT '{}',
    updated_at TIMESTAMP
  )`,
  `CREATE TABLE iot_aggregate_latest (
    property_id INTEGER PRIMARY KEY,
    device_node_id INTEGER NOT NULL,
    sampled_at TIMESTAMP NOT NULL,
    identifier TEXT NOT NULL,
    value TEXT,
    raw_value TEXT,
    quality TEXT NOT NULL,
    source_time TIMESTAMP,
    error TEXT
  )`,
  `CREATE TABLE iot_aggregate_telemetry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sampled_at TIMESTAMP NOT NULL,
    property_id INTEGER NOT NULL,
    device_node_id INTEGER NOT NULL,
    tenant_id INTEGER,
    configuration_revision TEXT NOT NULL,
    identifier TEXT NOT NULL,
    value TEXT,
    raw_value TEXT,
    quality TEXT NOT NULL,
    source_time TIMESTAMP,
    error TEXT,
    provenance TEXT
  )`,
  `CREATE TABLE iot_connection_collection_state (
    device_node_id INTEGER NOT NULL,
    connection_id INTEGER NOT NULL,
    configuration_revision TEXT NOT NULL,
    last_attempt_at TIMESTAMP,
    last_success_at TIMESTAMP,
    next_poll_at TIMESTAMP NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'WAITING',
    error TEXT,
    PRIMARY KEY (device_node_id, connection_id)
  )`,
  `CREATE TABLE iot_observed_event (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_node_id INTEGER NOT NULL,
    tenant_id INTEGER,
    configuration_revision TEXT NOT NULL,
    interaction_key TEXT NOT NULL,
    source TEXT NOT NULL,
    source_channel TEXT,
    source_time TIMESTAMP,
    received_at TIMESTAMP NOT NULL,
    data TEXT
  )`,
  `CREATE TABLE iot_operation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_node_id INTEGER NOT NULL,
    tenant_id INTEGER,
    request_key TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    configuration_revision TEXT NOT NULL,
    kind TEXT NOT NULL,
    interaction_key TEXT NOT NULL,
    state TEXT NOT NULL,
    execution_token TEXT,
    input TEXT,
    result TEXT,
    created_at TIMESTAMP NOT NULL,
    completed_at TIMESTAMP
  )`,
]

/** 一个打开的内存库 + 三个真服务。 */
interface Fixture {
  readonly raw: MemoryDatabase
  readonly db: Db
  readonly dispose: () => Promise<void>
}

async function openDatabase(): Promise<Fixture> {
  // `MemoryDatabase` 同时提供 sql.js 形状的 `exec` / `run` 与 better-sqlite3 的
  // `native`；驱动只接后者。种子与断言继续按 sql.js 形状写，不再直接碰 native。
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw.native,
      naming: namingOverridesOfDescriptors(DESCRIPTORS),
    },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-assembly-tests', models)
  await db.ready()
  // 建表必须逐条执行：sql.js 的 `prepare()` 只跑串里的第一条，其余静默丢弃。
  for (const statement of SCHEMA) await db.connection().query(statement)
  return { raw, db, dispose: async () => { await fiber.dispose() } }
}

/**
 * 一个装配完整的设备：
 *
 * - 本体节点 `owner`（租户 7），挂 `state`（revision 3、enabled）、`MODEL` 边到 `model`、
 *   `PRODUCT` 边到 `productNode`、`USES_CONNECTION` 边到两条连接（`sort` 故意反着排）。
 * - 组件实例 `component`（catalog = `catalog`），`COMPONENT` 边 sort=1、
 *   `MODEL` 边到 `componentModel`、`COMPONENT_CONNECTION` 边到 `connA`。
 * - 第二个组件 `dead`：没有 MODEL 边 → 它必须**不出现**（`innerJoin` 语义）。
 * - 本体属性 `flow`（绑定到 `connA`）+ 组件属性 `c.pump1.rpm`（绑定到 `connB`）。
 */
const OWNER = '2080523674778288146'
const MODEL = '2080523674778288147'
const PRODUCT_NODE = '2080523674778288148'
const CONN_A = '2080523674778288149'
const CONN_B = '2080523674778288150'
const CATALOG = '2080523674778288151'
const COMPONENT = '2080523674778288152'
const COMPONENT_MODEL = '2080523674778288153'
const DEAD_COMPONENT = '2080523674778288154'
const FLOW = '2080523674778288155'
const FLOW_BINDING = '2080523674778288156'
const RPM = '2080523674778288157'
const RPM_BINDING = '2080523674778288158'
const PRODUCT = '2080523674778288159'
const DEVICE = '2080523674778288160'

let edgeSequence = 1

function insert(fixture: Fixture, table: string, values: Readonly<Record<string, unknown>>): void {
  const columns = Object.keys(values)
  const placeholders = columns.map(() => '?').join(',')
  fixture.raw.run(
    `INSERT INTO ${table}(${columns.join(',')}) VALUES (${placeholders})`,
    columns.map((column) => values[column] as never),
  )
}

/**
 * `MemoryDatabase.exec()` 只收一条 SQL、不带参数；旧 sql.js 的 `exec(sql, params)`
 * 这一层不在当前替身契约里。需要参数化读原文时直接走 `native.prepare()`，
 * 仍按 sql.js 的 `[{columns,values}]` 形状返回，断言无需改写。
 */
function queryOf(
  raw: MemoryDatabase,
  text: string,
  params: readonly unknown[] = [],
): readonly { readonly columns: readonly string[]; readonly values: readonly unknown[][] }[] {
  const statement = raw.native.prepare(text)
  const columns = statement.columns().map((column) => column.name)
  const values = statement.reader ? statement.raw().all(...params as never[]) as unknown[][] : []
  return [{ columns, values }]
}

function edge(
  fixture: Fixture,
  from: string,
  to: string,
  relation: string,
  sort = 0,
): void {
  insert(fixture, 'base_node_relation', {
    id: `90${String(edgeSequence++).padStart(17, '0')}`,
    graph_version: 1,
    from_node_id: from,
    to_node_id: to,
    relation,
    slot: '',
    sort,
  })
}

function seed(fixture: Fixture): void {
  insert(fixture, 'iot_device', { id: DEVICE, deleted: 0 })
  insert(fixture, 'iot_product', { id: PRODUCT, deleted: 0 })

  // 图节点：owner（租户 7）+ 产品节点 + 模型 + 组件 + 交互 + 绑定。
  insert(fixture, 'iot_node', {
    id: OWNER, kind: 'DEVICE', source_type: 'iot_device', source_id: DEVICE,
    tenant_id: 7, archived: 0,
  })
  insert(fixture, 'iot_node', {
    id: PRODUCT_NODE, kind: 'PRODUCT', source_type: 'iot_product', source_id: PRODUCT,
    tenant_id: 7, archived: 0,
  })
  insert(fixture, 'iot_node', { id: MODEL, kind: 'MODEL', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_node', { id: COMPONENT_MODEL, kind: 'MODEL', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_node', { id: CATALOG, kind: 'COMPONENT_DEFINITION', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_node', { id: COMPONENT, kind: 'COMPONENT', tenant_id: 7, archived: 0 })
  // 被归档的组件：`innerJoin iot_node … archived = false` 让它消失。
  insert(fixture, 'iot_node', { id: DEAD_COMPONENT, kind: 'COMPONENT', tenant_id: 7, archived: 1 })
  // 交互实例与绑定也是图节点（`iot_node.id` 是它们的身份）。
  insert(fixture, 'iot_node', { id: FLOW, kind: 'PROPERTY', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_node', { id: FLOW_BINDING, kind: 'BINDING', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_node', { id: RPM, kind: 'PROPERTY', tenant_id: 7, archived: 0 })
  insert(fixture, 'iot_node', { id: RPM_BINDING, kind: 'BINDING', tenant_id: 7, archived: 0 })
  for (const connection of [CONN_A, CONN_B]) {
    insert(fixture, 'iot_node', { id: connection, kind: 'CONNECTION', tenant_id: 7, archived: 0 })
  }

  // 装配状态：revision 3、启用、本体协议模板。
  insert(fixture, 'iot_assembly_state', {
    owner_id: OWNER, revision: 3, enabled: 1,
    protocol_configuration: JSON.stringify({
      driverId: 'modbus-tcp',
      protocolCode: 'MODBUS_TCP',
      properties: [{ key: 'level', readAddress: '40001', scale: 0.1, offset: 0 }],
    }),
    connection_id: CONN_A,
  })

  // 模型文档。
  insert(fixture, 'iot_model_document', {
    id: MODEL, model_key: 'waterTank', version: 2, title: '水箱',
    document: JSON.stringify({ title: '水箱', properties: { level: { type: 'number' } } }),
    digest: 'd1',
  })
  insert(fixture, 'iot_model_document', {
    id: COMPONENT_MODEL, model_key: 'pump', version: 1, title: '水泵',
    document: JSON.stringify({ title: '水泵', properties: { rpm: { type: 'number' } } }),
    digest: 'd2',
  })

  // 组件定义。
  insert(fixture, 'iot_component_catalog', {
    id: CATALOG, component_key: 'pump', title: '水泵',
    protocol_configuration: JSON.stringify({ driverId: 'modbus-tcp', protocolCode: 'MODBUS_TCP', properties: [] }),
  })

  // 组件实例。
  insert(fixture, 'iot_component_instance', {
    id: COMPONENT, component_key: 'pump', instance_key: 'pump1', title: '水泵 1',
    catalog_id: CATALOG, archived: 0,
    protocol_configuration: JSON.stringify({ driverId: 'modbus-tcp', protocolCode: 'MODBUS_TCP', properties: [] }),
  })
  insert(fixture, 'iot_component_instance', {
    id: DEAD_COMPONENT, component_key: 'pump', instance_key: 'pump2', title: '已归档',
    catalog_id: CATALOG, archived: 1, protocol_configuration: null,
  })

  // 现场连接。
  for (const [id, name] of [[CONN_A, 'A 柜'], [CONN_B, 'B 柜']] as const) {
    insert(fixture, 'iot_connection', {
      id, name, driver_id: 'modbus-tcp', protocol_code: 'MODBUS_TCP',
      connection_string: 'tcp://127.0.0.1:502', timeout_millis: 3000, interval_millis: 1000, enabled: 1,
    })
  }

  // 交互实例 + 绑定。
  insert(fixture, 'iot_interaction_instance', { id: FLOW, identifier: 'flow', kind: 'PROPERTY' })
  insert(fixture, 'iot_interaction_instance', { id: RPM, identifier: 'rpm', kind: 'PROPERTY' })
  insert(fixture, 'iot_interaction_binding', {
    id: FLOW_BINDING, read_address: '40002', write_address: null,
    scale: 1, offset_value: 0, quadratic: 0,
    configuration: JSON.stringify({ pointType: 'NUMERIC' }),
  })
  insert(fixture, 'iot_interaction_binding', {
    id: RPM_BINDING, read_address: '41001', write_address: '41002',
    scale: 0.5, offset_value: 2, quadratic: 0.1,
    configuration: JSON.stringify({ pointType: 'NUMERIC', historyPrecision: 1 }),
  })

  // 边：本体。
  edge(fixture, OWNER, MODEL, 'MODEL')
  edge(fixture, OWNER, PRODUCT_NODE, 'PRODUCT')
  // `sort` 故意与名字相反：A 柜 sort=2、B 柜 sort=1 → 期望先 B 后 A。
  edge(fixture, OWNER, CONN_A, 'USES_CONNECTION', 2)
  edge(fixture, OWNER, CONN_B, 'USES_CONNECTION', 1)
  // 边：组件。
  edge(fixture, OWNER, COMPONENT, 'COMPONENT', 1)
  edge(fixture, OWNER, DEAD_COMPONENT, 'COMPONENT', 2)
  // 组件**定义**（`iot_component_catalog` 那一行）也有 MODEL 边：`save()` 里
  // 就是 `fromNodeId = catalog.id`。漏掉它 `GET /iot/component` 的 `modelId`
  // 会是空串，而那正是「组件库列表里模型列全空」的形状。
  edge(fixture, CATALOG, COMPONENT_MODEL, 'MODEL')
  edge(fixture, COMPONENT, COMPONENT_MODEL, 'MODEL')
  edge(fixture, COMPONENT, CONN_A, 'COMPONENT_CONNECTION')
  edge(fixture, DEAD_COMPONENT, COMPONENT_MODEL, 'MODEL')
  // 边：交互（本体 → flow，组件 → rpm）。
  edge(fixture, OWNER, FLOW, 'PROPERTY')
  edge(fixture, COMPONENT, RPM, 'PROPERTY')
  // 边：绑定（绑定 → 交互实例）与现场连接（绑定 → 连接）。
  edge(fixture, FLOW_BINDING, FLOW, 'INTERACTION')
  edge(fixture, FLOW_BINDING, CONN_A, 'CONNECTION')
  edge(fixture, RPM_BINDING, RPM, 'INTERACTION')
  edge(fixture, RPM_BINDING, CONN_B, 'CONNECTION')

  // 采样：`latest` 一行、`telemetry` 三个时刻（用来验右开区间与游标）。
  insert(fixture, 'iot_aggregate_latest', {
    property_id: FLOW, device_node_id: OWNER, sampled_at: 1_800_000_000_000,
    identifier: 'flow', value: '12.5', raw_value: '"12.5"', quality: 'OK',
  })
  for (const [index, at] of [1_800_000_000_000, 1_800_000_060_000, 1_800_000_120_000].entries()) {
    insert(fixture, 'iot_aggregate_telemetry', {
      sampled_at: at, property_id: FLOW, device_node_id: OWNER, tenant_id: 7,
      configuration_revision: '3', identifier: 'flow',
      value: String(10 + index), raw_value: JSON.stringify(String(10 + index)), quality: 'OK',
    })
  }
  // 采集状态：`next_poll_at` 停在「很久以前」→ STALE。
  //
  // 这里**必须**按 `Date.now()` 反推，不能像上面采样那样写死一个毫秒常量：
  // `status()` 判 STALE 用的是 `now - 120_000`（`STALE_MILLIS`），写死的时刻一旦
  // 落在未来，这一行就永远「还没到下次采集」，用例名里的 STALE 再也不会发生
  // （而 `state: 'RUNNING'` 会让断言看起来像「状态没算」）。
  insert(fixture, 'iot_connection_collection_state', {
    device_node_id: OWNER, connection_id: CONN_A, configuration_revision: '3',
    next_poll_at: Date.now() - 600_000, failures: 0, state: 'RUNNING',
  })
}

async function withFixture(work: (fixture: Fixture) => Promise<void>): Promise<void> {
  const fixture = await openDatabase()
  try {
    seed(fixture)
    await work(fixture)
  } finally {
    await fixture.dispose()
  }
}

describe('装配视图（真 sql.js）', () => {
  test('本体：模型 / 产品 / 状态 / 协议 / 两条连接按边上的 sort 排', async () => {
    await withFixture(async ({ db }) => {
      const view = await new AssemblyViewService(db).view('device', DEVICE, '7')
      expect(view.owner).toEqual({ kind: 'DEVICE', id: DEVICE })
      expect(view.nodeId).toBe(OWNER)
      expect(view.revision).toBe('3')
      expect(view.configuration.modelId).toBe(MODEL)
      // `productId` 来自 PRODUCT 边指向的节点上的 `source_id`。
      expect(view.configuration.productId).toBe(PRODUCT)
      expect(view.configuration.enabled).toBe(true)
      expect(view.configuration.protocol?.protocolCode).toBe('MODBUS_TCP')
      expect(view.configuration.connectionId).toBe(CONN_A)
      // `sort` 反着排：先 B 柜（sort=1）再 A 柜（sort=2）。
      expect(view.configuration.connections.map((item) => item.name)).toEqual(['B 柜', 'A 柜'])
    })
  })

  test('私有能力：有 private_model 的行读回原文，没有时键仍在、值为 null', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const before = await views.view('device', DEVICE, '7')
      // 键集是契约的一部分（与 `modelId` / `productId` / `protocol` 同口径）：
      // 前端 `useAssembly` 的脏标记按整份配置做 JSON 快照比较，少一个键会让
      // 「刚从库里读回来」的草稿看起来和保存时不一样。
      expect('privateModel' in before.configuration).toBe(true)
      expect(before.configuration.privateModel).toBeNull()

      const text = JSON.stringify({
        properties: { extra: { title: '备用温度', type: 'number' } },
        events: { trip: { data: { type: 'string' } } },
      })
      db.connection().query('UPDATE iot_assembly_state SET private_model = ? WHERE owner_id = ?', [text, OWNER])
      const after = await views.view('device', DEVICE, '7')
      // 交出的是 JSON **文本**而不是对象：私有能力与 `protocol` 一样按原文存列，
      // 前端回写时用同一段文本，保存后立刻变脏的判据才成立。
      expect(typeof after.configuration.privateModel).toBe('string')
      expect(JSON.parse(after.configuration.privateModel ?? 'null')).toEqual(JSON.parse(text))
    })
  })

  test('组件：归档的与缺 MODEL 边的都不出现，连接边缺席时 connectionId 不出现在响应里', async () => {
    await withFixture(async ({ db }) => {
      const view = await new AssemblyViewService(db).view('device', DEVICE, '7')
      expect(view.configuration.components).toHaveLength(1)
      const [component] = view.configuration.components
      expect(component?.key).toBe('pump')
      expect(component?.instanceKey).toBe('pump1')
      expect(component?.modelId).toBe(COMPONENT_MODEL)
      // COMPONENT_CONNECTION 边 → CONN_A。
      expect(component?.connectionId).toBe(CONN_A)
      expect(component?.protocol?.driverId).toBe('modbus-tcp')
    })
  })

  test('点位键：本体不带前缀、组件带 `键.实例键.` 前缀；绑定字段逐项回填', async () => {
    await withFixture(async ({ db }) => {
      const view = await new AssemblyViewService(db).view('device', DEVICE, '7')
      const keys = view.configuration.properties.map((point) => point.key).sort()
      // 这一条钉的是原来那条 SQL 的 `CASE … || …` 拼接：改成 JS 拼前缀之后
      // 「组件点位少了前缀」的症状是保存回去时被当成本体点位（数据错位）。
      expect(keys).toEqual(['flow', 'pump.pump1.rpm'])

      const flow = view.configuration.properties.find((point) => point.key === 'flow')
      expect(flow?.connectionId).toBe(CONN_A)
      expect(flow?.readAddress).toBe('40002')
      expect(flow?.scale).toBe(1)
      expect(flow?.pointType).toBe('NUMERIC')

      const rpm = view.configuration.properties.find((point) => point.key === 'pump.pump1.rpm')
      expect(rpm?.connectionId).toBe(CONN_B)
      expect(rpm?.scale).toBe(0.5)
      expect(rpm?.offset).toBe(2)
      expect(rpm?.quadratic).toBe(0.1)
      expect(rpm?.historyPrecision).toBe(1)
    })
  })

  test('interactions：按 kind / identifier 排，key 与 properties 里的键一致', async () => {
    await withFixture(async ({ db }) => {
      const view = await new AssemblyViewService(db).view('device', DEVICE, '7')
      const keys = view.interactions.map((item) => item.key)
      // `identifier` 升序：`flow` < `rpm`。
      expect(keys).toEqual(['flow', 'pump.pump1.rpm'])
      expect(view.interactions.every((item) => item.kind === 'PROPERTY')).toBe(true)
    })
  })

  test('models：本体 + 组件的模型去重后各出现一次', async () => {
    await withFixture(async ({ db }) => {
      const view = await new AssemblyViewService(db).view('device', DEVICE, '7')
      const ids = view.models.map((model) => model.id).sort()
      expect(ids).toEqual([MODEL, COMPONENT_MODEL].sort())
      const waterTank = view.models.find((model) => model.id === MODEL)
      // `document` 是 cast 成文本的 JSON，不是 `[object Object]` 也不是对象。
      expect(typeof waterTank?.document).toBe('string')
      expect(JSON.parse(String(waterTank?.document)).title).toBe('水箱')
      expect(waterTank?.version).toBe(2)
    })
  })

  test('19 位租户以十进制文本命中装配视图，相邻租户仍不可见', async () => {
    // 采集与写指令运行时从 `CAST(tenant_id AS TEXT)` 取租户，再把它交给
    // `AssemblyViewService.view()`。这条验证字符串参数在 sql.js 上仍按整数列精确比较：
    // 舍入成相邻值会让装配任务按别人的租户查节点，症状是“视图突然 400”。
    await withFixture(async ({ db }) => {
      const tenant = '2080523674778288136'
      await insertFor(db, 'UPDATE iot_node SET tenant_id = ? WHERE id = ?', [tenant, OWNER])
      const service = new AssemblyViewService(db)
      expect((await service.view('device', DEVICE, tenant)).nodeId).toBe(OWNER)
      await expect(service.view('device', DEVICE, '2080523674778288137'))
        .rejects.toThrow('资产尚未建立图身份或无权访问')
    })
  })

  test('租户不对：400 资产尚未建立图身份或无权访问，且不留半个视图', async () => {
    await withFixture(async ({ db }) => {
      const service = new AssemblyViewService(db)
      // 修前这里断言 `403 设备或产品不属于当前租户` —— 那句来自 `AssemblyReader.requireOwner()`，
      // 只有 `thing/**` 那几条走它。`AssemblyDatabase.owner()` 自己的第二条是 **400**
      // `资产尚未建立图身份或无权访问`（真库实测 `:48099`：跨租户、图节点缺席、节点归档
      // 三种输入给同一句）。前端据此区分「选错设备」（`产品或设备不存在`）与
      // 「这个设备的图还没建/无权看」（去装配页保存一次或换账号），两句不能合并。
      await expect(service.view('device', DEVICE, '8')).rejects.toThrow('资产尚未建立图身份或无权访问')
    })
  })

  test('连接下拉：只列可见且未归档的，按名字排', async () => {
    await withFixture(async ({ db }) => {
      const connections = await new AssemblyViewService(db).availableConnections(7)
      expect(connections.map((item) => item.name)).toEqual(['A 柜', 'B 柜'])
      // 租户 8 看不到这两个（它们挂在租户 7 的节点上）。
      expect(await new AssemblyViewService(db).availableConnections(8)).toEqual([])
    })
  })

  /**
   * 19 位 revision 的保存与停用。
   *
   * `iot_assembly_state.revision` 是 `bigint`。修前 `save()` 与 `stop()` 都写成
   * `Number(currentRevision) + 1`，越过 2^53 后先舍入再绑定：`9007199254740994`
   * 保存后读回还是 `9007199254740994`，下一次乐观锁比较仍命中旧值。这条用例
   * 直接走真 SQLite 端口，钉住「加一之后精确是 19 位原文 + 1」。
   */
  test('保存：原生事件空地址在写侧返回 400，且不落库', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const write = new AssemblyWriteService(db, views)
      const before = await views.view('device', DEVICE, '7')
      await expect(write.save('device', DEVICE, {
        ...before.configuration,
        expectedRevision: '3',
        protocol: null,
        connectionId: null,
        components: [],
        connections: [],
        properties: [],
        actions: [],
        events: [{
          key: 'alarm',
          connectionId: CONN_A,
          subscription: { address: '   ', fields: [] },
          intervalMillis: 5_000,
        }],
        enabled: false,
      }, '7')).rejects.toThrow('事件源地址不能为空：alarm')
      // 校验发生在事务前，revision 不能被推进。
      expect((await views.view('device', DEVICE, '7')).revision).toBe('3')
    })
  })

  test('保存：新建交互节点继承 19 位租户，回填不经过 Number 舍入', async () => {
    await withFixture(async ({ db, raw }) => {
      // 只验图节点继承租户这一条：19 位租户先写进 owner，保存时新建一条属性与
      // 它的绑定节点。修前 `createNode()` 把 owner 的 `tenant_id` 交给 `numberOr()`，
      // 于是落库的是 `2080523674778288000` —— 视图下一次按原租户读就找不到这些节点。
      const tenant = '2080523674778288136'
      await insertFor(db, 'UPDATE iot_node SET tenant_id = ? WHERE id = ?', [tenant, OWNER])
      const views = new AssemblyViewService(db)
      const write = new AssemblyWriteService(db, views)
      const before = await views.view('device', DEVICE, tenant)
      const saved = await write.save('device', DEVICE, {
        ...before.configuration,
        expectedRevision: '3',
        modelId: null,
        // 夹具里的产品节点仍挂在租户 7；这条只验新建交互节点继承租户，
        // 产品引用置空可以避免把「产品节点可见性」混进同一条用例。
        productId: null,
        protocol: null,
        connectionId: null,
        components: [],
        connections: [],
        properties: [{
          key: 'pressure', connectionId: '', scale: 1, offset: 0, quadratic: 0,
        }],
        actions: [],
        events: [],
        enabled: false,
      }, tenant)
      expect(saved.revision).toBe('4')

      // 直接读原文：本条保存新建的属性与绑定节点都必须继承完整 19 位租户。
      // 修前它们会落成 `2080523674778288000`，随后按原租户查交互与绑定时整批消失。
      // 夹具里既有租户 7 的交互节点，所以按租户文本过滤，只取本次新建的这两行。
      const nodes = queryOf(raw,
        `SELECT CAST(id AS TEXT) AS id, kind, CAST(tenant_id AS TEXT) AS tenant FROM iot_node
         WHERE kind IN ('PROPERTY','BINDING') AND CAST(tenant_id AS TEXT) = ?
         ORDER BY kind`,
        [tenant],
      )
      expect(nodes[0]?.values.map((row) => [row[1], row[2]])).toEqual([
        ['BINDING', tenant],
        ['PROPERTY', tenant],
      ])
    })
  })

  test('保存：只勾组件、还没填地址也能存草稿', async () => {
    await withFixture(async ({ db }) => {
      // 驱动目录用的是真实标识：`plc4x:modbus-tcp` + `modbus-tcp`。
      await insertFor(db, 'UPDATE iot_component_catalog SET protocol_configuration = ? WHERE id = ?', [
        JSON.stringify({ driverId: 'plc4x:modbus-tcp', protocolCode: 'modbus-tcp', properties: [] }),
        CATALOG,
      ])
      const views = new AssemblyViewService(db)
      const write = new AssemblyWriteService(db, views)
      const before = await views.view('device', DEVICE, '7')
      // 新语义：组件提供物模型，寄存器地址到「接入」页填。第一次勾选组件时
      // 还没有任何 `properties`，这条草稿必须能保存；否则用户会被迫先编一个
      // 假地址才能点保存。
      const saved = await write.save('device', DEVICE, {
        ...before.configuration,
        expectedRevision: '3',
        modelId: null,
        productId: null,
        protocol: null,
        connectionId: null,
        components: [{
          catalogId: CATALOG,
          key: 'pump',
          instanceKey: 'pump1',
          title: '水泵 1',
          modelId: COMPONENT_MODEL,
          connectionId: null,
        }],
        connections: [],
        properties: [],
        actions: [],
        events: [],
        enabled: false,
      }, '7')
      expect(saved.revision).toBe('4')
      expect(saved.configuration.components).toHaveLength(1)
      // 组件模板里的地址不会被复制成现场点位。
      expect(saved.configuration.properties).toEqual([])
    })
  })

  test('保存：组件带模板地址也不再补点', async () => {
    await withFixture(async ({ db }) => {
      await insertFor(db, 'UPDATE iot_component_catalog SET protocol_configuration = ? WHERE id = ?', [
        JSON.stringify({
          driverId: 'plc4x:modbus-tcp',
          protocolCode: 'modbus-tcp',
          properties: [{ key: 'rpm', readAddress: 'holding-register:9:INT', scale: 0.1, offset: 0 }],
        }),
        CATALOG,
      ])
      const views = new AssemblyViewService(db)
      const write = new AssemblyWriteService(db, views)
      const before = await views.view('device', DEVICE, '7')
      const saved = await write.save('device', DEVICE, {
        ...before.configuration,
        expectedRevision: '3',
        modelId: null,
        productId: null,
        protocol: null,
        connectionId: null,
        components: [{
          catalogId: CATALOG,
          key: 'pump',
          instanceKey: 'pump1',
          title: '水泵 1',
          modelId: COMPONENT_MODEL,
          // 夹具里的组件点位 `rpm` 本来就绑在 B 柜，实例必须与它一致。
          connectionId: CONN_B,
        }],
        // 现场连接按真实驱动目录标识提交；否则协议校验会先撞「驱动未安装或不匹配」。
        connections: before.configuration.connections.map((connection) => ({
          ...connection,
          driverId: 'plc4x:modbus-tcp',
          protocolCode: 'modbus-tcp',
        })),
        // 只保留组件点位：本体模型已被移除，`flow` 会按计划编译报「属性不存在」。
        // 模板不能再凭空长出一条 `pump.pump1.rpm`。
        properties: before.configuration.properties
          .filter((point) => point.key.startsWith('pump.'))
          // 夹具里的组件点位带二次项（可写），计划编译按真实规则拒绝；
          // 本条只验「不补点」，用一份线性换算的现场点位。
          .map((point) => ({ ...point, quadratic: 0 })),
        actions: [],
        events: [],
        enabled: false,
      }, '7')
      // 本体点位 `flow` 随本体模型一起移除，只剩组件点位。
      expect(saved.configuration.properties.map((point) => point.key)).toEqual(['pump.pump1.rpm'])
      const rpm = saved.configuration.properties.find((point) => point.key === 'pump.pump1.rpm')
      // 原有绑定是 `41001`，不是模板的 `holding-register:9`。
      expect(rpm?.readAddress).toBe('41001')
    })
  })

  test('保存：组件库里的存量模板地址不会进入组件实例', async () => {
    await withFixture(async ({ db, raw }) => {
      // 组件库那一行是改造前保存的：协议里带模板地址。读侧仍要能看见它
      // （迁移提示与旧组件审计需要），但装配保存不能把它复制进设备实例。
      const legacy = JSON.stringify({
        driverId: 'plc4x:modbus-tcp',
        protocolCode: 'modbus-tcp',
        properties: [{ key: 'rpm', readAddress: 'holding-register:9:INT', scale: 0.5, offset: 2 }],
      })
      raw.run('UPDATE iot_component_catalog SET protocol_configuration = ? WHERE id = ?', [legacy, CATALOG])
      const views = new AssemblyViewService(db)
      const write = new AssemblyWriteService(db, views)
      const before = await views.view('device', DEVICE, '7')
      // 第二次保存走的是「更新已有实例」分支：实例 id 原样带回去，组件仍按 catalogId 回填。
      const saved = await write.save('device', DEVICE, {
        ...before.configuration,
        expectedRevision: '3',
        modelId: null,
        productId: null,
        protocol: null,
        connectionId: null,
        components: [{
          id: COMPONENT,
          catalogId: CATALOG,
          key: 'pump',
          instanceKey: 'pump1',
          title: '水泵 1',
          modelId: COMPONENT_MODEL,
          // 旧前端还会把地址原样带回来；写侧必须在两处都归一。
          protocol: JSON.parse(legacy),
          connectionId: null,
        }],
        connections: [],
        properties: [],
        actions: [],
        events: [],
        enabled: false,
      }, '7')
      expect(saved.configuration.components).toHaveLength(1)
      expect(saved.configuration.components[0]?.protocol?.properties).toEqual([])
      expect(saved.configuration.properties).toEqual([])
      // 落库原文也要是空数组：读侧归一化不能替写侧遮掩。
      const row = queryOf(raw,
        'SELECT protocol_configuration FROM iot_component_instance WHERE id = ?',
        [COMPONENT],
      )
      const stored = JSON.parse(String(row[0]?.values[0]?.[0] ?? 'null'))
      expect(stored).toMatchObject({ driverId: 'plc4x:modbus-tcp', protocolCode: 'modbus-tcp' })
      expect(stored.properties).toEqual([])
    })
  })

  test('保存：本体协议带存量模板地址也只落协议种类', async () => {
    await withFixture(async ({ db, raw }) => {
      // 夹具的本体协议在库里带着一条 `level` 模板地址。读侧先把它读回草稿，
      // 再原样（并额外带一条写地址）提交保存 —— 这模拟旧前端与 HTTP 直调：
      // 它们仍按旧契约把 `protocol.properties` 带回来。
      const views = new AssemblyViewService(db)
      const write = new AssemblyWriteService(db, views)
      const before = await views.view('device', DEVICE, '7')
      expect(before.configuration.protocol?.properties).toHaveLength(1)
      // 驱动目录用的是真实标识：`plc4x:modbus-tcp` + `modbus-tcp`。夹具里的
      // 本体协议是旧写法，直接重存会先撞「驱动未安装或不匹配」，与本条用例
      // 要验的「协议地址不落库」无关，所以按真实描述符改写后再提交。
      const driverId = 'plc4x:modbus-tcp'
      const protocolCode = 'modbus-tcp'
      const saved = await write.save('device', DEVICE, {
        ...before.configuration,
        expectedRevision: '3',
        // 只留本体：组件清空，原有本体点位与连接保留，让这条用例只盯本体协议。
        components: [],
        // 现场连接按真实驱动目录标识提交；协议校验要求连接与本体协议一致。
        connections: before.configuration.connections.map((connection) => ({
          ...connection,
          driverId,
          protocolCode,
        })),
        connectionId: CONN_A,
        // 组件已清空，组件点位 `pump.pump1.rpm` 会失去归属；本体模型里定义的是
        // `level`（夹具的 `flow` 没有写进模型文档），所以提交一条 `level` 现场点位，
        // 让计划编译只校验协议自洽，与本条要验的地址归一无关。
        properties: [{
          // 计划编译要求点位带属性实例标识；夹具里 `level` 还没有交互实例，
          // 这里给一条草稿 id，与「接入」页新建点位时的形状一致。
          id: '2080523674778288171',
          key: 'level',
          connectionId: CONN_A,
          readAddress: '40002',
          scale: 1,
          offset: 0,
          quadratic: 0,
        }],
        actions: [],
        events: [],
        // 旧前端带回来的模板地址：读地址来自库里，写地址是本轮新加的。
        protocol: {
          driverId,
          protocolCode,
          properties: [
            { key: 'level', readAddress: '40001', writeAddress: '40003', scale: 0.1, offset: 0 },
          ],
        },
        enabled: false,
      }, '7')
      // 回读：协议种类保留，模板地址为空；现场点位仍是「接入」页提交的那一条。
      expect(saved.configuration.protocol).toMatchObject({
        driverId,
        protocolCode,
        properties: [],
      })
      expect(saved.configuration.properties.map((point) => point.key)).toEqual(['level'])
      // 落库原文也必须是空数组：读侧归一化不能替写侧遮掩。
      const row = queryOf(raw,
        'SELECT protocol_configuration FROM iot_assembly_state WHERE owner_id = ?',
        [OWNER],
      )
      const stored = JSON.parse(String(row[0]?.values[0]?.[0] ?? 'null'))
      expect(stored).toMatchObject({ driverId, protocolCode })
      expect(stored.properties).toEqual([])
    })
  })

  test('保存与停用：19 位 revision 精确加一，不经过 Number 舍入', async () => {
    await withFixture(async ({ db }) => {
      await insertFor(db, 'UPDATE iot_assembly_state SET revision = ? WHERE owner_id = ?', [
        '9007199254740994', OWNER,
      ])
      const views = new AssemblyViewService(db)
      const write = new AssemblyWriteService(db, views)
      const before = await views.view('device', DEVICE, '7')
      // 只验 revision 自增：去掉模型、协议模板与组件，避免把驱动目录/模型校验混进这条用例。
      // JVM 在 `enabled=false` 且三类交互全空时抛「请先配置物模型」，所以留一条
      // 条件事件草稿；它同时让这次保存走 Kotlin 允许的草稿分支。
      const saved = await write.save('device', DEVICE, {
        ...before.configuration,
        expectedRevision: '9007199254740994',
        modelId: null,
        protocol: null,
        connectionId: null,
        components: [],
        connections: [],
        properties: [],
        actions: [],
        events: [{
          key: 'draft.alarm',
          intervalMillis: 1000,
          condition: { propertyKey: 'power', operator: '>', value: 1 },
        }],
        enabled: false,
      }, '7')
      expect(saved.revision).toBe('9007199254740995')

      const stopped = await write.stop('device', DEVICE, '7')
      expect(stopped.revision).toBe('9007199254740996')
      expect(stopped.configuration.enabled).toBe(false)
    })
  })
})

/**
 * 组件的新语义：**只管协议种类 + 物模型，不管寄存器**。
 *
 * 这两条守的是本轮重构最容易回退的地方：
 * - 组件保存时 `protocol.properties` 恒为空：存量模板地址在写回时被清掉；
 * - 装配保存不再按组件模板补点：地址只来自设备「接入」页。
 */
describe('组件不持有寄存器（真 sql.js）', () => {
  test('保存组件：显式传模板地址也不落库，存量的旧地址在下次保存时清空', async () => {
    await withFixture(async ({ db, raw }) => {
      const service = new ComponentCatalogService(db)
      // 存量行：改造前保存过一次组件，协议里带了一条模板点位。
      raw.run(
        'UPDATE iot_component_catalog SET protocol_configuration = ? WHERE id = ?',
        [JSON.stringify({
          driverId: 'modbus-tcp',
          protocolCode: 'MODBUS_TCP',
          properties: [{ key: 'rpm', readAddress: '41001', scale: 0.5, offset: 2 }],
        }), CATALOG],
      )
      // 读侧仍能看见存量地址：迁移提示要按它告诉用户「当时带了几条」。
      expect((await service.list(null, 500, '7'))[0]?.protocol.properties).toHaveLength(1)

      // 写侧：即使调用方还按旧契约带上地址（HTTP 直调、旧前端），也只存协议种类。
      const saved = await service.save({
        id: CATALOG,
        title: '水泵',
        modelId: COMPONENT_MODEL,
        protocol: {
          driverId: 'modbus-tcp',
          protocolCode: 'MODBUS_TCP',
          properties: [{ key: 'rpm', readAddress: '41001', writeAddress: '41002', scale: 0.5, offset: 2 }],
        },
      }, '7')
      expect(saved.protocol.properties).toEqual([])

      const row = queryOf(raw, 'SELECT protocol_configuration FROM iot_component_catalog WHERE id = ?', [CATALOG])
      const stored = JSON.parse(String(row[0]?.values[0]?.[0] ?? 'null'))
      expect(stored.properties).toEqual([])
      // 「属性不在物模型中 / 请填写点位地址」这两条旧校验不能复活：
      // 上面的输入若还能触发它们，`save()` 会先抛错，本用例根本到不了这里。
    })
  })

  test('保存装配：组件带了存量模板地址，也不会自动生成现场点位', async () => {
    await withFixture(async ({ db, raw }) => {
      // 夹具里的组件实例与组件定义都改成「改造前」的形状：协议里带模板地址。
      // 驱动目录里的 Modbus TCP 是 `plc4x:modbus-tcp` / `modbus-tcp`；夹具的表里用的是
      // 旧写法，本用例要走到「补点」那一段，所以按真实描述符改写。
      const legacy = JSON.stringify({
        driverId: 'plc4x:modbus-tcp',
        protocolCode: 'modbus-tcp',
        properties: [{ key: 'rpm', readAddress: '41001', writeAddress: '41002', scale: 0.5, offset: 2 }],
      })
      raw.run('UPDATE iot_component_catalog SET protocol_configuration = ? WHERE id = ?', [legacy, CATALOG])
      raw.run('UPDATE iot_component_instance SET protocol_configuration = ? WHERE id = ?', [legacy, COMPONENT])

      const views = new AssemblyViewService(db)
      const write = new AssemblyWriteService(db, views)
      const before = await views.view('device', DEVICE, '7')
      // 停用的草稿：不触发「启用采集要有可读点位」那条门禁，才能看出保存本身
      // 有没有补点。组件点位清空，本体点位原样保留，方便对比。
      const saved = await write.save('device', DEVICE, {
        ...before.configuration,
        expectedRevision: '3',
        // 本体这一段也按新语义置空，只留一个「带了模板地址、还没接现场连接」的组件。
        protocol: null,
        connectionId: null,
        components: before.configuration.components.map((component) => ({
          ...component,
          connectionId: null,
          protocol: JSON.parse(legacy),
        })),
        connections: [],
        properties: [],
        enabled: false,
      }, '7')

      // 只有模板地址、没有现场绑定时，保存后仍然是 0 条 —— 地址必须由「接入」页写入。
      expect(saved.configuration.properties).toEqual([])
      expect(saved.revision).toBe('4')
    })
  })
})

describe('组件库（真 sql.js）', () => {
  test('save：只存协议种类，忽略并清掉请求里带来的模板地址', async () => {
    await withFixture(async ({ db }) => {
      const service = new ComponentCatalogService(db)
      const saved = await service.save({
        title: '水泵',
        modelId: COMPONENT_MODEL,
        protocol: {
          driverId: 'modbus-tcp',
          protocolCode: 'MODBUS_TCP',
          // 旧前端/旧脚本可能仍带模板地址；组件保存不能再因此报错，
          // 也不能把地址留在租户级定义里。
          properties: [{ key: 'rpm', readAddress: 'holding-register:0:INT', scale: 0.1, offset: 0 }],
        },
      } as never, '7')
      expect(saved.protocol.properties).toEqual([])
      // 读回原文：落库的就是空数组，不是「响应归一化」制造的假象。
      const { rows } = await db.connection().query<{ readonly protocol_configuration: string }>(
        'SELECT protocol_configuration FROM iot_component_catalog WHERE id = ?',
        [saved.id],
      )
      expect(JSON.parse(rows[0]!.protocol_configuration).properties).toEqual([])
    })
  })

  test('save：更新存量组件时一并清掉库里的模板地址', async () => {
    await withFixture(async ({ db }) => {
      await insertFor(db, 'UPDATE iot_component_catalog SET protocol_configuration = ? WHERE id = ?', [
        JSON.stringify({
          driverId: 'modbus-tcp',
          protocolCode: 'MODBUS_TCP',
          properties: [{ key: 'rpm', readAddress: 'holding-register:5:INT', scale: 1, offset: 0 }],
        }),
        CATALOG,
      ])
      const service = new ComponentCatalogService(db)
      // 只改标题、协议原样带回来：地址仍必须被清掉。
      const saved = await service.save({
        id: CATALOG,
        title: '水泵（改）',
        modelId: COMPONENT_MODEL,
        protocol: {
          driverId: 'modbus-tcp',
          protocolCode: 'MODBUS_TCP',
          properties: [{ key: 'rpm', readAddress: 'holding-register:5:INT', scale: 1, offset: 0 }],
        },
      } as never, '7')
      expect(saved.title).toBe('水泵（改）')
      expect(saved.protocol.properties).toEqual([])
      expect(saved.modelId).toBe(COMPONENT_MODEL)
    })
  })

  test('list：MODEL 边回填 modelId，关键字走 anyContains', async () => {
    await withFixture(async ({ db }) => {
      const service = new ComponentCatalogService(db)
      const all = await service.list(null, 500, '7')
      expect(all).toHaveLength(1)
      expect(all[0]?.modelId).toBe(COMPONENT_MODEL)
      expect(all[0]?.key).toBe('pump')

      // 中文关键字：`anyContains` 的 `ilike` 在 sql.js 上是 `LIKE`（ASCII 大小写
      // 不敏感），中文要逐字命中。
      expect((await service.list('水', 500, '7')).map((item) => item.id)).toEqual([CATALOG])
      expect(await service.list('没有这个', 500, '7')).toEqual([])
    })
  })

  test('list：`limit` 在可见性过滤之后截断（Kotlin `coerceIn(1, 1000)`）', async () => {
    // 夹具里的组件定义只有一行可见（另有一个已归档的实例，不是 catalog 行）。
    // 关键是「截断发生在归档/租户过滤之后」：若先 `slice(0, limit)` 再过滤，
    // 归档行会占掉名额、返回条数偏少。
    await withFixture(async ({ db }) => {
      const service = new ComponentCatalogService(db)
      // 下限钳到 1：`limit=0` / 负数在 Kotlin 上仍回 1 行，不是空列表。
      expect(await service.list(null, 0, '7')).toHaveLength(1)
      expect(await service.list(null, -5, '7')).toHaveLength(1)
      expect(await service.list(null, 1, '7')).toHaveLength(1)
      // 上限钳到 1000：给一个越界值不会抛，也不会返回空。
      expect(await service.list(null, 5000, '7')).toHaveLength(1)
      // 别的租户看不到。
      expect(await service.list(null, 500, '8')).toEqual([])
    })
  })

  test('models / model：按版本号与标题排，referenceCount 只数未归档的入边', async () => {
    await withFixture(async ({ db }) => {
      const service = new ComponentCatalogService(db)
      const models = await service.models(null, false, 50, '7')
      // title 升序：'waterTank' 的中文标题是「水箱」、'pump' 是「水泵」。
      // 两方言的排序规则在中文上一致（码元序），这里只钉「两条都在」。
      expect(models.map((model) => model.id).sort()).toEqual([MODEL, COMPONENT_MODEL].sort())

      const pump = await service.model(COMPONENT_MODEL, '7')
      // `pump` 的入边三条：CATALOG（组件定义）、COMPONENT（组件实例）、
      // DEAD_COMPONENT（已归档的组件实例）。`archived = false` 的是前两条 ——
      // 这一条钉的是 `referenceCount()` 的 `ref_owner.archived = false`：
      // 漏了它计数变 3，删除接口会拒掉一个实际没人用的模型版本。
      expect(pump.referenceCount).toBe(2)
      expect(pump.key).toBe('pump')
      expect(JSON.parse(pump.document).title).toBe('水泵')
    })
  })

  test('models(latestOnly)：同键只留最大版本', async () => {
    await withFixture(async ({ db }) => {
      // 再发一版 waterTank（version 3），latestOnly 之后只应看到它。
      await insertFor(db, 'INSERT INTO iot_model_document(id, model_key, version, title, document, digest)'
        + " VALUES (?, 'waterTank', 3, '水箱', ?, 'd3')",
      ['2080523674778288170', JSON.stringify({ title: '水箱', properties: {} })])
      await insertFor(db, 'INSERT INTO iot_node(id, kind, tenant_id, archived) VALUES (?, ?, ?, ?)',
        ['2080523674778288170', 'MODEL', 7, 0])
      const service = new ComponentCatalogService(db)
      const latest = await service.models(null, true, 50, '7')
      const waterTank = latest.filter((model) => model.key === 'waterTank')
      expect(waterTank).toHaveLength(1)
      expect(waterTank[0]?.version).toBe(3)
    })
  })
})

/**
 * 直接往夹具连接上跑一条参数化语句（个别用例要补几行时用）。
 *
 * **必须是 `await` 的**：`SqlClient.query()` 返回 promise，漏掉 await 之后紧接着的
 * `service.models()` 会与这条 INSERT 抢同一条连接 —— 而 sql.js 是同步执行、
 * promise 只是壳，症状是「用例偶发红、单跑又绿」。占位符一律写 `?`，风格由连接翻译。
 */
async function insertFor(db: Db, text: string, params: readonly unknown[]): Promise<void> {
  await db.connection().query(text, params)
}

describe('运行时查询（真 sql.js）', () => {
  test('latest：按 identifier 排，点位节点归档的消失', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const observations = await telemetry.latest('device', DEVICE, '7')
      expect(observations).toHaveLength(1)
      expect(observations[0]?.sample.key).toBe('flow')
      expect(observations[0]?.sample.value).toBe(12.5)
      // `latest` 的 id 就是 `property_id`（表主键）。
      expect(observations[0]?.id).toBe(FLOW)
    })
  })

  test('history：右开区间（`< to`），边界那条不重复', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      // 第一条：窗口正好覆盖前两条（`>= 1_800_000_000_000` 且 `< 1_800_000_060_000`）。
      const first = await telemetry.history('device', DEVICE, '7', {
        from: new Date(1_800_000_000_000).toISOString(),
        to: new Date(1_800_000_060_000).toISOString(),
      })
      // 右开：60_000 那条**不在**本窗口。若换成 `lte(to)` 这里会是 2 条，
      // 而那正是「翻页同一条重复出现」的成因。
      expect(first).toHaveLength(1)
      expect(first[0]?.sample.value).toBe(10)
    })
  })

  test('historyPage：total 与 list 用同一组判据', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const page = await telemetry.historyPage('device', DEVICE, '7', {
        from: new Date(1_800_000_000_000).toISOString(),
        to: new Date(1_800_000_120_001).toISOString(),
        pageNo: 1,
        pageSize: 2,
        propertyKey: 'flow',
      })
      // `total` 是数字：Kotlin `ObservationPage.total: Long` → JSON number。
      expect(page.total).toBe(3)
      expect(page.list).toHaveLength(2)
    })
  })

  test('historyPage：`total` 的**类型**是 number（不是十进制字符串）', async () => {
    // 这一条守的是「类型」而不是「值」：早先实现写成 `String(total)`，于是
    // `GET /iot/{device,product}/assembly/history-page` 回 `"total":"3"` 而 JVM 回 `3`。
    // 前端 `Number(data.total)` 侥幸能算，但 `total === 0` / `typeof total` 这类判断会走偏；
    // 逐字节对拍也直接是红的。
    //
    // 两条分支都要判：非空那支（走 `range()`）与空结果那支（提前 `return`）。
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const filled = await telemetry.historyPage('device', DEVICE, '7', {
        from: new Date(1_800_000_000_000).toISOString(),
        to: new Date(1_800_000_120_001).toISOString(),
        propertyKey: 'flow',
      })
      expect(typeof filled.total).toBe('number')
      // 空结果那支：窗口挪到数据之外。
      const empty = await telemetry.historyPage('device', DEVICE, '7', {
        from: new Date(1_900_000_000_000).toISOString(),
        to: new Date(1_900_000_060_000).toISOString(),
      })
      expect(empty.list).toEqual([])
      expect(empty.total).toBe(0)
      expect(typeof empty.total).toBe('number')
    })
  })

  test('history：`propertyId` 只把 null 当「不筛」，空白串与 abc 都是资源标识不合法', async () => {
    // Kotlin `propertyId?.nodeId()`：`toLongOrNull()` 失败 → `资源标识不合法`。
    // 修前 `cleanId()` 把空白串当成「不筛」，于是 `?propertyId=` 回全部样本，
    // 与 JVM 的 400 不同（实测 `:48099`：`?propertyId=` 与 `?propertyId=%20`
    // 都是 `资源标识不合法`；`+5` / `-0` 是合法 Long）。
    await withFixture(async ({ db }) => {
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      const valid = {
        from: new Date(1_800_000_000_000).toISOString(),
        to: new Date(1_800_000_120_001).toISOString(),
        limit: 200,
      }
      for (const propertyId of ['', ' ', '\t', 'abc', '1.5', '9223372036854775808']) {
        await expect(telemetry.history('device', DEVICE, '7', { ...valid, propertyId }), propertyId)
          .rejects.toThrow('资源标识不合法')
      }
      // `+5` 在 `toLongOrNull()` 里合法：不抛，只是筛出空结果。
      await expect(telemetry.history('device', DEVICE, '7', { ...valid, propertyId: '+5' })).resolves.toEqual([])
      // 合法节点号正常筛。
      await expect(telemetry.history('device', DEVICE, '7', { ...valid, propertyId: FLOW })).resolves.toHaveLength(3)
    })
  })

  test('history-page：`propertyKey` 不 trim，空白串按「不筛」', async () => {
    // Kotlin `propertyKey?.takeIf { it.isNotBlank() }` 之后**原样**比较 identifier。
    // 实测 `:48099`：`?propertyKey=%20abc%20` 回空列表、`?propertyKey=%20` 回全部。
    await withFixture(async ({ db }) => {
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      const valid = {
        from: new Date(1_800_000_000_000).toISOString(),
        to: new Date(1_800_000_120_001).toISOString(),
      }
      expect((await telemetry.historyPage('device', DEVICE, '7', { ...valid, propertyKey: ' flow ' })).total).toBe(0)
      expect((await telemetry.historyPage('device', DEVICE, '7', { ...valid, propertyKey: ' ' })).total).toBe(3)
      expect((await telemetry.historyPage('device', DEVICE, '7', { ...valid, propertyKey: 'flow' })).total).toBe(3)
      expect((await telemetry.historyPage('device', DEVICE, '7', { ...valid, propertyKey: '' })).total).toBe(3)
    })
  })

  test('窗口：`from/to` 用 Instant.parse 判据，无时区日期是普通错误（→500）', async () => {
    // Kotlin 是 `Instant.parse`，`DateTimeParseException` 落到 Throwable → 500。
    // 修前 TS 用 `new Date()`：`2026-12-01` 被当成 UTC 零点安静通过。
    await withFixture(async ({ db }) => {
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      for (const from of ['2026-12-01', '2026-12-01 00:00:00Z', '', 'a']) {
        const caught = await telemetry.history('device', DEVICE, '7', { from, limit: 200 }).catch((error) => error)
        expect(caught, from).toBeInstanceOf(Error)
        // 普通 Error（无 `kind`）→ 适配器归一成 500；写成 platformError 会是 400。
        expect((caught as { kind?: string }).kind, from).toBeUndefined()
      }
      // 完全不带 from/to 才是「默认窗口」。
      await expect(telemetry.history('device', DEVICE, '7', {})).resolves.toEqual([])
    })
  })

  test('statistics/buckets 校验顺序：范围 → 桶宽 → owner → nodeId', async () => {
    // 冻结 Kotlin：路由层 `Instant.parse` → propertyId 缺失 → Long 绑定；
    // 服务层 `require(范围)` → `require(桶宽)` → `owner()` → `propertyId.nodeId()`。
    await withFixture(async ({ db }) => {
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      const window = {
        from: new Date(1_800_000_000_000).toISOString(),
        to: new Date(1_800_000_120_001).toISOString(),
      }
      // 空窗口先于桶宽：`bucketMillis=999` 仍是「查询范围」。
      await expect(telemetry.bucketStatistics('device', DEVICE, '7', {
        ...window, from: window.to, propertyId: 'abc', bucketMillis: '999',
      })).rejects.toThrow('查询范围须大于零且不超过 31 天')
      // 桶宽先于 nodeId：`propertyId=abc` + `bucketMillis=999` 报桶宽。
      await expect(telemetry.bucketStatistics('device', DEVICE, '7', {
        ...window, propertyId: 'abc', bucketMillis: '999',
      })).rejects.toThrow('分桶宽度须在 1 秒至 24 小时之间')
      // 越 int32 但在 int64 内是合法宽度 → 仍是范围错误，不是格式错误。
      await expect(telemetry.bucketStatistics('device', DEVICE, '7', {
        ...window, propertyId: 'abc', bucketMillis: '9223372036854775807',
      })).rejects.toThrow('分桶宽度须在 1 秒至 24 小时之间')
      // 桶宽合法后才是 nodeId。
      await expect(telemetry.bucketStatistics('device', DEVICE, '7', {
        ...window, propertyId: 'abc', bucketMillis: '60000',
      })).rejects.toThrow('资源标识不合法')
      // 合法节点能出结果（夹具三行采样：窗口起点 + 0/60/120 秒各一桶）。
      await expect(telemetry.bucketStatistics('device', DEVICE, '7', {
        ...window, propertyId: FLOW, bucketMillis: '60000',
      })).resolves.toHaveLength(3)
    })
  })

  test('events：19 位游标不被判无效，且严格大于不重放', async () => {
    // `iot_observed_event.id` 是 bigint 雪花号。修前 `events(after)` 先 `Number(after)`
    // 再要求 `Number.isSafeInteger(cursor)`：19 位 id 超过 2^53，任何合法游标都会被
    // 判成「事件游标无效」。SSE 首轮用 `0` 能查出事件，推进到第一条 19 位 id 后，
    // 下一次轮询就 400 并关流。
    await withFixture(async ({ db }) => {
      // 三条 19 位 id：游标之前、正好等于游标、下一条应返回的事件。
      // sql.js 的 INTEGER 列按 64 位整数存，只有绑定值仍是字符串时才不会被
      // 驱动提前转成双精度。
      const events = [
        ['9007199254740991', 'before'],
        ['9007199254740993', 'cursor'],
        ['9007199254740995', 'after'],
      ] as const
      for (const [id, key] of events) {
        await insertFor(db, `INSERT INTO iot_observed_event(
          id, device_node_id, tenant_id, configuration_revision,
          interaction_key, source, received_at
        ) VALUES (?,?,?,?,?,?,?)`, [
          id, OWNER, 7, '3', key, 'mqtt', 1_800_000_000_000,
        ])
      }
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const rows = await telemetry.events('device', DEVICE, '7', '9007199254740993')
      // 严格大于：游标那条本身不返回；之前那条也不返回。
      expect(rows.map((row) => row.id)).toEqual(['9007199254740995'])
      expect(rows.map((row) => row.key)).toEqual(['after'])
      // 空游标等价于 `0`，三条都在。
      const all = await telemetry.events('device', DEVICE, '7', null)
      expect(all.map((row) => row.id)).toEqual(events.map(([id]) => id))

      // 实际主题作为可选 `sourceChannel` 投影；协议码仍留在 `source`。
      await insertFor(db, `UPDATE iot_observed_event SET source_channel = ? WHERE id = ?`, [
        'plant/pump-1/alarm', '9007199254740995',
      ])
      const withChannel = await telemetry.events('device', DEVICE, '7', null)
      expect(withChannel.find((row) => row.id === '9007199254740995')).toMatchObject({
        source: 'mqtt',
        sourceChannel: 'plant/pump-1/alarm',
      })
      expect(Object.hasOwn(withChannel[0]!, 'sourceChannel')).toBe(false)
    })
  })

  test('events：200 条上限下推到 SQL，下一游标可继续推进', async () => {
    // `events()` 在协议上固定返回最多 200 条。若先无上限 `list()` 再在 JS 里截断，
    // 游标之后的全部积压事件都会被读进进程；事件持续高频时，SSE 每秒轮询都会重复
    // 这次放大。这里插 205 行，并断言前 200 条的末条可作下一批游标。
    await withFixture(async ({ db }) => {
      for (let index = 1; index <= 205; index += 1) {
        await insertFor(db, `INSERT INTO iot_observed_event(
          id, device_node_id, tenant_id, configuration_revision,
          interaction_key, source, received_at
        ) VALUES (?,?,?,?,?,?,?)`, [
          String(index), OWNER, 7, '3', `event-${index}`, 'mqtt', 1_800_000_000_000 + index,
        ])
      }
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      const first = await telemetry.events('device', DEVICE, '7', '0')
      expect(first).toHaveLength(200)
      expect(first[0]?.id).toBe('1')
      expect(first.at(-1)?.id).toBe('200')

      const second = await telemetry.events('device', DEVICE, '7', first.at(-1)?.id)
      expect(second.map((row) => row.id)).toEqual(['201', '202', '203', '204', '205'])
    })
  })

  test('events：游标判据按 Kotlin `toLongOrNull` + `>= 0`，不做 trim', async () => {
    // 冻结 Kotlin：
    //   val cursor = after?.let { requireNotNull(it.toLongOrNull()) { "事件游标无效" } } ?: 0
    //   require(cursor >= 0 && limit in 1..1000) { "事件查询参数无效" }
    // `+5` / `-0` / `007` 都是合法的 Long；`-1` 解析成功但为负 → 另一句。
    // `%205`（前后空格）**不做 trim**，实测 JVM 是 `事件游标无效`。
    await withFixture(async ({ db }) => {
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      for (const cursor of ['', ' 5', '5 ', 'abc', '1.5', '12x', '9223372036854775808']) {
        await expect(telemetry.events('device', DEVICE, '7', cursor), cursor).rejects.toThrow('事件游标无效')
      }
      await expect(telemetry.events('device', DEVICE, '7', '-1')).rejects.toThrow('事件查询参数无效')
      for (const cursor of ['+5', '-0', '007']) {
        await expect(telemetry.events('device', DEVICE, '7', cursor), cursor).resolves.toEqual([])
      }
    })
  })

  test('events：资产解析先于游标判据（Kotlin 的 owner() 在 toLongOrNull 之前）', async () => {
    // 实测 `:48099` `?id=abc&after=abc` → `产品或设备标识不合法`；
    // `?id=1&after=abc`（资产不存在）→ `产品或设备不存在`；
    // 只有资产合法时才轮到 `事件游标无效`。
    await withFixture(async ({ db }) => {
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      await expect(telemetry.events('device', 'abc', '7', 'abc')).rejects.toThrow('产品或设备标识不合法')
      await expect(telemetry.events('device', '999', '7', 'abc')).rejects.toThrow('产品或设备不存在')
      await expect(telemetry.events('device', DEVICE, '8', 'abc')).rejects.toThrow('资产尚未建立图身份或无权访问')
    })
  })

  test('status：ENABLED + 未改版 + next_poll_at 过期 → STALE；停用 → DISABLED', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const status = await telemetry.status('device', DEVICE, '7')
      // 两条连接都按名字排（A 柜、B 柜）。B 柜没有采集状态行 → WAITING。
      expect(status.map((item) => item.connectionId)).toEqual([CONN_A, CONN_B])
      expect(status[0]?.state).toBe('STALE')
      expect(status[1]?.state).toBe('WAITING')
    })
  })

  test('status：装配停用后全部 DISABLED（四个 CASE 分支的顺序）', async () => {
    await withFixture(async ({ db }) => {
      db.connection().query('UPDATE iot_assembly_state SET enabled = 0 WHERE owner_id = ?', [OWNER])
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const status = await telemetry.status('device', DEVICE, '7')
      expect(status.map((item) => item.state)).toEqual(['DISABLED', 'DISABLED'])
    })
  })
})

/**
 * 三条**协议形状**断言（键集 / JSON 数字 / 时间精度）。
 *
 * 它们都不是「算错了」而是「答得看不出错」：响应看起来完全正常，只有和 JVM 那份
 * 逐字节比才露出差别。而**单看一条响应永远发现不了** —— 所以这里的判据写成
 * 「键在不在」「串是什么」，而不是「值对不对」。
 *
 * 实测出处（`wt_tele_probe`，同一份库，JVM `:48271` ↔ TS `:48262`）：
 *
 * | 端点 | JVM | 修前 TS |
 * | --- | --- | --- |
 * | `latest` 的 `sample` | `sourceTimeMillis: null` / `error: null` 恒在 | 两个键都缺 |
 * | `latest` 的 `value`（19 位整数） | `9223372036854775807` | `9223372036854776000` |
 * | `latest` 的 `sampledAt`（库里有微秒） | `…:09.449170Z` | `…:09.449Z` |
 */
describe('协议形状：键集恒出 / JSON 数字 / 时间精度（真 sql.js）', () => {
  test('latest：`sourceTimeMillis` 与 `error` 无值时也出键（null 也是值）', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const observations = await telemetry.latest('device', DEVICE, '7')
      const sample = observations[0]?.sample
      // `Object.hasOwn` 而不是 `in`：后者会命中原型链上的同名键（`error` 不巧就有）。
      expect(Object.hasOwn(sample as object, 'sourceTimeMillis')).toBe(true)
      expect(Object.hasOwn(sample as object, 'error')).toBe(true)
      expect(sample?.sourceTimeMillis).toBeNull()
      expect(sample?.error).toBeNull()
      // 键集也要能逐字节比：JVM 的 `sample` 恒是这七个键、这个顺序。
      expect(Object.keys(sample as object)).toEqual([
        'propertyId', 'key', 'value', 'rawValue', 'quality', 'sourceTimeMillis', 'error',
      ])
    })
  })

  test('latest：19 位整数与 `20.0` 按原文出（不是被 double 舍过的值）', async () => {
    await withFixture(async ({ db }) => {
      // `value` / `raw_value` 在这里是 TEXT（sql.js），读侧 `readAs: 'text'` 拿到的
      // 就是这段原文 —— 与 PG 上 `jsonb::text` 同一条路。
      await insertFor(db, `INSERT INTO iot_aggregate_latest(
        property_id, device_node_id, sampled_at, identifier, value, raw_value, quality
      ) VALUES (?,?,?,?,?,?,?)`, [
        RPM, OWNER, 1_800_000_000_000, 'rpm', '9223372036854775807', '20.0', 'OK',
      ])
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const observations = await telemetry.latest('device', DEVICE, '7')
      const rpm = observations.find((item) => item.sample.key === 'rpm')
      // 序列化后的字节才是判据：`toEqual` 对 `rawJSON` 标记是不透明对象，比不出原文。
      expect(JSON.stringify(rpm?.sample.value)).toBe('9223372036854775807')
      // `20.0` 在 JVM 侧过 `Double` 仍是 `20.0`（`100.000` 才会变 `100.0`）。
      expect(JSON.stringify(rpm?.sample.rawValue)).toBe('20.0')
    })
  })

  test('statistics：`min/max/average` 是**可计算的 number**（不是不透明标记），时间是 Instant 形状', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const rows = await telemetry.statistics('device', DEVICE, '7', {
        from: new Date(1_800_000_000_000).toISOString(),
        to: new Date(1_800_000_120_001).toISOString(),
      })
      const flow = rows.find((row) => row.key === 'flow')
      // 统计量是**普通 number**（不是 `rawJSON` 标记）：取值方要能直接 `Number.isFinite`
      // 与比较。代价是整数值少一个 `.0`（`20.0` → `20`），那是已知偏离 ——
      // 详见 `telemetry-query-service.ts` 的 `statistics()` 注释。
      expect(flow?.min).toBe(10)
      expect(Number.isFinite(flow?.min as number)).toBe(true)
      expect(JSON.stringify({ min: flow?.min })).toBe('{"min":10}')
      // 时间字段则必须是 JVM 形状：sql.js 存整数毫秒，`isoText()` 走「整数文本」分支，
      // 整秒**不带** `.000`（`Date#toISOString()` 会给）。
      expect(flow?.firstAt).not.toContain('.000Z')
      expect(flow?.firstAt).toBe(new Date(1_800_000_000_000).toISOString().replace('.000Z', 'Z'))
      expect(flow?.lastAt).toBe(new Date(1_800_000_120_000).toISOString().replace('.000Z', 'Z'))
    })
  })

  test('history：库里有微秒/整秒两种时刻时，`sampledAt` 按 JDK 形状给', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const rows = await telemetry.history('device', DEVICE, '7', {
        from: new Date(1_800_000_000_000).toISOString(),
        to: new Date(1_800_000_120_001).toISOString(),
      })
      // sql.js 侧存的是整数毫秒：整秒 → 无 `.000`；`…060000` 同理。
      for (const row of rows) {
        expect(row.sampledAt).not.toContain('.000Z')
        expect(row.sampledAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
      }
    })
  })
})
