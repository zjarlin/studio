/**
 * 供电拓扑六端点的 **PostgreSQL 方言**守卫（`TS_PG_URL` 门控，未设就整组跳过）。
 *
 * ## 为什么 sql.js 那一份不够
 *
 * `device-topology.test.ts` 已经钉住了全部语义，但它对三类缺陷天然免疫：
 *
 * | 类别 | sql.js | PostgreSQL |
 * | --- | --- | --- |
 * | `id` 列类型 | `INTEGER`（rowid 别名，读回是 number） | `BIGINT`（读回是十进制字符串） |
 * | 关键字匹配 | `LIKE`（SQLite 对 ASCII 原本就不区分大小写） | `ILIKE` |
 * | 多列 `or` 判据 | 渲染成 SQLite 方言 | 渲染成 `$n` 占位符 |
 *
 * 所以这一份**故意与 sql.js 那份重叠**：重叠证明的是「同一句话在两个方言上给同一份
 * 结果」，而不是重复劳动。DDL 照真迁移末态的列类型写（`BIGINT` / `TIMESTAMP` /
 * `TEXT`），不照 sql.js 那份抄。
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type Db as DbConnection,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { DeviceTopologyService } from '../service/device-topology.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'

const url = process.env.TS_PG_URL

const DESCRIPTORS: readonly ModelDescriptor[] = IOT_DEVICE_ENTITIES.map(grmModelOf)

/** 四张表；`id` 全是 `BIGINT`，与真库一致。 */
const SCHEMA: readonly string[] = [
  'DROP TABLE IF EXISTS device_category_mapping',
  'DROP TABLE IF EXISTS iot_device_category',
  'DROP TABLE IF EXISTS base_node_relation',
  'DROP TABLE IF EXISTS iot_device',
  `CREATE TABLE iot_device (
    id BIGINT PRIMARY KEY,
    create_time TIMESTAMP, update_time TIMESTAMP, updater BIGINT, creator BIGINT,
    name TEXT, deleted INTEGER NOT NULL DEFAULT 0, tenant_id BIGINT,
    online_time TIMESTAMP, offline_time TIMESTAMP, active_time TIMESTAMP,
    keepalive_time INTEGER, latitude DOUBLE PRECISION, longitude DOUBLE PRECISION,
    device_key TEXT, serial_number TEXT, industry_type TEXT, node_type TEXT NOT NULL,
    address TEXT, config TEXT, video_url TEXT, image TEXT,
    rated_current DOUBLE PRECISION, status INTEGER NOT NULL, install_date TEXT, device_status TEXT,
    display_config TEXT, rule_plan_id BIGINT, topology_limit_current DOUBLE PRECISION,
    namespace TEXT
  )`,
  `CREATE TABLE iot_device_category (
    id BIGINT PRIMARY KEY, name TEXT, namespace TEXT NOT NULL, node_type TEXT NOT NULL
  )`,
  `CREATE TABLE device_category_mapping (
    device_id BIGINT NOT NULL,
    iot_device_category_do_id BIGINT NOT NULL,
    PRIMARY KEY (device_id, iot_device_category_do_id)
  )`,
  `CREATE TABLE base_node_relation (
    id BIGINT PRIMARY KEY,
    create_time TIMESTAMP, update_time TIMESTAMP,
    graph_id BIGINT, graph_version INTEGER NOT NULL DEFAULT 1,
    from_node_id BIGINT NOT NULL, to_node_id BIGINT NOT NULL,
    relation TEXT, slot TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0
  )`,
]

const TENANT = '2002'
const PLAN = '31'

/**
 * 19 位雪花号量级的编号（每个都超过 `Number.MAX_SAFE_INTEGER`，只有字符串传法
 * 指得回同一行；同时都在 int64 内）。
 */
const SUBSTATION = '2123456789012345678'
const LOW_VOLTAGE = '2123456789012345679'
const SWITCH = '2123456789012345681'
const CABLE = '2123456789012345682'
const TERMINAL = '2123456789012345683'

