/**
 * 三个读服务的 **PostgreSQL 方言**守卫（`TS_PG_URL` 门控，未设就整组跳过）。
 *
 * ## 为什么 sql.js 那一份不够
 *
 * `assembly-read-sqljs.test.ts` 已经在真 sql.js 上钉住了所有「内容错」的形状，但它
 * 对一类缺陷**天然免疫**：占位符编号。sql.js 的 `?` 是位置参数（参数数组第 n 个对应
 * 文本第 n 个 `?`），所以「按 params.length 编号」这种写法在那边恰好是对的；PG 的
 * `$n` 才暴露错位。本轮就踩过一条（`component-catalog-service.ts` 的
 * `modelsLatest()`：`reference_count` 子查询在 SELECT 列表里、文本出现最早，却是
 * 第三个 push 的参数）。同一条语句在 PG 上还会暴露「两个 `WHERE`」这类语法差异。
 *
 * 所以这组用例的断言**故意与 sql.js 那份重叠**：重叠不是浪费，它证明的是
 * 「同一句话在两个方言上给同一份结果」。
 *
 * ## 夹具为什么要照真库写，而不能照 sql.js 那份抄
 *
 * 两份方言的列类型不同，而差异恰好落在被测代码的分支上：
 *
 * | 列 | PostgreSQL | sql.js |
 * | --- | --- | --- |
 * | `sampled_at` / `next_poll_at` … | `timestamptz` | `INTEGER`（毫秒） |
 * | `document` / `value` / `data` … | `jsonb` | `TEXT` |
 * | `id` | `BIGINT`（雪花号） | `INTEGER`（rowid 别名） |
 *
 * 所以 `timeValue()` 在 PG 上传 ISO 字符串、在 sql.js 上传毫秒整数；
 * `textOf()` 在 PG 上是 `jsonb::text`、在 sql.js 上是恒等。夹具若把 PG 的
 * `sampled_at` 建成整数，`sampled_at < '2027-…'` 这类比较就永远不会按真库的方式走。
 *
 * DDL 取自 `water_treatment` 真库的 `information_schema.columns`（该库已跑完
 * 430 条迁移），只保留本组用例读到的列；`iot_device` / `iot_product` 只留
 * `id` + `deleted`（这两个服务对它们的全部要求就是「一行存在且未删除」）。
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { Client } from 'pg'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type Db as DbConnection,
  type ModelDescriptor,
  type OrmSession,
} from '@zjarlin/tgm-ext/backend'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { rawJsonNumber } from '@zjarlin/json-kit/shared'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { AssemblyWriteService } from '../service/assembly-write-service.ts'
import { ComponentCatalogService } from '../service/component-catalog-service.ts'
import { OperationExecutionService } from '../service/operation-execution-service.ts'
import { TelemetryQueryService } from '../service/telemetry-query-service.ts'
import { RuntimeTelemetryStore, type OperationDb } from '../runtime/telemetry-store.ts'
import { IOT_ASSEMBLY_ENTITIES } from '../assembly-entities.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'
import type { AssemblyConfiguration } from '../../shared/assembly.ts'

/** {@link DESCRIPTORS} 与 sql.js 那份逐字相同（同一份实体投影，不另抄列名）。 */
const DESCRIPTORS: readonly ModelDescriptor[] = [
  ...IOT_ASSEMBLY_ENTITIES.map(grmModelOf),
  ...IOT_DEVICE_ENTITIES.map(grmModelOf),
]

/**
 * 建表语句：PG 版本的最终态。
 *
 * 十六张表都 `DROP TABLE IF EXISTS` 在前面 —— PG 是**持久**的，不清表会让重跑的行数
 * 翻倍（sql.js 那份不需要，每次都是新的内存库）。删除顺序按外键反着来。
 */
