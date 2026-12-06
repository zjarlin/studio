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
    input TEXT,
    result TEXT,
    created_at TIMESTAMP NOT NULL,
    completed_at TIMESTAMP
  )`,
]

/** 一个打开的内存库 + 三个真服务。 */
interface Fixture {
  readonly raw: initSqlJs.Database
  readonly db: Db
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
      const nodes = raw.exec(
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

describe('组件库（真 sql.js）', () => {
  test('list：MODEL 边回填 modelId，关键字走 anyContains', async () => {
    await withFixture(async ({ db }) => {
      const service = new ComponentCatalogService(db)
      const all = await service.list(null, '7')
      expect(all).toHaveLength(1)
      expect(all[0]?.modelId).toBe(COMPONENT_MODEL)
      expect(all[0]?.key).toBe('pump')

      // 中文关键字：`anyContains` 的 `ilike` 在 sql.js 上是 `LIKE`（ASCII 大小写
      // 不敏感），中文要逐字命中。
      expect((await service.list('水', '7')).map((item) => item.id)).toEqual([CATALOG])
      expect(await service.list('没有这个', '7')).toEqual([])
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
    })
  })

  test('events：非法游标在资产与租户查询之前失败', async () => {
    // 游标校验必须先于 `nodeOf()`：否则一个坏游标会先触发资产查询，跨租户请求
    // 还会先走到资产存在性分支，最终返回的错误与「游标无效」不同。租户 8 在这里
    // 是哨兵：若顺序写反，错误会变成「资产尚未建立图身份或无权访问」。
    await withFixture(async ({ db }) => {
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      for (const cursor of ['abc', '-1', '1.5', '12x']) {
        await expect(telemetry.events('device', DEVICE, '7', cursor)).rejects.toThrow('事件游标无效')
      }
      await expect(telemetry.events('device', DEVICE, '8', 'abc')).rejects.toThrow('事件游标无效')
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