interface Fixture {
  readonly db: DbConnection
  readonly topology: DeviceTopologyService
  readonly dispose: () => Promise<void>
}

const opened: Fixture[] = []

async function openDatabase(): Promise<Fixture> {
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: { url: url!, naming: namingOverridesOfDescriptors(DESCRIPTORS) },
  })
  const db = root.grmDb
  db.useDriver(postgresDriver)
  const { models } = splitModelsOfDescriptors(DESCRIPTORS)
  db.registerModels('iot-device-topology-pg-tests', models)
  await db.ready()
  for (const statement of SCHEMA) await db.connection().query(statement)
  await seed(db)
  const fixture: Fixture = {
    db,
    topology: new DeviceTopologyService(db),
    dispose: async () => { await fiber.dispose() },
  }
  opened.push(fixture)
  return fixture
}

async function seed(db: DbConnection): Promise<void> {
  const devices: readonly [string, string, string, number | null][] = [
    [SUBSTATION, '玻璃园区变电站', 'substation', null],
    [LOW_VOLTAGE, '玻璃产线低压受总', 'low_voltage', null],
    [SWITCH, '钢化炉共用刀闸', 'switch', 12.5],
    [CABLE, '钢化炉高负载电缆', 'cable', null],
    [TERMINAL, '2#钢化炉', 'DEVICE', null],
  ]
  for (const [id, name, nodeType, limit] of devices) {
    await db.connection().query(
      `INSERT INTO iot_device
        (id, name, deleted, status, node_type, namespace, tenant_id, rule_plan_id,
         topology_limit_current, create_time, update_time)
       VALUES ($1, $2, 0, 1, $3, 'iot', $4, $5, $6, '2026-12-01 00:00:00', '2026-12-01 00:00:00')`,
      [id, name, nodeType, TENANT, PLAN, limit],
    )
  }
  await db.connection().query(
    `INSERT INTO iot_device_category (id, name, namespace, node_type) VALUES (9101, '配电柜', 'iot', 'DEVICE_CATEGORY')`,
  )
  await db.connection().query(
    `INSERT INTO device_category_mapping (device_id, iot_device_category_do_id) VALUES ($1, 9101)`,
    [SWITCH],
  )
  const edges: readonly [string, string | null, string, string][] = [
    ['1', PLAN, SUBSTATION, LOW_VOLTAGE],
    ['2', PLAN, LOW_VOLTAGE, SWITCH],
    ['3', PLAN, LOW_VOLTAGE, CABLE],
    ['4', PLAN, SWITCH, TERMINAL],
    ['8', null, SUBSTATION, LOW_VOLTAGE],
  ]
  for (const [id, graphId, from, to] of edges) {
    await db.connection().query(
      `INSERT INTO base_node_relation
        (id, graph_id, graph_version, from_node_id, to_node_id, relation, slot, sort)
       VALUES ($1, $2, 1, $3, $4, 'inclusion', '', 0)`,
      [id, graphId, from, to],
    )
  }
}

afterAll(async () => {
  for (const fixture of opened) await fixture.dispose()
})