const SCHEMA: readonly string[] = [
  'DROP TABLE IF EXISTS iot_rule_telemetry_dispatch_consume',
  'DROP TABLE IF EXISTS iot_rule_telemetry_dispatch',
  'DROP TABLE IF EXISTS iot_operation',
  'DROP TABLE IF EXISTS iot_observed_event',
  // 装配保存会读请求侧驱动目录，目录读 `iot_driver_source`。缺表时保存直接
  // 报 `relation "iot_driver_source" does not exist`，并发用例被夹具错误挡住。
  'DROP TABLE IF EXISTS iot_driver_source',
  'DROP TABLE IF EXISTS iot_connection_collection_state',
  'DROP TABLE IF EXISTS iot_aggregate_telemetry',
  'DROP TABLE IF EXISTS iot_aggregate_latest',
  'DROP TABLE IF EXISTS iot_interaction_binding',
  'DROP TABLE IF EXISTS iot_interaction_instance',
  'DROP TABLE IF EXISTS iot_connection',
  'DROP TABLE IF EXISTS iot_assembly_state',
  'DROP TABLE IF EXISTS iot_component_instance',
  'DROP TABLE IF EXISTS iot_model_document',
  'DROP TABLE IF EXISTS iot_component_catalog',
  'DROP TABLE IF EXISTS iot_product',
  'DROP TABLE IF EXISTS iot_device',
  'DROP TABLE IF EXISTS base_node_relation',
  'DROP TABLE IF EXISTS iot_node',
  // `tenant_id` 可空（NULL = 共享），`archived` 是真 boolean —— 后者不是排版：
  // 端口把 `archived: false` 绑成参数，列若是 INTEGER 会报
  // `column is boolean but expression is integer`（`system-foundation` 的实测账）。
  `CREATE TABLE iot_node (
    id BIGINT PRIMARY KEY,
    kind TEXT NOT NULL,
    source_type TEXT,
    source_id BIGINT,
    tenant_id BIGINT,
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE base_node_relation (
    id BIGINT PRIMARY KEY,
    create_time TIMESTAMP NOT NULL DEFAULT now(),
    update_time TIMESTAMP,
    graph_id BIGINT,
    graph_version INTEGER NOT NULL DEFAULT 1,
    from_node_id BIGINT NOT NULL,
    to_node_id BIGINT NOT NULL,
    relation TEXT NOT NULL,
    slot TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE iot_device (id BIGINT PRIMARY KEY, deleted INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE iot_product (id BIGINT PRIMARY KEY, deleted INTEGER NOT NULL DEFAULT 0)`,
  // `protocol_configuration` 在 PG 上是 TEXT（不是 jsonb）：实体的 `varchar` 声明与
  // 真库一致，建错会让「parseProtocol 收对象还是字符串」这条分支悄悄换掉。
  `CREATE TABLE iot_component_catalog (
    id BIGINT PRIMARY KEY,
    component_key TEXT NOT NULL,
    title TEXT NOT NULL,
    protocol_configuration TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  // `document` 是 **jsonb**：`CAST(m.document AS TEXT)` 在 PG 上给格式化过的 JSON
  // （键序按 jsonb 的规范序），sql.js 上给原文 —— 所以断言只 parse 后比值，不比字符串。
  `CREATE TABLE iot_model_document (
    id BIGINT PRIMARY KEY REFERENCES iot_node(id),
    model_key TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    title TEXT NOT NULL,
    document JSONB NOT NULL CHECK (jsonb_typeof(document) = 'object'),
    digest TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE iot_component_instance (
    id BIGINT PRIMARY KEY REFERENCES iot_node(id),
    component_key TEXT NOT NULL,
    instance_key TEXT NOT NULL,
    title TEXT NOT NULL,
    catalog_id BIGINT,
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    protocol_configuration TEXT
  )`,
  `CREATE TABLE iot_assembly_state (
    owner_id BIGINT PRIMARY KEY REFERENCES iot_node(id),
    revision BIGINT NOT NULL DEFAULT 1,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    protocol_configuration TEXT,
    connection_id BIGINT,
    private_model TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE iot_connection (
    id BIGINT PRIMARY KEY REFERENCES iot_node(id),
    name TEXT NOT NULL,
    driver_id TEXT NOT NULL,
    protocol_code TEXT NOT NULL,
    connection_string TEXT NOT NULL,
    timeout_millis BIGINT NOT NULL DEFAULT 5000,
    interval_millis BIGINT NOT NULL DEFAULT 5000,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    settings JSONB NOT NULL DEFAULT '{}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE iot_interaction_instance (
    id BIGINT PRIMARY KEY REFERENCES iot_node(id),
    identifier TEXT NOT NULL,
    kind TEXT NOT NULL
  )`,
  // `configuration` 是 jsonb、`scale/offset_value/quadratic` 是 double precision：
  // 后者若建成 INTEGER，`0.5` 会被静默截成 0，而断言里的 `scale === 0.5` 就成了
  // 「用例对、真库错」的反面（用例错、真库对）。
  `CREATE TABLE iot_interaction_binding (
    id BIGINT PRIMARY KEY REFERENCES iot_node(id),
    read_address TEXT,
    write_address TEXT,
    scale DOUBLE PRECISION NOT NULL DEFAULT 1,
    offset_value DOUBLE PRECISION NOT NULL DEFAULT 0,
    quadratic DOUBLE PRECISION NOT NULL DEFAULT 0,
    configuration JSONB NOT NULL DEFAULT '{}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  // 生产 `append()` 在 PG 上先调分区函数；本组夹具是普通表，不需要真实分区。
  // 建一个同签名 no-op，避免把「夹具缺函数」误报成写入路径失败。
  `CREATE OR REPLACE FUNCTION iot_ensure_aggregate_partition(sample_time TIMESTAMPTZ)
   RETURNS void LANGUAGE plpgsql AS $$ BEGIN END $$`,
  `CREATE TABLE iot_aggregate_latest (
    property_id BIGINT PRIMARY KEY,
    device_node_id BIGINT NOT NULL,
    sampled_at TIMESTAMPTZ NOT NULL,
    identifier TEXT NOT NULL,
    value JSONB,
    raw_value JSONB,
    quality TEXT NOT NULL,
    source_time TIMESTAMPTZ,
    error TEXT
  )`,
  // 真库里这张表是**分区表**（`PARTITION BY RANGE (sampled_at)`）。这里建成普通表：
  // 被测语句只读、不建分区，而分区需要 `pg_partman` 与建分区的存储过程，那是迁移
  // 的事。两者对本组断言的差别只在「查询计划」，不在结果。
  `CREATE TABLE iot_aggregate_telemetry (
    sampled_at TIMESTAMPTZ NOT NULL,
    tenant_id BIGINT,
    configuration_revision TEXT NOT NULL,
    identifier TEXT NOT NULL,
    value JSONB,
    raw_value JSONB,
    quality TEXT NOT NULL,
    source_time TIMESTAMPTZ,
    error TEXT,
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    provenance JSONB,
    property_id BIGINT,
    device_node_id BIGINT,
    PRIMARY KEY (sampled_at, id)
  )`,
  `CREATE TABLE iot_connection_collection_state (
    device_node_id BIGINT NOT NULL,
    connection_id BIGINT NOT NULL,
    configuration_revision TEXT NOT NULL,
    last_attempt_at TIMESTAMPTZ,
    last_success_at TIMESTAMPTZ,
    next_poll_at TIMESTAMPTZ NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'WAITING',
    error TEXT,
    PRIMARY KEY (device_node_id, connection_id)
  )`,
  `CREATE TABLE iot_observed_event (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device_node_id BIGINT NOT NULL,
    tenant_id BIGINT,
    configuration_revision TEXT NOT NULL,
    interaction_key TEXT NOT NULL,
    source TEXT NOT NULL,
    source_channel TEXT,
    source_time TIMESTAMPTZ,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    data JSONB,
    delivery_key TEXT,
    UNIQUE (device_node_id, delivery_key)
  )`,
  // 采集事务会同时写持久遥测派发头。缺这两张表会让 append() 只在真实 PG
  // 上失败，而 sql.js 夹具早已按迁移末态建好，测试矩阵因此出现方言假绿。
  `CREATE TABLE iot_rule_telemetry_dispatch (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    device_node_id BIGINT NOT NULL,
    device_id BIGINT,
    tenant_id BIGINT,
    identifiers JSONB NOT NULL,
    samples JSONB,
    at_millis BIGINT NOT NULL,
    claim_token TEXT,
    lease_until TIMESTAMPTZ,
    dispatched_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE iot_rule_telemetry_dispatch_consume (
    dispatch_id BIGINT NOT NULL REFERENCES iot_rule_telemetry_dispatch(id) ON DELETE CASCADE,
    rule_version_id BIGINT NOT NULL,
    tenant_id BIGINT,
    device_node_id BIGINT,
    state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
    claim_token TEXT,
    lease_until TIMESTAMPTZ,
    consumed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (dispatch_id, rule_version_id)
  )`,
  // 表形状逐字照 `V20270123_100000__iot_driver_source.sql`。`enabled` 是 INTEGER，
  // 目录判据是 `enabled <> 0`；本夹具只建零行，保存期的协议目录因此等同静态内置集。
  `CREATE TABLE iot_driver_source (
    id VARCHAR(64) PRIMARY KEY,
    protocol VARCHAR(128) NOT NULL,
    name VARCHAR(255) NOT NULL,
    source TEXT NOT NULL,
    descriptor TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    hash VARCHAR(64) NOT NULL,
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE iot_operation (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device_node_id BIGINT NOT NULL,
    tenant_id BIGINT,
    request_key TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    configuration_revision TEXT NOT NULL,
    kind TEXT NOT NULL,
    interaction_key TEXT NOT NULL,
    state TEXT NOT NULL,
    execution_token TEXT,
    input JSONB,
    result JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    UNIQUE (device_node_id, request_key)
  )`,
]

/** 一个 PG 连接 + 三个真服务用到的那个库。 */
interface Fixture {
  readonly db: DbConnection
  readonly dispose: () => Promise<void>
}

const url = process.env.TS_PG_URL
const opened: Fixture[] = []

async function openDatabase(): Promise<Fixture> {
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: { url: url!, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
  })
  const db = root.grmDb
  // `tgm-ext` 的根入口不含 `pg`（那会让浏览器产物整片失败），驱动由调用方注入 ——
  // 与装配层、`scada-asset` 的夹具同一处置。
  db.useDriver(postgresDriver)
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-assembly-pg-tests', models)
  await db.ready()
  // 逐条发：`pg` 的多语句 `query()` 报 42601。
  for (const statement of SCHEMA) await db.connection().query(statement)
  const fixture: Fixture = { db, dispose: async () => { await fiber.dispose() } }
  opened.push(fixture)
  return fixture
}

afterAll(async () => {
  for (const fixture of opened) await fixture.dispose()
})

// 与 sql.js 那份同一组 id（雪花号量级）。写成字符串：19 位超过 `Number.MAX_SAFE_INTEGER`
// 的量级边界虽然还够（9.007e15 vs 2.08e18 不够），走字符串是唯一不丢精度的传法。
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

/** 采样时刻：与 sql.js 那份同一组毫秒值（转 ISO 由 `timeValue()` 负责）。 */
const AT = [1_800_000_000_000, 1_800_000_060_000, 1_800_000_120_000] as const

let edgeSequence = 1

/**
 * 一行插入。
 *
 * 值一律走 `$n` 绑定（**不拼串**）：夹具与被测代码踩的是同一个坑 —— 拼串在
 * 「里面有引号的中文 JSON」上会立刻炸，而那正是本组要覆盖的数据。
 */
async function insert(fixture: Fixture, table: string, values: Readonly<Record<string, unknown>>): Promise<void> {
  const columns = Object.keys(values)
  const placeholders = columns.map((_, index) => `$${index + 1}`).join(',')
  await fixture.db.connection().query(
    `INSERT INTO ${table}(${columns.join(',')}) VALUES (${placeholders})`,
    columns.map((column) => values[column]),
  )
}

async function edge(fixture: Fixture, from: string, to: string, relation: string, sort = 0): Promise<void> {
  await insert(fixture, 'base_node_relation', {
    id: `90${String(edgeSequence++).padStart(17, '0')}`,
    graph_version: 1,
    from_node_id: from,
    to_node_id: to,
    relation,
    slot: '',
    sort,
  })
}

/** 与 sql.js 那份**逐行对应**的种子数据（差异只有 PG 的类型：ISO 时间、jsonb 传对象）。 */
async function seed(fixture: Fixture): Promise<void> {
  await insert(fixture, 'iot_device', { id: DEVICE, deleted: 0 })
  await insert(fixture, 'iot_product', { id: PRODUCT, deleted: 0 })

  // `source_type` / `source_id` 只有资产节点有，而 `ownerNodeId()` 正是靠这对值
  // 从 `iot_device` / `iot_product` 找回图节点 —— 漏了它们，`view()` 与所有
  // 运行时读都会先撞 `ownerNodeId()` 的两句话之一（`400 产品或设备不存在` /
  // `400 资产尚未建立图身份或无权访问` —— 都是 400，修前是同一句 403）。
  const nodes: readonly (readonly [string, string, number, string | null, string | null])[] = [
    [OWNER, 'DEVICE', 7, 'iot_device', DEVICE],
    [PRODUCT_NODE, 'PRODUCT', 7, 'iot_product', PRODUCT],
    [MODEL, 'MODEL', 7, null, null],
    [COMPONENT_MODEL, 'MODEL', 7, null, null],
    [CATALOG, 'COMPONENT_DEFINITION', 7, null, null],
    [COMPONENT, 'COMPONENT', 7, null, null],
    [FLOW, 'PROPERTY', 7, null, null],
    [FLOW_BINDING, 'BINDING', 7, null, null],
    [RPM, 'PROPERTY', 7, null, null],
    [RPM_BINDING, 'BINDING', 7, null, null],
    [CONN_A, 'CONNECTION', 7, null, null],
    [CONN_B, 'CONNECTION', 7, null, null],
  ]
  for (const [id, kind, tenant, sourceType, sourceId] of nodes) {
    await insert(fixture, 'iot_node', {
      id, kind, tenant_id: tenant, archived: false, source_type: sourceType, source_id: sourceId,
    })
  }
  // 被归档的组件：`innerJoin iot_node … archived = false` 让它消失。
  await insert(fixture, 'iot_node', { id: DEAD_COMPONENT, kind: 'COMPONENT', tenant_id: 7, archived: true })

  await insert(fixture, 'iot_assembly_state', {
    owner_id: OWNER,
    revision: 3,
    enabled: true,
    protocol_configuration: JSON.stringify({
      driverId: 'modbus-tcp',
      protocolCode: 'MODBUS_TCP',
      properties: [{ key: 'level', readAddress: '40001', scale: 0.1, offset: 0 }],
    }),
    connection_id: CONN_A,
  })

  // `document` 是 jsonb：传**对象**让驱动自己序列化，而不是传字符串再让 PG 当 jsonb 值。
  await insert(fixture, 'iot_model_document', {
    id: MODEL, model_key: 'waterTank', version: 2, title: '水箱',
    document: JSON.stringify({ title: '水箱', properties: { level: { type: 'number' } } }),
    digest: 'd1',
  })
  await insert(fixture, 'iot_model_document', {
    id: COMPONENT_MODEL, model_key: 'pump', version: 1, title: '水泵',
    document: JSON.stringify({ title: '水泵', properties: { rpm: { type: 'number' } } }),
    digest: 'd2',
  })

  await insert(fixture, 'iot_component_catalog', {
    id: CATALOG, component_key: 'pump', title: '水泵',
    protocol_configuration: JSON.stringify({ driverId: 'modbus-tcp', protocolCode: 'MODBUS_TCP', properties: [] }),
  })

  await insert(fixture, 'iot_component_instance', {
    id: COMPONENT, component_key: 'pump', instance_key: 'pump1', title: '水泵 1',
    catalog_id: CATALOG, archived: false,
    protocol_configuration: JSON.stringify({ driverId: 'modbus-tcp', protocolCode: 'MODBUS_TCP', properties: [] }),
  })
  await insert(fixture, 'iot_component_instance', {
    id: DEAD_COMPONENT, component_key: 'pump', instance_key: 'pump2', title: '已归档',
    catalog_id: CATALOG, archived: true, protocol_configuration: null,
  })

  for (const [id, name] of [[CONN_A, 'A 柜'], [CONN_B, 'B 柜']] as const) {
    await insert(fixture, 'iot_connection', {
      id, name, driver_id: 'modbus-tcp', protocol_code: 'MODBUS_TCP',
      connection_string: 'tcp://127.0.0.1:502',
      timeout_millis: 3000, interval_millis: 1000, enabled: true,
    })
  }

  await insert(fixture, 'iot_interaction_instance', { id: FLOW, identifier: 'flow', kind: 'PROPERTY' })
  await insert(fixture, 'iot_interaction_instance', { id: RPM, identifier: 'rpm', kind: 'PROPERTY' })
  await insert(fixture, 'iot_interaction_binding', {
    id: FLOW_BINDING, read_address: '40002', write_address: null,
    scale: 1, offset_value: 0, quadratic: 0,
    configuration: JSON.stringify({ pointType: 'NUMERIC' }),
  })
  await insert(fixture, 'iot_interaction_binding', {
    id: RPM_BINDING, read_address: '41001', write_address: '41002',
    scale: 0.5, offset_value: 2, quadratic: 0.1,
    configuration: JSON.stringify({ pointType: 'NUMERIC', historyPrecision: 1 }),
  })

  await edge(fixture, OWNER, MODEL, 'MODEL')
  await edge(fixture, OWNER, PRODUCT_NODE, 'PRODUCT')
  // `sort` 故意与名字相反：A 柜 sort=2、B 柜 sort=1 → 期望先 B 后 A。
  await edge(fixture, OWNER, CONN_A, 'USES_CONNECTION', 2)
  await edge(fixture, OWNER, CONN_B, 'USES_CONNECTION', 1)
  await edge(fixture, OWNER, COMPONENT, 'COMPONENT', 1)
  await edge(fixture, OWNER, DEAD_COMPONENT, 'COMPONENT', 2)
  await edge(fixture, CATALOG, COMPONENT_MODEL, 'MODEL')
  await edge(fixture, COMPONENT, COMPONENT_MODEL, 'MODEL')
  await edge(fixture, COMPONENT, CONN_A, 'COMPONENT_CONNECTION')
  await edge(fixture, DEAD_COMPONENT, COMPONENT_MODEL, 'MODEL')
  await edge(fixture, OWNER, FLOW, 'PROPERTY')
  await edge(fixture, COMPONENT, RPM, 'PROPERTY')
  await edge(fixture, FLOW_BINDING, FLOW, 'INTERACTION')
  await edge(fixture, FLOW_BINDING, CONN_A, 'CONNECTION')
  await edge(fixture, RPM_BINDING, RPM, 'INTERACTION')
  await edge(fixture, RPM_BINDING, CONN_B, 'CONNECTION')

  // 采样：`sampled_at` 在这里必须是 `timestamptz` 能接受的值 —— 传毫秒整数会被
  // PG 拒（`column sampled_at is of type timestamp with time zone but expression is
  // of type integer`）。这正说明「时间参数按方言给」不是可选的。
  await insert(fixture, 'iot_aggregate_latest', {
    property_id: FLOW, device_node_id: OWNER,
    sampled_at: new Date(AT[0]).toISOString(),
    identifier: 'flow', value: JSON.stringify(12.5), raw_value: JSON.stringify(12.5), quality: 'OK',
  })
  for (const [index, at] of AT.entries()) {
    await insert(fixture, 'iot_aggregate_telemetry', {
      sampled_at: new Date(at).toISOString(),
      property_id: FLOW, device_node_id: OWNER, tenant_id: 7,
      configuration_revision: '3', identifier: 'flow',
      value: JSON.stringify(10 + index), raw_value: JSON.stringify(String(10 + index)), quality: 'OK',
    })
  }
  // `next_poll_at` 相对 `Date.now()` 反推（理由同 sql.js 那份：写死未来时刻就不会 STALE）。
  await insert(fixture, 'iot_connection_collection_state', {
    device_node_id: OWNER, connection_id: CONN_A, configuration_revision: '3',
    next_poll_at: new Date(Date.now() - 600_000).toISOString(),
    failures: 0, state: 'RUNNING',
  })
}

async function withFixture(work: (fixture: Fixture) => Promise<void>): Promise<void> {
  const fixture = await openDatabase()
  try {
    await seed(fixture)
    await work(fixture)
  } finally {
    await fixture.dispose()
  }
}

/** 只改一列；值仍走 `$n` 绑定，避免把 19 位租户写成 SQL 字面量。 */
async function update(
  fixture: Fixture,
  table: string,
  values: Readonly<Record<string, unknown>>,
  where: Readonly<Record<string, unknown>>,
): Promise<void> {
  const setColumns = Object.keys(values)
  const whereColumns = Object.keys(where)
  const setClause = setColumns.map((column, index) => `${column} = $${index + 1}`).join(', ')
  const whereClause = whereColumns
    .map((column, index) => `${column} = $${setColumns.length + index + 1}`)
    .join(' AND ')
  await fixture.db.connection().query(
    `UPDATE ${table} SET ${setClause} WHERE ${whereClause}`,
    [...setColumns.map((column) => values[column]), ...whereColumns.map((column) => where[column])],
  )
}

describe.skipIf(url === undefined)('装配读侧（真 PostgreSQL）', () => {
  test('本体：模型 / 产品 / 状态 / 协议 / 两条连接按边上的 sort 排', async () => {
    await withFixture(async ({ db }) => {
      const view = await new AssemblyViewService(db).view('device', DEVICE, '7')
      expect(view.owner).toEqual({ kind: 'DEVICE', id: DEVICE })
      expect(view.nodeId).toBe(OWNER)
      // `revision` 是 BIGINT，端口投影成文本 —— 与 `Number()` 无关的那一支。
      expect(view.revision).toBe('3')
      expect(view.configuration.modelId).toBe(MODEL)
      expect(view.configuration.productId).toBe(PRODUCT)
      expect(view.configuration.enabled).toBe(true)
      expect(view.configuration.protocol?.protocolCode).toBe('MODBUS_TCP')
      expect(view.configuration.connectionId).toBe(CONN_A)
      expect(view.configuration.connections.map((item) => item.name)).toEqual(['B 柜', 'A 柜'])
    })
  })

  test('组件：归档的与缺 MODEL 边的都不出现', async () => {
    await withFixture(async ({ db }) => {
      const view = await new AssemblyViewService(db).view('device', DEVICE, '7')
      expect(view.configuration.components).toHaveLength(1)
      const [component] = view.configuration.components
      expect(component?.key).toBe('pump')
      expect(component?.modelId).toBe(COMPONENT_MODEL)
      expect(component?.connectionId).toBe(CONN_A)
    })
  })

  test('点位键：`组件键.实例键.` 前缀在 PG 上也由 JS 拼出（不是 SQL 的 `||`）', async () => {
    await withFixture(async ({ db }) => {
      const view = await new AssemblyViewService(db).view('device', DEVICE, '7')
      const keys = view.configuration.properties.map((point) => point.key).sort()
      expect(keys).toEqual(['flow', 'pump.pump1.rpm'])
      const rpm = view.configuration.properties.find((point) => point.key === 'pump.pump1.rpm')
      // `double precision` 列：若夹具建成 INTEGER，这三个数会被截成 0 / 2 / 0。
      expect(rpm?.scale).toBe(0.5)
      expect(rpm?.offset).toBe(2)
      expect(rpm?.quadratic).toBe(0.1)
      expect(rpm?.historyPrecision).toBe(1)
    })
  })

  test('19 位租户以十进制文本命中装配视图，相邻租户仍不可见', async () => {
    // 采集与写指令运行时把 `CAST(tenant_id AS TEXT)` 的结果原样传进来。这条在 PG 上
    // 守住的是两件事：字符串参数与 BIGINT 列的精确比较，以及租户谓词不漏到相邻值。
    await withFixture(async (fixture) => {
      const tenant = '2080523674778288136'
      await update(fixture, 'iot_node', { tenant_id: tenant }, { id: OWNER })
      const service = new AssemblyViewService(fixture.db)
      expect((await service.view('device', DEVICE, tenant)).nodeId).toBe(OWNER)
      await expect(service.view('device', DEVICE, '2080523674778288137'))
        .rejects.toThrow('资产尚未建立图身份或无权访问')
    })
  })

  test('models：`document` 经 `jsonb::text` 交出 JSON 字符串（不是 `[object Object]`）', async () => {
    await withFixture(async ({ db }) => {
      const view = await new AssemblyViewService(db).view('device', DEVICE, '7')
      const ids = view.models.map((model) => model.id).sort()
      expect(ids).toEqual([MODEL, COMPONENT_MODEL].sort())
      const waterTank = view.models.find((model) => model.id === MODEL)
      expect(typeof waterTank?.document).toBe('string')
      // 只 parse 后比值：jsonb 的键序与空白与原文不同，比字符串会把夹具的序列化
      // 方式当成被测行为。
      expect(JSON.parse(String(waterTank?.document)).title).toBe('水箱')
    })
  })
})

describe.skipIf(url === undefined)('装配保存的并发守卫（真 PostgreSQL）', () => {
  test('本地连接标识不经 bigint 查询，纯原生事件设备可在 PostgreSQL 保存并启用', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const write = new AssemblyWriteService(db, views)
      const before = await views.view('device', DEVICE, '7')
      const localConnection = 'events'
      const draft: AssemblyConfiguration = {
        ...before.configuration,
        expectedRevision: before.revision,
        modelId: null,
        productId: PRODUCT,
        protocol: null,
        connectionId: null,
        components: [],
        connections: [{
          id: localConnection,
          name: '事件服务器',
          driverId: 'opcua',
          protocolCode: 'opcua',
          connectionString: 'opc.tcp://127.0.0.1:4840',
          timeoutMillis: 5000,
          intervalMillis: 5000,
          enabled: true,
        }],
        properties: [],
        actions: [],
        events: [{
          key: 'alarm',
          connectionId: localConnection,
          subscription: {
            address: 'ns=2;s=Events',
            fields: ['Message', 'Severity'],
            eventTypes: ['ns=0;i=2041', 'ns=2;s=Alarm'],
          },
          intervalMillis: 1000,
        }],
        enabled: true,
      }

      // 旧实现把 `events` 送进 `iot_node.id::bigint`，PostgreSQL 直接报 22P02。
      const saved = await write.save('device', DEVICE, draft, '7')
      expect(saved.revision).toBe('4')
      expect(saved.configuration.properties).toEqual([])
      expect(saved.configuration.events[0]?.subscription?.address).toBe('ns=2;s=Events')
      expect(saved.configuration.events[0]?.subscription?.eventTypes)
        .toEqual(['ns=0;i=2041', 'ns=2;s=Alarm'])

      const read = await views.view('device', DEVICE, '7')
      expect(read.configuration.enabled).toBe(true)
      expect(read.configuration.connections[0]?.driverId).toBe('opcua')
      expect(read.configuration.events[0]?.subscription?.eventTypes)
        .toEqual(['ns=0;i=2041', 'ns=2;s=Alarm'])
    })
  })

  test('两个并发保存读到同一 revision 时，只有一个提交成功', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const write = new AssemblyWriteService(db, views)
      const before = await views.view('device', DEVICE, '7')
      const draft: AssemblyConfiguration = {
        ...before.configuration,
        // 只验乐观锁：去掉模型、协议与全部交互，让保存不必经过驱动目录或计划编译。
        // 留一条条件事件草稿，走 Kotlin 允许的空装配保存分支。
        expectedRevision: before.revision,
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
      }

      // 两条保存从同一个 expectedRevision 出发。行锁让后者在 `lockedStateRows()`
      // 上等前者提交；前者提交后 revision 已推进，后者比较失败。断言不依赖谁先
      // 拿到锁，只要求「恰好一条成功」，因此池大小与调度顺序不会改变结论。
      const first = write.save('device', DEVICE, draft, '7')
      const second = write.save('device', DEVICE, draft, '7')
      const results = await Promise.allSettled([first, second])
      const fulfilled = results.filter((item) => item.status === 'fulfilled')
      const rejected = results.filter((item) => item.status === 'rejected')
      expect(fulfilled).toHaveLength(1)
      expect(rejected).toHaveLength(1)
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
        message: '装配已被修改，请刷新后重试',
      })

      const after = await views.view('device', DEVICE, '7')
      expect(after.revision).toBe('4')
    })
  })
})