describe.skipIf(url === undefined)('供电拓扑（真 PostgreSQL）', () => {
  test('默认图：`BIGINT` 读回字符串，19 位编号不折损，`graphId` 为 NULL 时键缺席', async () => {
    const fixture = await openDatabase()
    const graph = await fixture.topology.findTopology(null, null, null, TENANT)
    expect(graph.nodes.map((node) => node.device.id)).toEqual([SUBSTATION, LOW_VOLTAGE])
    // 这条断言是这一份存在的理由：`2123456789012345678` 经 `Number()` 会变成
    // `2123456789012345800`，落回字符串就指不回原行。
    expect(graph.nodes[0]!.device.id).toBe('2123456789012345678')
    expect(String(Number(SUBSTATION))).not.toBe(SUBSTATION)
    expect(graph.relations.map((relation) => relation.id)).toEqual(['8'])
    expect(Object.hasOwn(graph.relations[0]!, 'graphId')).toBe(false)
  })

  test('关键字走 `ILIKE`：大小写与中文都按包含匹配', async () => {
    const fixture = await openDatabase()
    expect((await fixture.topology.findTopology(null, null, '电缆', TENANT)).nodes.map((n) => n.device.id))
      .toEqual([CABLE])
    // 关键词只筛「根」，不沿边展开：命中刀闸、电缆与终端三台。
    expect((await fixture.topology.findTopology(null, null, '钢化炉', TENANT)).nodes.map((n) => n.device.id).sort())
      .toEqual([SWITCH, CABLE, TERMINAL].sort())
  })

  test('树：路径 id、子边排序与 `limitCurrent` 的 DOUBLE PRECISION 读回', async () => {
    const fixture = await openDatabase()
    const tree = await fixture.topology.findTopologyTree({ rulePlanId: PLAN, selectParentMode: false }, TENANT)
    expect(tree.map((node) => node.deviceId)).toEqual([SUBSTATION])
    const lowVoltage = tree[0]!.children[0]!
    expect(lowVoltage.id).toBe(`device:${SUBSTATION}/${LOW_VOLTAGE}`)
    expect(lowVoltage.children.map((node) => node.deviceId)).toEqual([SWITCH, CABLE])
    expect(lowVoltage.children[0]!.limitCurrent).toBe(12.5)
    expect(lowVoltage.children[0]!.categories.map((category) => category.id)).toEqual(['9101'])
  })

  test('POST：新行写入访问租户，同一请求的返回树能看到它', async () => {
    const fixture = await openDatabase()
    const response = await fixture.topology.saveTopologyNode(
      { rulePlanId: PLAN, name: 'PG 探针变电站', nodeType: 'substation', pid: '0' },
      TENANT,
    )
    expect(response.map((node) => node.deviceId)).toContain(SUBSTATION)
    expect(response).toHaveLength(2)
    const created = await fixture.db.connection().query(
      `SELECT id, tenant_id FROM iot_device WHERE name = 'PG 探针变电站'`,
    )
    expect(created.rows).toHaveLength(1)
    const row = created.rows[0] as Record<string, unknown>
    // PG 的 BIGINT 由驱动读回十进制文本；比较前统一转文本，避免把 19 位租户号
    // 交给 Number。新节点与请求共用租户，因此同一事务里的返回树按租户命中它。
    expect(String(row.tenant_id)).toBe(TENANT)
    expect(String(row.id).startsWith('9')).toBe(true)
  })

  test('PUT + DELETE：限流写 NULL、软删只动供电类型', async () => {
    const fixture = await openDatabase()
    await fixture.topology.editTopologyNode(
      { rulePlanId: PLAN, deviceId: SWITCH, name: '钢化炉共用刀闸', nodeType: 'switch', pid: '0' },
      TENANT,
    )
    const edited = await fixture.db.connection().query(
      `SELECT topology_limit_current FROM iot_device WHERE id = $1`,
      [SWITCH],
    )
    expect((edited.rows[0] as Record<string, unknown>).topology_limit_current).toBeNull()

    // 上一步 `pid=0` 已把「低压受总 → 刀闸」这条边删掉，刀闸不再在低压受总的
    // 下游；于是这一步的级联只带走电缆，刀闸与终端都留着重面。
    await fixture.topology.deleteTopologyNode({ deviceId: LOW_VOLTAGE, rulePlanId: PLAN }, TENANT)
    const deleted = await fixture.db.connection().query(
      `SELECT id, deleted FROM iot_device ORDER BY id`,
    )
    const byId = new Map((deleted.rows as Record<string, unknown>[]).map((row) => [String(row.id), Number(row.deleted)]))
    expect(byId.get(LOW_VOLTAGE)).toBe(1)
    expect(byId.get(CABLE)).toBe(1)
    expect(byId.get(SWITCH)).toBe(0)
    expect(byId.get(TERMINAL)).toBe(0)
    expect(byId.get(SUBSTATION)).toBe(0)
  })
})