describe.skipIf(url === undefined)('组件库（真 PostgreSQL）', () => {
  test('list：MODEL 边回填 modelId，中文关键字走 LOWER(...) LIKE', async () => {
    await withFixture(async ({ db }) => {
      const service = new ComponentCatalogService(db)
      const all = await service.list(null, 500, '7')
      expect(all).toHaveLength(1)
      expect(all[0]?.modelId).toBe(COMPONENT_MODEL)
      expect((await service.list('水', 500, '7')).map((item) => item.id)).toEqual([CATALOG])
    })
  })

  test('models(latestOnly)：裸 SQL 的别名与 jsonb 投影在 PG 上给出正确的键', async () => {
    await withFixture(async ({ db }) => {
      const service = new ComponentCatalogService(db)
      // 这一句走的是 `modelsLatest()` 的裸 SQL。PG 上必须守住的是**别名折叠**：
      // `AS modelKey` 不带引号时 PG 交出的键是 `modelkey`，于是 `row.modelKey` 恒
      // `undefined`、`key` 变空串 —— 而 sql.js 不折叠大小写，这个错在那边完全看不见
      // （实测：去掉引号后本用例红、sql.js 那份仍全绿）。
      //
      // 断言里刻意同时钉 `key`（证明别名对）与 `referenceCount`（证明子查询的
      // 判据与参数都落在该落的位置）。
      const latest = await service.models(null, true, 50, '7')
      const waterTank = latest.find((model) => model.key === 'waterTank')
      expect(waterTank?.version).toBe(2)
      // `pump` 的入边：CATALOG 与 COMPONENT 未归档 + DEAD_COMPONENT 已归档 → 2。
      const pump = latest.find((model) => model.key === 'pump')
      expect(pump?.referenceCount).toBe(2)
      // 关键字分支也要走一遍：它 add 两个占位符，会挤动后面的编号。
      const filtered = await service.models('水泵', true, 50, '7')
      expect(filtered.map((model) => model.key)).toEqual(['pump'])
    })
  })

  test('models(latestOnly) 多租户：外层租户判据不许生第二个 WHERE', async () => {
    await withFixture(async ({ db }) => {
      const service = new ComponentCatalogService(db)
      // `tenantId !== null` 时外层也带租户判据。写错成第二段 `WHERE` 会
      // `near "WHERE": syntax error`（sql.js errcode 1，PG 是 42601）。
      const latest = await service.models(null, true, 50, '7')
      expect(latest.length).toBeGreaterThan(0)
      // 租户 8 看不到租户 7 的模型（共享的那批也没有）。
      expect(await service.models(null, true, 50, '8')).toEqual([])
    })
  })
})

describe.skipIf(url === undefined)('运行时查询（真 PostgreSQL）', () => {
  test('latest：`value` 从 jsonb 读回仍是数字', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const observations = await telemetry.latest('device', DEVICE, '7')
      expect(observations).toHaveLength(1)
      expect(observations[0]?.sample.key).toBe('flow')
      expect(observations[0]?.sample.value).toBe(12.5)
    })
  })

  test('events：19 位游标严格大于、jsonb `data` 保真、`sourceTime` 恒出键', async () => {
    // 这条读在 sql.js 上已有用例（`assembly-read-sqljs.test.ts`），但它对三处方言差异
    // 天然免疫，所以必须在这里再钉一次：
    //
    // | 差异 | sql.js | PostgreSQL |
    // | --- | --- | --- |
    // | `id` 游标 | INTEGER 按 64 位存 | BIGINT，参数按 `unknown` 推定 |
    // | `data` | TEXT 原文 | JSONB，驱动先 parse 成对象 |
    // | `source_time` / `received_at` | 整数毫秒 | `timestamptz` |
    //
    // `received_at` 由 INSERT 的 `now()` 填，不显式传：它的形状（`Instant.toString()`
    // 还是 PG 的 `2026-01-01 00:00:00+00`）正是要被这条用例证明的那一格。
    await withFixture(async (fixture) => {
      const { db } = fixture
      // `GENERATED ALWAYS AS IDENTITY` 不接受显式 id，除非带 `OVERRIDING SYSTEM VALUE`
      // —— 这里必须显式给，因为本用例要的就是「19 位雪花号当游标」。
      const seeds: readonly (readonly [string, string, unknown])[] = [
        ['9007199254740991', 'before', JSON.stringify({ level: 'low' })],
        ['9007199254740993', 'cursor', JSON.stringify({ level: 'mid' })],
        // 19 位整数放在 JSON 里：`jsonb` 出库是 `jsonb::text`（`readAs: 'text'`），
        // 走 `JSON.parse` 会被舍成 9223372036854776000。
        ['9007199254740995', 'after', '{"level":"high","id":9223372036854775807}'],
      ]
      for (const [id, key, data] of seeds) {
        await db.connection().query(
          `INSERT INTO iot_observed_event(
             id, device_node_id, tenant_id, configuration_revision,
             interaction_key, source, source_channel, source_time, data
           ) OVERRIDING SYSTEM VALUE
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [id, OWNER, '7', '3', key, 'mqtt', key === 'after' ? 'plant/pump-1/alarm' : null, null, data],
        )
      }

      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      const rows = await telemetry.events('device', DEVICE, '7', '9007199254740993')
      // 严格大于：游标那条与更早那条都不出现。写成 `>=` 会让 SSE 每轮重放最后一条。
      expect(rows.map((row) => row.id)).toEqual(['9007199254740995'])
      expect(rows.map((row) => row.key)).toEqual(['after'])
      expect(rows[0]?.sourceChannel).toBe('plant/pump-1/alarm')
      // 协议码仍留在 `source`，实际主题只放 `sourceChannel`。
      expect(rows[0]?.source).toBe('mqtt')
      // `sourceTime: Instant?` 在 Jackson 里恒出键 —— 库里是 NULL 也要给 `null`，
      // 不是省略这个键。
      expect(Object.hasOwn(rows[0]!, 'sourceTime')).toBe(true)
      expect(rows[0]?.sourceTime).toBeNull()
      // `received_at` 经 `cast(… as text)` 出库后仍是 `Instant.toString()` 形状，
      // 不是 PG 的 `2026-01-01 00:00:00+00`。
      expect(rows[0]?.receivedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/)
      // `jsonb` 不保留键序（PG 会按长度 + 字节重排），所以结构按值比，原文只用来
      // 确认 19 位整数没被舍 —— 反过来，若哪天真改回 `JSON.parse`，这里会变成
      // `9223372036854776000`。
      const after = rows[0]?.data as { readonly level: string; readonly id: unknown }
      expect(after).toMatchObject({ level: 'high' })
      expect(JSON.stringify(after)).toContain('"id":9223372036854775807')

      // 空游标等价于 0：三条都出，且按 id 升序（SSE 依赖这个顺序推进游标）。
      const all = await telemetry.events('device', DEVICE, '7', null)
      expect(all.map((row) => row.key)).toEqual(['before', 'cursor', 'after'])
      // 没有主题的旧事件不伪造可选键。
      expect(Object.hasOwn(all[0]!, 'sourceChannel')).toBe(false)
    })
  })

  test('history：`timestamptz` 上的右开区间（`lte(to - 1)` 在这里不等价）', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const first = await telemetry.history('device', DEVICE, '7', {
        from: new Date(AT[0]).toISOString(),
        to: new Date(AT[1]).toISOString(),
      })
      // 右开：AT[1] 那条**不在**窗口里。这一条在 PG 上才真正有说服力 ——
      // `sampled_at` 是 `timestamptz`，减一毫秒不是「前一条」。
      expect(first).toHaveLength(1)
      expect(first[0]?.sample.value).toBe(10)
    })
  })

  test('historyPage：total 与 list 用同一组判据', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const page = await telemetry.historyPage('device', DEVICE, '7', {
        from: new Date(AT[0]).toISOString(),
        to: new Date(AT[2] + 1).toISOString(),
        pageNo: 1,
        pageSize: 2,
        propertyKey: 'flow',
      })
      // `total` 是数字：Kotlin `ObservationPage.total: Long` → JSON number。
      expect(page.total).toBe(3)
      expect(page.list).toHaveLength(2)
    })
  })

  test('statistics：`GROUP BY` + `jsonb_typeof` 数值判定在 PG 上成立', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const rows = await telemetry.statistics('device', DEVICE, '7', {
        from: new Date(AT[0]).toISOString(),
        to: new Date(AT[2] + 1).toISOString(),
      })
      expect(rows).toHaveLength(1)
      expect(rows[0]?.key).toBe('flow')
      expect(rows[0]?.count).toBe(3)
      expect(rows[0]?.min).toBe(10)
      expect(rows[0]?.max).toBe(12)
      expect(rows[0]?.average).toBe(11)
    })
  })

  test('bucketStatistics：`extract(epoch …)` 分桶与 sql.js 的 `julianday` 给同一批桶', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const buckets = await telemetry.bucketStatistics('device', DEVICE, '7', {
        propertyId: FLOW,
        from: new Date(AT[0]).toISOString(),
        to: new Date(AT[2] + 1).toISOString(),
        bucketMillis: '60000',
      })
      // 三个采样正好各占一个 60s 桶（间隔恰好 60s，桶起点按窗口起点对齐）。
      expect(buckets.length).toBe(3)
      expect(buckets.map((bucket) => bucket.count)).toEqual([1, 1, 1])
    })
  })

  test('status：`timestamptz` 的 next_poll_at 与 `Date.now()` 相比 → STALE', async () => {
    await withFixture(async ({ db }) => {
      const views = new AssemblyViewService(db)
      const telemetry = new TelemetryQueryService(db, views)
      const status = await telemetry.status('device', DEVICE, '7')
      expect(status.map((item) => item.connectionId)).toEqual([CONN_A, CONN_B])
      expect(status[0]?.state).toBe('STALE')
      expect(status[1]?.state).toBe('WAITING')
    })
  })
})

/**
 * 三条**协议形状**断言在 **PostgreSQL** 上的那一半。
 *
 * sql.js 那份（`assembly-read-sqljs.test.ts`）验的是同一条判据，但它天然过 —— 那
 * 边的时间列本来就是文本、`value` 本来就是 TEXT。**真正会丢东西的是 PG**：
 *
 * | 列 | 不加 `readAs: 'text'` 时 | 加了之后 |
 * | --- | --- | --- |
 * | `sampled_at TIMESTAMPTZ` | `pg` 解析成 `Date`，只剩毫秒 | `::text` 保留微秒 |
 * | `value JSONB` | `pg` 解析成 JS 对象，19 位整数被舍 | `::text` 是原文 |
 *
 * 所以这组是「`readAs` 到底有没有生效」的**唯一**有效证据 —— 三条断言在 sql.js 上
 * 无论 `readAs` 有没有透传都会绿。
 */
describe.skipIf(url === undefined)('协议形状：键集恒出 / JSON 数字 / 时间精度（真 PostgreSQL）', () => {
  test('latest：`sourceTimeMillis` / `error` 无值时也出键（null 也是值）', async () => {
    await withFixture(async ({ db }) => {
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      const observations = await telemetry.latest('device', DEVICE, '7')
      const sample = observations[0]?.sample
      expect(Object.hasOwn(sample as object, 'sourceTimeMillis')).toBe(true)
      expect(Object.hasOwn(sample as object, 'error')).toBe(true)
      expect(sample?.sourceTimeMillis).toBeNull()
      expect(sample?.error).toBeNull()
      expect(Object.keys(sample as object)).toEqual([
        'propertyId', 'key', 'value', 'rawValue', 'quality', 'sourceTimeMillis', 'error',
      ])
    })
  })

  test('latest：19 位整数与 `1.50` 走 JVM 的写法（Long 精确、Double 归一）', async () => {
    await withFixture(async (fixture) => {
      await insert(fixture, 'iot_aggregate_latest', {
        property_id: RPM, device_node_id: OWNER, sampled_at: new Date(AT[0]).toISOString(),
        identifier: 'rpm',
        // `value` / `raw_value` 是真 JSONB 列：驱动不 cast 时这里是 JS 对象（原文已丢）。
        value: '9223372036854775807',
        raw_value: '1.50',
        quality: 'OK',
      })
      const { db } = fixture
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      const observations = await telemetry.latest('device', DEVICE, '7')
      const rpm = observations.find((item) => item.sample.key === 'rpm')
      // `Long` 原样；`1.50` 过 `Double` 之后是 `1.5`（与 JVM `:48271` 实测一致）。
      expect(JSON.stringify(rpm?.sample.value)).toBe('9223372036854775807')
      expect(JSON.stringify(rpm?.sample.rawValue)).toBe('1.5')
    })
  })

  test('latest：库里有微秒时 `sampledAt` 保留 6 位（不加 readAs 只有 3 位）', async () => {
    await withFixture(async (fixture) => {
      // `…000.449170`：这是 `wt_tele_probe` 上实测过的形状。
      await insert(fixture, 'iot_aggregate_latest', {
        property_id: RPM, device_node_id: OWNER,
        sampled_at: '2026-12-04T03:57:09.449170Z',
        identifier: 'rpm', value: '1', raw_value: '1', quality: 'OK',
      })
      const { db } = fixture
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      const observations = await telemetry.latest('device', DEVICE, '7')
      const rpm = observations.find((item) => item.sample.key === 'rpm')
      expect(rpm?.sampledAt).toBe('2026-12-04T03:57:09.449170Z')
    })
  })

  test('statistics：`min/max/average` 是可计算的 number；`firstAt/lastAt` 是 Instant 形状', async () => {
    await withFixture(async ({ db }) => {
      const telemetry = new TelemetryQueryService(db, new AssemblyViewService(db))
      const rows = await telemetry.statistics('device', DEVICE, '7', {
        from: new Date(AT[0]).toISOString(),
        to: new Date(AT[2] + 1).toISOString(),
      })
      const flow = rows.find((row) => row.key === 'flow')
      // 普通 `number`（见 `statistics()` 的注释）：`.0` 那一位 JS 写不出来，已知偏离；
      // 但「拿到的是不是能直接算的数」必须成立 —— 这条正是 `rawJSON` 标记会打破的。
      expect(flow?.min).toBe(10)
      expect(Number.isFinite(flow?.min as number)).toBe(true)
      expect(JSON.stringify({ min: flow?.min })).toBe('{"min":10}')
      // 聚合里 `MIN/MAX(timestamptz)` 必须**先求极值再转文本**：直接对文本求
      // `MIN` 依赖 `::text` 的定宽格式，换个时区偏移就排错。
      expect(flow?.firstAt).toBe(new Date(AT[0]).toISOString().replace('.000Z', 'Z'))
      expect(flow?.lastAt).toBe(new Date(AT[2]).toISOString().replace('.000Z', 'Z'))
    })
  })
})

/**
 * 运行时写侧与事件写入的真 PostgreSQL 守卫。
 *
 * 这些方法走的是裸 SQL（`CAST(... AS TEXT)`、`FOR UPDATE OF s`、`?::jsonb`），
 * sql.js 用例无法发现 `$n` 错位、`BIGINT` 比较或 `RETURNING` 形状的问题。夹具
 * 复用上面的建表语句；每例都从同一份种子开始，避免行的 identity 序列互相影响。
 */
describe.skipIf(url === undefined)('运行时写侧（真 PostgreSQL）', () => {
  test('active() 交出 19 位租户的十进制文本，并排除停用与归档', async () => {
    await withFixture(async (fixture) => {
      const tenant = '2080523674778288136'
      await update(fixture, 'iot_node', { tenant_id: tenant }, { id: OWNER })
      const store = new RuntimeTelemetryStore(fixture.db)
      const active = await store.active()
      const item = active.find((row) => row.nodeId === OWNER)
      expect(item?.tenantId).toBe(tenant)
      expect(typeof item?.tenantId).toBe('string')
      expect(item?.revision).toBe('3')

      await update(fixture, 'iot_assembly_state', { enabled: false }, { owner_id: OWNER })
      expect(await store.active()).toEqual([])
      await update(fixture, 'iot_assembly_state', { enabled: true }, { owner_id: OWNER })
      await update(fixture, 'iot_node', { archived: true }, { id: OWNER })
      expect(await store.active()).toEqual([])
    })
  })

  test('claimOperations() 交出设备节点租户文本，并把 PENDING 原子置 RUNNING', async () => {
    await withFixture(async (fixture) => {
      // 两处租户故意不同：claimOperations() 取的是 `iot_node.tenant_id`，不是操作行
      // 创建时的 `iot_operation.tenant_id` 快照。两边写成同一个值会让列名写错也通过。
      const tenant = '2080523674778288136'
      const operationTenant = '2080523674778288137'
      await update(fixture, 'iot_node', { tenant_id: tenant }, { id: OWNER })
      await insert(fixture, 'iot_operation', {
        device_node_id: OWNER,
        tenant_id: operationTenant,
        request_key: 'write-1',
        request_digest: 'digest-1',
        configuration_revision: '3',
        kind: 'WRITE',
        interaction_key: 'flow',
        state: 'PENDING',
        input: JSON.stringify({ value: 12.5 }),
      })
      const store = new RuntimeTelemetryStore(fixture.db)
      const claimed = await store.claimOperations(10)
      expect(claimed).toHaveLength(1)
      expect(claimed[0]?.tenantId).toBe(tenant)
      expect(claimed[0]?.tenantId).not.toBe(operationTenant)
      expect(typeof claimed[0]?.tenantId).toBe('string')
      const state = await fixture.db.connection().query<{ readonly state: string }>(
        "SELECT state FROM iot_operation WHERE request_key = 'write-1'",
      )
      expect(state.rows[0]?.state).toBe('RUNNING')
      expect(await store.claimOperations(10)).toEqual([])
    })
  })

  test('操作领单在 PostgreSQL 上锁住装配并直接写终态，JSONB 控制值保持原文', async () => {
    await withFixture(async (fixture) => {
      const view = {
        owner: { kind: 'DEVICE', id: DEVICE },
        nodeId: OWNER,
        revision: '3',
        configuration: {
          enabled: true,
          connections: [],
          properties: [{ key: 'level', connectionId: 'c1', writeAddress: '40002' }],
          actions: [],
          events: [],
        },
      }
      const service = new OperationExecutionService(fixture.db, {
        view: async () => view,
      } as never)

      const pending = await service.execute('device', DEVICE, '7', 'WRITE', {
        expectedRevision: '3',
        requestKey: 'pg-operation-pending',
        key: 'level',
        value: rawJsonNumber('9223372036854775807'),
      })
      expect(pending.state).toBe('PENDING')
      const pendingRow = await fixture.db.connection().query<{
        readonly state: string
        readonly input: string
        readonly completed_at: unknown
      }>(
        "SELECT state, CAST(input AS TEXT) AS input, completed_at FROM iot_operation WHERE request_key = 'pg-operation-pending'",
      )
      expect(pendingRow.rows[0]?.state).toBe('PENDING')
      expect(pendingRow.rows[0]?.input).toContain('9223372036854775807')
      expect(pendingRow.rows[0]?.completed_at).toBeNull()

      await update(fixture, 'iot_assembly_state', { enabled: false }, { owner_id: OWNER })
      const rejected = await service.execute('device', DEVICE, '7', 'WRITE', {
        expectedRevision: '3',
        requestKey: 'pg-operation-rejected',
        key: 'level',
        value: 42,
      })
      expect(rejected.state).toBe('REJECTED')
      const rejectedRow = await fixture.db.connection().query<{
        readonly state: string
        readonly result: string
        readonly completed_at: unknown
      }>(
        "SELECT state, CAST(result AS TEXT) AS result, completed_at FROM iot_operation WHERE request_key = 'pg-operation-rejected'",
      )
      expect(rejectedRow.rows[0]?.state).toBe('REJECTED')
      expect(rejectedRow.rows[0]?.result).toBe('"设备未启用或配置已修改"')
      expect(rejectedRow.rows[0]?.completed_at).not.toBeNull()
    })
  })

  test('appendObservedEvent() 与设备归档共享节点行锁', async () => {
    await withFixture(async (fixture) => {
      const db = fixture.db
      let releaseGuard!: () => void
      const release = new Promise<void>((resolve) => { releaseGuard = resolve })

      // 先建好第二条连接，避免把 TCP / 认证耗时误当成行锁等待。归档事务必须
      // 事先在线，才能用「短窗口内是否完成」区分 `FOR UPDATE OF s` 与 `s, n`。
      const archiveClient = new Client({ connectionString: url })
      await archiveClient.connect()
      let eventWrite: ReturnType<RuntimeTelemetryStore['appendObservedEvent']> | undefined
      let archive: Promise<unknown> | undefined
      let guardReleased = false
      const releaseOnce = () => {
        if (guardReleased) return
        guardReleased = true
        releaseGuard()
      }

      try {
        let guardHeld!: () => void
        const held = new Promise<void>((resolve) => { guardHeld = resolve })

        // 包装生产 `Db` 的事务会话：守卫 SELECT 正常执行，INSERT 前停住，让第二条
        // 已连接的会话尝试归档同一节点。这里不复写守卫 SQL，因此把生产 SQL 改回
        // 只锁 `s` 时，归档会越过守卫提交，`settledEarly` 变真，用例必然失败。
        let statementCount = 0
        const wrapped: OperationDb = {
          dialect: () => db.dialect(),
          client: () => db.client(),
          query: (text: string, params?: readonly unknown[]) => db.query(text, params),
          transaction: async <T>(work: (session: OrmSession) => Promise<T>, driver?: string) =>
            await db.transaction(async (session) => {
              // 生产代码经 `session.sql.rawSql()` 走执行通道；夹具必须把
              // `sql.rawSql` 与 `query` 指向同一个拦截点，否则只包住 query 的
              // 用例会在 `sql` 上抛错，而不是测到行锁。
              const pausedQuery = async <R extends object = Record<string, unknown>>(
                text: string,
                params?: readonly unknown[],
              ) => {
                // 必须走真的 `session.sql.rawSql`：它负责把 `?` 编成 PG 的 `$n`。
                // 直接调 `session.query` 会绕过这层转换，守卫 SQL 在 PG 上报语法错。
                const result = await session.sql.rawSql(text, params) as R
                statementCount += 1
                if (statementCount === 1) {
                  guardHeld()
                  await release
                }
                return result
              }
              const paused = {
                query: pausedQuery,
                sql: { rawSql: pausedQuery },
              } as unknown as OrmSession
              return await work(paused)
            }, driver),
        }
        const store = new RuntimeTelemetryStore(wrapped)
        eventWrite = store.appendObservedEvent({ nodeId: OWNER, revision: '3' }, {
          key: 'alarm', source: 'opcua', data: { Severity: 1 }, deliveryKey: 'postgres-lock-1',
        })

        await held
        // 第二条连接：模拟设备删除触发器把同一节点的 `archived` 置真。
        let archiveSettled = false
        archive = archiveClient.query(
          'UPDATE iot_node SET archived = true WHERE id = $1', [OWNER],
        ).then((result) => {
          archiveSettled = true
          return result
        })
        const settledEarly = await Promise.race([
          archive.then(() => true),
          Bun.sleep(300).then(() => false),
        ])
        // 先放行再断言：旧 SQL 下事件事务也必须结束，否则失败路径会把测试挂死。
        releaseOnce()
        expect(await eventWrite).toMatchObject({ nodeId: OWNER })
        await archive
        expect(settledEarly).toBe(false)
        expect(archiveSettled).toBe(true)
        expect(await store.appendObservedEvent({ nodeId: OWNER, revision: '3' }, {
          key: 'alarm', source: 'opcua', data: { Severity: 2 }, deliveryKey: 'postgres-lock-2',
        })).toBeNull()
      } finally {
        releaseOnce()
        if (eventWrite !== undefined) await eventWrite.catch(() => undefined)
        if (archive !== undefined) await archive.catch(() => undefined)
        await archiveClient.end()
      }
    })
  })

  test('append() / appendHistory() 与设备归档、装配改版共享行锁', async () => {
    await withFixture(async (fixture) => {
      const db = fixture.db
      const target = {
        nodeId: OWNER,
        revision: '3',
        configuration: { enabled: true, connections: [], properties: [], events: [] },
      } as unknown as Parameters<RuntimeTelemetryStore['append']>[0]
      const batch = [{
        propertyId: FLOW, key: 'flow', value: 1, rawValue: 1, quality: 'OK' as const,
        sourceTimeMillis: Date.now(),
      }]

      // 每轮都新建第二条连接并预先连好：冷建链耗时会被误读成「被锁住」。归档 /
      // 改版事务必须已经在线，300ms 内是否完成才能区分锁粒度。
      const runAgainstContender = async (
        contender: (client: Client) => Promise<unknown>,
        write: (store: RuntimeTelemetryStore) => Promise<unknown>,
      ): Promise<{ readonly settledEarly: boolean; readonly written: unknown }> => {
        const client = new Client({ connectionString: url })
        await client.connect()
        let releaseGuard!: () => void
        const release = new Promise<void>((resolve) => { releaseGuard = resolve })
        let guardHeld!: () => void
        const held = new Promise<void>((resolve) => { guardHeld = resolve })
        let statementCount = 0
        const wrapped: OperationDb = {
          dialect: () => db.dialect(),
          client: () => db.client(),
          query: (text: string, params?: readonly unknown[]) => db.query(text, params),
          transaction: async <T>(work: (session: OrmSession) => Promise<T>, driver?: string) =>
            await db.transaction(async (session) => {
              // 生产代码经 `session.sql.rawSql()` 走执行通道；夹具必须把
              // `sql.rawSql` 与 `query` 指向同一个拦截点，否则只包住 query 的
              // 用例会在 `sql` 上抛错，而不是测到行锁。
              const pausedQuery = async <R extends object = Record<string, unknown>>(
                text: string,
                params?: readonly unknown[],
              ) => {
                // 必须走真的 `session.sql.rawSql`：它负责把 `?` 编成 PG 的 `$n`。
                // 直接调 `session.query` 会绕过这层转换，守卫 SQL 在 PG 上报语法错。
                const result = await session.sql.rawSql(text, params) as R
                statementCount += 1
                if (statementCount === 1) {
                  guardHeld()
                  await release
                }
                return result
              }
              const paused = {
                query: pausedQuery,
                sql: { rawSql: pausedQuery },
              } as unknown as OrmSession
              return await work(paused)
            }, driver),
        }
        const store = new RuntimeTelemetryStore(wrapped)
        let writeResult: Promise<unknown> | undefined
        let raced: Promise<unknown> | undefined
        let released = false
        const releaseOnce = () => {
          if (released) return
          released = true
          releaseGuard()
        }
        try {
          writeResult = write(store)
          await held
          let settled = false
          raced = contender(client).then((result) => {
            settled = true
            return result
          })
          const settledEarly = await Promise.race([
            raced.then(() => true),
            Bun.sleep(300).then(() => false),
          ])
          // 先放行再断言：旧 SQL 下写入也必须结束，否则失败路径会把测试挂死。
          releaseOnce()
          const written = await writeResult
          await raced
          return { settledEarly, written }
        } finally {
          releaseOnce()
          if (writeResult !== undefined) await writeResult.catch(() => undefined)
          if (raced !== undefined) await raced.catch(() => undefined)
          await client.end()
        }
      }

      const archive = await runAgainstContender(
        (client) => client.query('UPDATE iot_node SET archived = true WHERE id = $1', [OWNER]),
        (store) => store.append(target, CONN_A, batch, Date.now(), 0),
      )
      expect(archive.written).toBe(true)
      expect(archive.settledEarly).toBe(false)
      expect(await new RuntimeTelemetryStore(db).append(target, CONN_A, batch, Date.now(), 0)).toBe(false)

      // 归档后再复位节点，单独验证 appendHistory()：它不校验 enabled，仍必须挡住改版。
      await update(fixture, 'iot_node', { archived: false }, { id: OWNER })
      const history = await runAgainstContender(
        (client) => client.query(
          'UPDATE iot_assembly_state SET revision = revision + 1 WHERE owner_id = $1', [OWNER],
        ),
        (store) => store.appendHistory(target, batch),
      )
      expect(history.written).toBe(true)
      expect(history.settledEarly).toBe(false)
      expect(await new RuntimeTelemetryStore(db).appendHistory(target, batch)).toBe(false)
    })
  })

  test('appendObservedEvent() 守卫成功时写 JSONB 与租户，守卫失败时不落行', async () => {
    await withFixture(async (fixture) => {
      const tenant = '2080523674778288136'
      await update(fixture, 'iot_node', { tenant_id: tenant }, { id: OWNER })
      const store = new RuntimeTelemetryStore(fixture.db)
      const view = { nodeId: OWNER, revision: '3' }
      const committed = await store.appendObservedEvent(view, {
        key: 'alarm',
        source: 'opcua',
        data: { Severity: 1, Message: 'low pressure' },
        deliveryKey: 'postgres-guard-ok',
      })
      expect(committed).toMatchObject({
        nodeId: OWNER,
        tenantId: tenant,
        key: 'alarm',
        source: 'opcua',
        sourceTimeMillis: null,
        data: { Severity: 1, Message: 'low pressure' },
      })
      expect(typeof committed?.eventId).toBe('string')
      expect(committed?.eventId).not.toBe('')
      expect(committed?.receivedAtMillis).toEqual(expect.any(Number))
      const { rows } = await fixture.db.connection().query<Record<string, unknown>>(
        'SELECT CAST(device_node_id AS TEXT) AS node_id, CAST(tenant_id AS TEXT) AS tenant_id, '
        + 'configuration_revision, interaction_key, source, data::text AS data '
        + 'FROM iot_observed_event ORDER BY id',
      )
      expect(rows).toHaveLength(1)
      expect(rows[0]?.node_id).toBe(OWNER)
      expect(rows[0]?.tenant_id).toBe(tenant)
      expect(rows[0]?.configuration_revision).toBe('3')
      expect(rows[0]?.interaction_key).toBe('alarm')
      expect(rows[0]?.source).toBe('opcua')
      expect(JSON.parse(String(rows[0]?.data))).toEqual({ Message: 'low pressure', Severity: 1 })

      await update(fixture, 'iot_assembly_state', { revision: 4 }, { owner_id: OWNER })
      expect(await store.appendObservedEvent(view, {
        key: 'alarm', source: 'opcua', data: { stale: true }, deliveryKey: 'postgres-guard-stale',
      })).toBeNull()
      await update(fixture, 'iot_assembly_state', { revision: 3, enabled: false }, { owner_id: OWNER })
      expect(await store.appendObservedEvent(view, {
        key: 'alarm', source: 'opcua', data: { disabled: true }, deliveryKey: 'postgres-guard-disabled',
      })).toBeNull()
      await update(fixture, 'iot_assembly_state', { enabled: true }, { owner_id: OWNER })
      await update(fixture, 'iot_node', { archived: true }, { id: OWNER })
      expect(await store.appendObservedEvent(view, {
        key: 'alarm', source: 'opcua', data: { archived: true }, deliveryKey: 'postgres-guard-archived',
      })).toBeNull()
      const after = await fixture.db.connection().query<{ readonly n: string }>(
        'SELECT COUNT(*)::text AS n FROM iot_observed_event',
      )
      expect(after.rows[0]?.n).toBe('1')
    })
  })
})
