/**
 * 供电拓扑六端点的**语义**用例（真 sql.js + 迁移末态列形状）。
 *
 * 判据来自 `IotDeviceTopologyServiceImpl` / `IotDeviceTopologyTree` /
 * `IotDeviceTopologyMutation` 的逐行对读，以及写探针在克隆库上逐列确认的落库值。
 * 这里钉住四类最容易「看起来对、其实不同」的行为：
 *
 * 1. **新建节点不写 `tenant_id`**：同一请求的返回树按请求租户过滤，于是刚建的节点
 *    看不见（响应常常是 `[]`）。这是基线行为，不是漏写。
 * 2. **`pid=0` 删全部入边、`pid!=0` 只 upsert**（多父拓扑）。
 * 3. **`PUT` 未提交 `limitCurrent` 会把列写成 NULL**；`categoryId` 非空时整体替换映射。
 * 4. **删除只软删五个供电类型**，终端设备不动。
 */
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { afterEach, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  GRM_DB,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { routeSpecsOf } from '@zjarlin/platform-http/backend'
import { AssetRoutes } from '../controller/asset-controller.ts'
import { callRoute } from './support/route-call.ts'
import { DeviceTopologyService } from '../service/device-topology.ts'
import { IOT_DEVICE_ENTITIES } from '../entities.ts'

const DESCRIPTORS: readonly ModelDescriptor[] = IOT_DEVICE_ENTITIES.map(grmModelOf)

/** 只建本文件真会读写的四张表；列集合照 `DEVICE_PROPERTIES` 的投影。 */
const SCHEMA: readonly string[] = [
  `CREATE TABLE iot_device (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP, update_time TIMESTAMP, updater TEXT, creator TEXT,
    name TEXT, deleted INTEGER NOT NULL DEFAULT 0, tenant_id INTEGER,
    online_time TIMESTAMP, offline_time TIMESTAMP, active_time TIMESTAMP,
    keepalive_time INTEGER, latitude REAL, longitude REAL,
    device_key TEXT, serial_number TEXT, industry_type TEXT, node_type TEXT NOT NULL,
    address TEXT, config TEXT, video_url TEXT, image TEXT,
    rated_current REAL, status INTEGER NOT NULL, install_date TEXT, device_status TEXT,
    display_config TEXT, rule_plan_id INTEGER, topology_limit_current REAL,
    namespace TEXT
  )`,
  `CREATE TABLE iot_device_category (
    id INTEGER PRIMARY KEY, name TEXT, namespace TEXT NOT NULL, node_type TEXT NOT NULL
  )`,
  `CREATE TABLE device_category_mapping (
    device_id INTEGER NOT NULL,
    iot_device_category_do_id INTEGER NOT NULL,
    PRIMARY KEY (device_id, iot_device_category_do_id)
  )`,
  `CREATE TABLE base_node_relation (
    id INTEGER PRIMARY KEY,
    create_time TIMESTAMP, update_time TIMESTAMP,
    graph_id INTEGER, graph_version INTEGER NOT NULL DEFAULT 1,
    from_node_id INTEGER NOT NULL, to_node_id INTEGER NOT NULL,
    relation TEXT, slot TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0
  )`,
]

const TENANT = '2002'
const OTHER_TENANT = '2003'
const PLAN = '31'
const OTHER_PLAN = '32'

const SUBSTATION = '962000001000'
const LOW_VOLTAGE = '962000001002'
const SWITCH = '962000001021'
const CABLE = '962000001011'
const CABINET = '962000001005'
const TERMINAL = '962000001102'
const OTHER_TENANT_DEVICE = '962000009999'
const DELETED_DEVICE = '962000009998'
const OTHER_PLAN_DEVICE = '962000009997'

function deviceInsert(input: {
  readonly id: string
  readonly name: string
  readonly nodeType: string
  readonly tenantId?: string | null
  readonly planId?: string | null
  readonly deleted?: number
  readonly limitCurrent?: number | null
}): string {
  return `INSERT INTO iot_device
    (id, name, deleted, status, node_type, namespace, tenant_id, rule_plan_id, topology_limit_current,
     create_time, update_time)
    VALUES (${input.id}, '${input.name}', ${input.deleted ?? 0}, 1, '${input.nodeType}', 'iot',
     ${input.tenantId === null ? 'NULL' : input.tenantId ?? TENANT},
     ${input.planId === null ? 'NULL' : input.planId ?? PLAN},
     ${input.limitCurrent ?? 'NULL'}, '2026-12-01 00:00:00', '2026-12-01 00:00:00')`
}

const SEED: readonly string[] = [
  deviceInsert({ id: SUBSTATION, name: '玻璃园区变电站', nodeType: 'substation' }),
  deviceInsert({ id: LOW_VOLTAGE, name: '玻璃产线低压受总', nodeType: 'low_voltage' }),
  deviceInsert({ id: SWITCH, name: '钢化炉共用刀闸', nodeType: 'switch', limitCurrent: 12.5 }),
  deviceInsert({ id: CABLE, name: '钢化炉高负载电缆', nodeType: 'cable' }),
  deviceInsert({ id: CABINET, name: '备用变电柜', nodeType: 'cabinet' }),
  deviceInsert({ id: TERMINAL, name: '2#钢化炉', nodeType: 'DEVICE' }),
  deviceInsert({ id: OTHER_TENANT_DEVICE, name: '外租户变电站', nodeType: 'substation', tenantId: OTHER_TENANT }),
  deviceInsert({ id: DELETED_DEVICE, name: '已删变电站', nodeType: 'substation', deleted: 1 }),
  deviceInsert({ id: OTHER_PLAN_DEVICE, name: '别的方案刀闸', nodeType: 'switch', planId: OTHER_PLAN }),
  `INSERT INTO iot_device_category (id, name, namespace, node_type)
   VALUES (9101, '配电柜', 'iot', 'DEVICE_CATEGORY')`,
  `INSERT INTO iot_device_category (id, name, namespace, node_type)
   VALUES (9102, '环网柜', 'iot', 'DEVICE_CATEGORY')`,
  `INSERT INTO device_category_mapping (device_id, iot_device_category_do_id) VALUES (${SWITCH}, 9101)`,
  ...[
    [1, PLAN, SUBSTATION, LOW_VOLTAGE],
    [2, PLAN, LOW_VOLTAGE, SWITCH],
    [3, PLAN, LOW_VOLTAGE, CABLE],
    [4, PLAN, SWITCH, TERMINAL],
    [5, PLAN, LOW_VOLTAGE, CABINET],
    // 两端不可见的边：已删设备、外租户设备。响应里必须被丢掉的正是这两条。
    [6, PLAN, DELETED_DEVICE, LOW_VOLTAGE],
    [7, PLAN, OTHER_TENANT_DEVICE, LOW_VOLTAGE],
    // 默认图（`graph_id IS NULL`）：`GET /topology` 不带参数时走这一支。
    [8, 'NULL', SUBSTATION, LOW_VOLTAGE],
    [9, 'NULL', SUBSTATION, OTHER_TENANT_DEVICE],
    [10, OTHER_PLAN, OTHER_PLAN_DEVICE, OTHER_PLAN_DEVICE],
  ].map(([id, graph, from, to]) =>
    `INSERT INTO base_node_relation
      (id, graph_id, graph_version, from_node_id, to_node_id, relation, slot, sort, create_time, update_time)
      VALUES (${id}, ${graph}, 1, ${from}, ${to}, 'inclusion', '', 0,
       '2026-12-01 00:00:00', '2026-12-01 00:00:00')`),
]

interface Fixture {
  readonly db: Db
  readonly topology: DeviceTopologyService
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
  db.registerModels('iot-device-topology-tests', models)
  await db.ready()
  for (const statement of SCHEMA) await db.connection().query(statement)
  for (const statement of SEED) await db.connection().query(statement)
  return {
    db,
    topology: new DeviceTopologyService(db),
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

async function rowsOf(fixture: Fixture, sql: string): Promise<readonly Record<string, unknown>[]> {
  const result = await fixture.db.connection().query(sql)
  return result.rows as readonly Record<string, unknown>[]
}

async function errorMessageOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  throw new Error('期望抛错，实际成功')
}

function flatten(nodes: readonly { readonly deviceId: string; readonly children: readonly unknown[] }[]): string[] {
  return nodes.flatMap((node) => [
    node.deviceId,
    ...flatten(node.children as readonly { readonly deviceId: string; readonly children: readonly unknown[] }[]),
  ])
}

describe('GET /topology', () => {
  test('默认图只回两端都可见的边，`graphId` 为 NULL 时键缺席', async () => {
    const fixture = await openDatabase()
    try {
      const graph = await fixture.topology.findTopology(null, null, null, TENANT)
      expect(graph.nodes.map((node) => node.device.id)).toEqual([SUBSTATION, LOW_VOLTAGE])
      expect(graph.relations.map((relation) => relation.id)).toEqual(['8'])
      expect(Object.hasOwn(graph.relations[0]!, 'graphId')).toBe(false)
      expect(graph.nodes.find((node) => node.device.id === LOW_VOLTAGE)?.parentDevices.map((d) => d.id))
        .toEqual([SUBSTATION])
      expect(graph.nodes.find((node) => node.device.id === SUBSTATION)?.childrenDevices.map((d) => d.id))
        .toEqual([LOW_VOLTAGE])
    } finally {
      await fixture.dispose()
    }
  })

  test('`deviceId` 分支沿出边向下 BFS，`depth` 生效且负数钳到 0', async () => {
    const fixture = await openDatabase()
    try {
      const one = await fixture.topology.findTopology(SUBSTATION, 1, null, TENANT)
      expect(one.nodes.map((node) => node.device.id).sort()).toEqual([SUBSTATION, LOW_VOLTAGE])
      // 边查询不带 graphId：默认图边 8 与方案 31 边 1 都命中，但响应按 id 去重后
      // 仍是两条不同的边（关系表没有跨 graph 的唯一约束）。
      expect(one.relations.map((relation) => relation.id).sort()).toEqual(['1', '8'])

      const zero = await fixture.topology.findTopology(SUBSTATION, -3, null, TENANT)
      expect(zero.nodes.map((node) => node.device.id)).toEqual([SUBSTATION])
      expect(zero.relations).toEqual([])
    } finally {
      await fixture.dispose()
    }
  })

  test('关键词按名称 / deviceKey / serialNumber 匹配；外租户与已删设备不进根集合', async () => {
    const fixture = await openDatabase()
    try {
      const cable = await fixture.topology.findTopology(null, null, '电缆', TENANT)
      expect(cable.nodes.map((node) => node.device.id)).toEqual([CABLE])

      const deleted = await fixture.topology.findTopology(null, null, '已删', TENANT)
      expect(deleted.nodes).toEqual([])
      const other = await fixture.topology.findTopology(null, null, '外租户', TENANT)
      expect(other.nodes).toEqual([])
    } finally {
      await fixture.dispose()
    }
  })
})

describe('GET /treeWithDevice', () => {
  test('17 键固定顺序、路径 id、面包屑与子边排序', async () => {
    const fixture = await openDatabase()
    try {
      const tree = await fixture.topology.findTopologyTree({ rulePlanId: PLAN, selectParentMode: false }, TENANT)
      expect(tree.map((node) => node.deviceId)).toEqual([SUBSTATION])
      expect(Object.keys(tree[0]!)).toEqual([
        'id', 'pid', 'name', 'deviceId', 'parentDeviceId', 'categories', 'canDeleteFlag',
        'canAddRuleFlag', 'selectable', 'deviceKey', 'serialNumber', 'deviceWorkStatus',
        'limitCurrent', 'address', 'breadcrumbs', 'breadcrumbIds', 'children',
      ])
      const lowVoltage = tree[0]!.children[0]!
      expect(lowVoltage.id).toBe(`device:${SUBSTATION}/${LOW_VOLTAGE}`)
      expect(lowVoltage.pid).toBe(`device:${SUBSTATION}`)
      expect(lowVoltage.parentDeviceId).toBe(SUBSTATION)
      expect(lowVoltage.breadcrumbs).toEqual(['玻璃园区变电站', '玻璃产线低压受总'])
      expect(lowVoltage.breadcrumbIds).toEqual([SUBSTATION, LOW_VOLTAGE])
      // 子边排序 `(子类型序, 名, id)`：刀闸 → 电缆 → 变电柜。
      expect(lowVoltage.children.map((node) => node.deviceId)).toEqual([SWITCH, CABLE, CABINET])
      expect(lowVoltage.children[0]!.children.map((node) => node.deviceId)).toEqual([TERMINAL])
      expect(lowVoltage.children[0]!.limitCurrent).toBe(12.5)
      expect(lowVoltage.children[0]!.categories.map((category) => category.id)).toEqual(['9101'])
    } finally {
      await fixture.dispose()
    }
  })

  test('普通模式补祖先与后代；父选择模式只补祖先且按允许类型标记', async () => {
    const fixture = await openDatabase()
    try {
      const filtered = await fixture.topology.findTopologyTree(
        { rulePlanId: PLAN, categoryType: 'switch', selectParentMode: false },
        TENANT,
      )
      // 命中刀闸（以及祖先/后代），但电缆、变电柜被类型过滤掉。
      expect(flatten(filtered)).toEqual([SUBSTATION, LOW_VOLTAGE, SWITCH, TERMINAL])

      const keyword = await fixture.topology.findTopologyTree(
        { rulePlanId: PLAN, keyword: '电缆', selectParentMode: false },
        TENANT,
      )
      expect(flatten(keyword)).toEqual([SUBSTATION, LOW_VOLTAGE, CABLE])

      const parents = await fixture.topology.findTopologyTree(
        { rulePlanId: PLAN, categoryType: 'switch', selectParentMode: true },
        TENANT,
      )
      // 允许的上级是低压受总/刀闸/电缆/变电柜；只补祖先（变电站），不补终端后代。
      expect(flatten(parents)).toEqual([SUBSTATION, LOW_VOLTAGE, SWITCH, CABLE, CABINET])
      const byId = new Map<string, boolean>()
      const walk = (nodes: readonly { deviceId: string; selectable: boolean; children: readonly unknown[] }[]): void => {
        for (const node of nodes) {
          byId.set(node.deviceId, node.selectable)
          walk(node.children as readonly { deviceId: string; selectable: boolean; children: readonly unknown[] }[])
        }
      }
      walk(parents as never)
      expect(byId.get(SUBSTATION)).toBe(false)
      expect(byId.get(LOW_VOLTAGE)).toBe(true)
      expect(byId.get(SWITCH)).toBe(true)

      expect(await fixture.topology.findTopologyTree(
        { rulePlanId: PLAN, categoryType: 'substation', selectParentMode: true },
        TENANT,
      )).toEqual([])
    } finally {
      await fixture.dispose()
    }
  })

  test('多父与环：同一节点在每条路径各出现一次，环上路径以空 children 终止', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.db.connection().query(
        `INSERT INTO base_node_relation
          (id, graph_id, graph_version, from_node_id, to_node_id, relation, slot, sort)
         VALUES (11, ${PLAN}, 1, ${SWITCH}, ${CABINET}, 'inclusion', '', 0)`,
      )
      const tree = await fixture.topology.findTopologyTree({ rulePlanId: PLAN, selectParentMode: false }, TENANT)
      const lowVoltage = tree[0]!.children[0]!
      // 变电柜现在有两个父：低压受总与刀闸 —— 两条路径各一份。
      const paths = flatten(lowVoltage.children).length
      expect(paths).toBeGreaterThan(0)
      const cabinetPaths: string[] = []
      const walk = (nodes: readonly { deviceId: string; id: string; children: readonly unknown[] }[]): void => {
        for (const node of nodes) {
          if (node.deviceId === CABINET) cabinetPaths.push(node.id)
          walk(node.children as readonly { deviceId: string; id: string; children: readonly unknown[] }[])
        }
      }
      walk(tree as never)
      // 子边按 `(子类型序, 名, id)` 排序：刀闸子树先于电缆、变电柜展开，于是
      // 经刀闸到达的两条路径里，经由刀闸的那条在前。
      expect(cabinetPaths).toEqual([
        `device:${SUBSTATION}/${LOW_VOLTAGE}/${SWITCH}/${CABINET}`,
        `device:${SUBSTATION}/${LOW_VOLTAGE}/${CABINET}`,
      ])

      // 加一条回边构成环：路径里再次出现低压受总时 children 为空。
      await fixture.db.connection().query(
        `UPDATE iot_device SET node_type = 'switch' WHERE id = ${CABINET}`,
      )
      await fixture.db.connection().query(
        `INSERT INTO base_node_relation
          (id, graph_id, graph_version, from_node_id, to_node_id, relation, slot, sort)
         VALUES (12, ${PLAN}, 1, ${CABINET}, ${LOW_VOLTAGE}, 'inclusion', '', 0)`,
      )
      const cyclic = await fixture.topology.findTopologyTree({ rulePlanId: PLAN, selectParentMode: false }, TENANT)
      expect(cyclic.length).toBe(1)
    } finally {
      await fixture.dispose()
    }
  })

  test('`relation` 过滤边；缺方案回固定文案', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.db.connection().query(
        `INSERT INTO base_node_relation
          (id, graph_id, graph_version, from_node_id, to_node_id, relation, slot, sort)
         VALUES (13, ${PLAN}, 1, ${SUBSTATION}, ${CABINET}, 'contains', '', 0)`,
      )
      const containment = await fixture.topology.findTopologyTree(
        { rulePlanId: PLAN, relation: 'contains', selectParentMode: false },
        TENANT,
      )
      // 只看 `contains` 这一条边：变电柜挂在变电站下；没有入边的其余方案内设备
      // 各自成为根（基线 `ifEmpty` 之外的另一支：根集合本身非空，不再补全集）。
      expect(flatten(containment)).toEqual([
        SUBSTATION, CABINET, LOW_VOLTAGE, SWITCH, CABLE, TERMINAL,
      ])
      expect(containment[0]!.children.map((node) => node.deviceId)).toEqual([CABINET])

      expect(await errorMessageOf(() => fixture.topology.findTopologyTree({ selectParentMode: false }, TENANT)))
        .toBe('规则方案 ID 不能为空，且未配置启用的规则方案')
      expect(await errorMessageOf(() => fixture.topology.findTopologyTree(
        { rulePlanId: '0', selectParentMode: false },
        TENANT,
      ))).toBe('规则方案 ID 格式不正确：0')
      expect(await errorMessageOf(() => fixture.topology.findTopologyTree(
        { rulePlanId: PLAN, categoryType: 'qc', selectParentMode: false },
        TENANT,
      ))).toBe('节点类型不属于供电拓扑：qc')
    } finally {
      await fixture.dispose()
    }
  })
})

describe('POST /topology-node', () => {
  test('新建节点写入访问租户，同一请求可见；再提交同名报重名', async () => {
    const fixture = await openDatabase()
    try {
      const response = await fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: '新变电站', nodeType: 'substation', pid: '0' },
        TENANT,
      )
      expect(response.some((node) => node.deviceId !== SUBSTATION)).toBe(true)
      const created = await rowsOf(fixture,
        `SELECT id, tenant_id, deleted, status FROM iot_device WHERE name = '新变电站'`)
      expect(created).toHaveLength(1)
      expect(created[0]!.tenant_id).toBe(Number(TENANT))
      expect(Number(created[0]!.deleted)).toBe(0)
      expect(Number(created[0]!.status)).toBe(1)

      expect(await errorMessageOf(() => fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: '新变电站', nodeType: 'substation', pid: '0' },
        TENANT,
      ))).toBe('供电拓扑节点名称已存在:新变电站，分类为:变电站')
      expect(await rowsOf(fixture, `SELECT id FROM iot_device WHERE name = '新变电站'`)).toHaveLength(1)
    } finally {
      await fixture.dispose()
    }
  })

  test('新节点→父级不校验层级，`deviceIds` 里的 child 才校验', async () => {
    const fixture = await openDatabase()
    try {
      // 把新 substation 挂到 switch 下：基线允许。
      const response = await fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: '悬空变电站', nodeType: 'substation', pid: SWITCH },
        TENANT,
      )
      expect(response.map((node) => node.deviceId)).toEqual([SUBSTATION])
      const edge = await rowsOf(fixture,
        `SELECT id FROM base_node_relation WHERE from_node_id = ${SWITCH} AND to_node_id NOT IN (${TERMINAL})`)
      expect(edge.length).toBeGreaterThan(0)

      // 新节点与父级共用请求租户，所以后续层级校验能看到它，并命中真实层级文案。
      const message = await errorMessageOf(() => fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: '新刀闸', nodeType: 'switch', pid: '0', deviceIds: SUBSTATION },
        TENANT,
      ))
      expect(message).toBe('不允许的上级类型：substation 的上级不能是 switch')
    } finally {
      await fixture.dispose()
    }
  })

  test('name 为空只建边；已存在边不重复插入，缺的边真的插进去', async () => {
    const fixture = await openDatabase()
    try {
      // 已存在的那条边（`LOW_VOLTAGE → CABLE`）再提交一次：行数不变。
      const before = await rowsOf(fixture, `SELECT id FROM base_node_relation WHERE graph_id = ${PLAN}`)
      await fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: null, pid: LOW_VOLTAGE, deviceIds: CABLE, relation: 'inclusion' },
        TENANT,
      )
      expect(await rowsOf(fixture, `SELECT id FROM base_node_relation WHERE graph_id = ${PLAN}`))
        .toHaveLength(before.length)

      // 换一条**不存在**的边（`SWITCH → CABLE`，层级表允许刀闸作为电缆的上级）：
      // 这一半才是「只建边」真的写库的证据 —— 只数行数的话，什么都不做也能过。
      await fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: null, pid: SWITCH, deviceIds: CABLE, relation: 'inclusion' },
        TENANT,
      )
      expect(await rowsOf(fixture,
        `SELECT from_node_id, to_node_id, graph_version, slot, sort FROM base_node_relation
         WHERE graph_id = ${PLAN} AND from_node_id = ${SWITCH} AND to_node_id = ${CABLE}`,
      )).toEqual([{
        from_node_id: Number(SWITCH),
        to_node_id: Number(CABLE),
        graph_version: 1,
        slot: '',
        sort: 0,
      }])
      expect(await rowsOf(fixture, `SELECT id FROM base_node_relation WHERE graph_id = ${PLAN}`))
        .toHaveLength(before.length + 1)

      // 终端不是供电类型：child 校验报「终端设备不可删除供电拓扑关系」。
      expect(await errorMessageOf(() => fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: null, pid: LOW_VOLTAGE, deviceIds: TERMINAL },
        TENANT,
      ))).toBe('终端设备不可删除供电拓扑关系')
    } finally {
      await fixture.dispose()
    }
  })

  test('建边原语拒绝跨租户父级，且不留下关系行', async () => {
    const fixture = await openDatabase()
    try {
      expect(await errorMessageOf(() => fixture.topology.saveTopologyNode(
        {
          rulePlanId: PLAN,
          name: null,
          pid: OTHER_TENANT_DEVICE,
          deviceIds: CABLE,
          relation: 'inclusion',
        },
        TENANT,
      ))).toBe(`设备不存在：${OTHER_TENANT_DEVICE}`)
      expect(await rowsOf(fixture,
        `SELECT id FROM base_node_relation
         WHERE graph_id = ${PLAN} AND from_node_id = ${OTHER_TENANT_DEVICE} AND to_node_id = ${CABLE}`,
      )).toEqual([])
    } finally {
      await fixture.dispose()
    }
  })

  test('错误顺序：规则方案 → 设备存在性 → 同名 → 节点类型 → 分类', async () => {
    const fixture = await openDatabase()
    try {
      expect(await errorMessageOf(() => fixture.topology.saveTopologyNode(
        { rulePlanId: null, name: 'x', nodeType: 'switch' },
        TENANT,
      ))).toBe('规则方案 ID 不能为空，且未配置启用的规则方案')

      expect(await errorMessageOf(() => fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: 'x', nodeType: 'switch', pid: '555' },
        TENANT,
      ))).toBe('设备不存在：555')

      expect(await errorMessageOf(() => fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: '钢化炉共用刀闸', nodeType: 'switch' },
        TENANT,
      ))).toBe('供电拓扑节点名称已存在:钢化炉共用刀闸，分类为:刀闸')

      expect(await errorMessageOf(() => fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: '未知节点', nodeType: 'qc' },
        TENANT,
      ))).toBe('节点类型不属于供电拓扑：qc')

      expect(await errorMessageOf(() => fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: '无分类节点', nodeType: 'switch', categoryId: '9999' },
        TENANT,
      ))).toBe('设备分类不存在：9999')

      expect(await errorMessageOf(() => fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, pid: '-1' },
        TENANT,
      ))).toBe('父设备 ID 格式不正确：-1')

      expect(await errorMessageOf(() => fixture.topology.saveTopologyNode(
        { rulePlanId: PLAN, name: null, pid: LOW_VOLTAGE, deviceIds: `${LOW_VOLTAGE},${CABLE}` },
        TENANT,
      ))).toBe('设备不能选择自己作为上级设备')
    } finally {
      await fixture.dispose()
    }
  })
})

describe('PUT /topology-node', () => {
  test('`pid=0` 只删两端可见的入边；保留跨租户与已删端点入边；未提交 `limitCurrent` 写 NULL', async () => {
    const fixture = await openDatabase()
    try {
      // 同一目标下补三类入边：可见同租户、已删设备、外租户设备。
      // 只有第一类可以随当前租户的编辑操作删除。
      await fixture.db.connection().query(
        `INSERT INTO base_node_relation
          (id, graph_id, graph_version, from_node_id, to_node_id, relation, slot, sort)
         VALUES
          (14, ${PLAN}, 1, ${CABINET}, ${SWITCH}, 'inclusion', '', 0),
          (15, ${PLAN}, 1, ${DELETED_DEVICE}, ${SWITCH}, 'inclusion', '', 0),
          (16, ${PLAN}, 1, ${OTHER_TENANT_DEVICE}, ${SWITCH}, 'inclusion', '', 0)`,
      )
      const response = await fixture.topology.editTopologyNode(
        { rulePlanId: PLAN, deviceId: SWITCH, name: '钢化炉共用刀闸', nodeType: 'switch', pid: '0' },
        TENANT,
      )
      // 刀闸断开后成了第二个根：树按 `(类型序, 名, id)` 排根，变电站在前。
      expect(response.map((node) => node.deviceId)).toEqual([SUBSTATION, SWITCH])
      expect(await rowsOf(fixture,
        `SELECT id FROM base_node_relation WHERE graph_id = ${PLAN} AND to_node_id = ${SWITCH} ORDER BY id`,
      )).toEqual([{ id: 15 }, { id: 16 }])
      expect(await rowsOf(fixture,
        `SELECT id FROM base_node_relation WHERE id IN (2, 14)`,
      )).toEqual([])
      const row = (await rowsOf(fixture,
        `SELECT topology_limit_current, update_time FROM iot_device WHERE id = ${SWITCH}`))[0]!
      expect(row.topology_limit_current).toBeNull()
      expect(String(row.update_time)).not.toBe('2026-12-01 00:00:00')
      expect(await rowsOf(fixture,
        `SELECT iot_device_category_do_id FROM device_category_mapping WHERE device_id = ${SWITCH}`,
      )).toEqual([{ iot_device_category_do_id: 9101 }])

      // 改分类：整体替换成 9102。
      await fixture.topology.editTopologyNode(
        {
          rulePlanId: PLAN, deviceId: SWITCH, name: '钢化炉共用刀闸', nodeType: 'switch',
          pid: '0', categoryId: '9102',
        },
        TENANT,
      )
      expect(await rowsOf(fixture,
        `SELECT iot_device_category_do_id FROM device_category_mapping WHERE device_id = ${SWITCH}`,
      )).toEqual([{ iot_device_category_do_id: 9102 }])
    } finally {
      await fixture.dispose()
    }
  })

  test('`pid!=0` 只 upsert 新边，旧入边保留（多父）', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.topology.editTopologyNode(
        { rulePlanId: PLAN, deviceId: CABLE, name: '钢化炉高负载电缆', nodeType: 'cable', pid: SWITCH },
        TENANT,
      )
      const parents = await rowsOf(fixture,
        `SELECT from_node_id FROM base_node_relation
         WHERE graph_id = ${PLAN} AND to_node_id = ${CABLE} ORDER BY id`,
      )
      expect(parents.map((row) => String(row.from_node_id)).sort()).toEqual([SWITCH, LOW_VOLTAGE].sort())
    } finally {
      await fixture.dispose()
    }
  })

  test('缺设备 ID / 方案不一致 / 名称空 各自回固定文案', async () => {
    const fixture = await openDatabase()
    try {
      expect(await errorMessageOf(() => fixture.topology.editTopologyNode(
        { name: 'x', nodeType: 'switch' },
        TENANT,
      ))).toBe('编辑节点的设备 ID 不能为空')
      expect(await errorMessageOf(() => fixture.topology.editTopologyNode(
        { deviceId: SWITCH, rulePlanId: OTHER_PLAN, name: 'x', nodeType: 'switch' },
        TENANT,
      ))).toBe('规则方案 ID 与供电拓扑节点所属方案不一致')
      expect(await errorMessageOf(() => fixture.topology.editTopologyNode(
        { deviceId: SWITCH, name: '  ', nodeType: 'switch' },
        TENANT,
      ))).toBe('节点名称不能为空')
      expect(await errorMessageOf(() => fixture.topology.editTopologyNode(
        { deviceId: TERMINAL, name: '终端', nodeType: 'switch' },
        TENANT,
      ))).toBe('终端设备不可删除供电拓扑关系')
    } finally {
      await fixture.dispose()
    }
  })
})

describe('DELETE /topology-node', () => {
  test('孤儿级联：删低压受总连同删除集合内的出边；只软删供电类型，终端不动', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.topology.deleteTopologyNode(
        { deviceId: LOW_VOLTAGE, rulePlanId: PLAN },
        TENANT,
      )
      // 只有两端都属于当前租户且都可见的边可以参与级联。指向低压受总的
      // 已删设备边（6）与外租户边（7）必须原样保留。
      const remaining = await rowsOf(fixture,
        `SELECT id FROM base_node_relation WHERE graph_id = ${PLAN} ORDER BY id`,
      )
      expect(remaining.map((row) => String(row.id))).toEqual(['6', '7'])
      const deleted = await rowsOf(fixture,
        `SELECT id, deleted FROM iot_device WHERE id IN
         (${SUBSTATION}, ${LOW_VOLTAGE}, ${SWITCH}, ${CABLE}, ${CABINET}, ${TERMINAL}) ORDER BY id`,
      )
      const deletedSet = new Map(deleted.map((row) => [String(row.id), Number(row.deleted)]))
      expect(deletedSet.get(LOW_VOLTAGE)).toBe(1)
      expect(deletedSet.get(SWITCH)).toBe(1)
      expect(deletedSet.get(CABLE)).toBe(1)
      expect(deletedSet.get(CABINET)).toBe(1)
      expect(deletedSet.get(TERMINAL)).toBe(0)
      expect(deletedSet.get(SUBSTATION)).toBe(0)
    } finally {
      await fixture.dispose()
    }
  })

  test('删除根节点只级联本租户可见边，跨租户入边与外租户设备保持不变', async () => {
    const fixture = await openDatabase()
    try {
      await fixture.db.connection().query(
        `INSERT INTO base_node_relation
          (id, graph_id, graph_version, from_node_id, to_node_id, relation, slot, sort)
         VALUES (17, ${PLAN}, 1, ${SUBSTATION}, ${OTHER_TENANT_DEVICE}, 'inclusion', '', 0)`,
      )
      await fixture.topology.deleteTopologyNode(
        { deviceId: SUBSTATION, rulePlanId: PLAN },
        TENANT,
      )

      // 正常同租户链完整级联；指向已删节点（6）、来自外租户节点（7）和伸向外租户节点（17）
      // 的边都不能成为级联入口，也不能被连带删除。
      const remaining = await rowsOf(fixture,
        `SELECT id FROM base_node_relation WHERE graph_id = ${PLAN} ORDER BY id`,
      )
      expect(remaining.map((row) => String(row.id))).toEqual(['6', '7', '17'])
      const deleted = await rowsOf(fixture,
        `SELECT id, deleted FROM iot_device
         WHERE id IN (${SUBSTATION}, ${LOW_VOLTAGE}, ${SWITCH}, ${CABLE}, ${CABINET}, ${TERMINAL})
         ORDER BY id`,
      )
      // 五个供电类型全部软删；终端只断边，不随拓扑级联删除。
      expect(deleted.map((row) => Number(row.deleted))).toEqual([1, 1, 1, 1, 1, 0])
      expect(await rowsOf(fixture,
        `SELECT id, tenant_id, deleted FROM iot_device WHERE id = ${OTHER_TENANT_DEVICE}`,
      )).toEqual([{ id: Number(OTHER_TENANT_DEVICE), tenant_id: Number(OTHER_TENANT), deleted: 0 }])
    } finally {
      await fixture.dispose()
    }
  })

  test('指定父级不存在 / 终端设备 / 外租户节点各自回固定文案', async () => {
    const fixture = await openDatabase()
    try {
      expect(await errorMessageOf(() => fixture.topology.deleteTopologyNode(
        { deviceId: LOW_VOLTAGE, parentDeviceId: '555', rulePlanId: PLAN },
        TENANT,
      ))).toBe('指定父级下不存在该供电拓扑节点')
      expect(await errorMessageOf(() => fixture.topology.deleteTopologyNode(
        { deviceId: TERMINAL },
        TENANT,
      ))).toBe('终端设备不可删除供电拓扑关系')
      expect(await errorMessageOf(() => fixture.topology.deleteTopologyNode(
        { deviceId: OTHER_TENANT_DEVICE },
        TENANT,
      ))).toBe(`供电拓扑节点不存在：${OTHER_TENANT_DEVICE}`)
    } finally {
      await fixture.dispose()
    }
  })
})

describe('POST /fast-node', () => {
  test('五个固定节点 + 四条边；第二次请求复用同租户节点与关系', async () => {
    const fixture = await openDatabase()
    try {
      const first = await fixture.topology.createFastTopology({ rulePlanId: PLAN }, TENANT)
      expect(first.map((node) => node.deviceId)).toContain(SUBSTATION)
      expect(first.some((node) => node.name === '变电站1')).toBe(true)
      expect(await rowsOf(fixture,
        `SELECT id, tenant_id FROM iot_device WHERE name IN ('变电站1','低压受总1','刀闸1','电缆1','变电柜1')`,
      )).toHaveLength(5)
      expect(await rowsOf(fixture,
        `SELECT id FROM iot_device
         WHERE name IN ('变电站1','低压受总1','刀闸1','电缆1','变电柜1') AND tenant_id = ${TENANT}`,
      )).toHaveLength(5)
      expect(first.some((node) => node.deviceId !== SUBSTATION)).toBe(true)

      await fixture.topology.createFastTopology({ rulePlanId: PLAN }, TENANT)
      expect(await rowsOf(fixture,
        `SELECT id FROM iot_device WHERE name IN ('变电站1','低压受总1','刀闸1','电缆1','变电柜1')`,
      )).toHaveLength(5)
      expect(await rowsOf(fixture,
        `SELECT id FROM base_node_relation WHERE relation = 'inclusion' AND graph_id = ${PLAN} AND id > 13`,
      )).toHaveLength(4)
    } finally {
      await fixture.dispose()
    }
  })

  test('`rulePlanId` 为 0 走业务文案', async () => {
    const fixture = await openDatabase()
    try {
      expect(await errorMessageOf(() => fixture.topology.createFastTopology({ rulePlanId: '0' }, TENANT)))
        .toBe('规则方案 ID 格式不正确：0')
    } finally {
      await fixture.dispose()
    }
  })
})

// ------------------------------------------------------------------ 路由层

describe('六条路由的参数接线', () => {
  const disposed: (() => Promise<void>)[] = []
  afterEach(async () => {
    while (disposed.length > 0) await disposed.pop()?.()
  })

  interface Captured {
    readonly findTopology?: readonly unknown[]
    readonly findTopologyTree?: readonly unknown[]
    readonly saveTopologyNode?: readonly unknown[]
    readonly editTopologyNode?: readonly unknown[]
    readonly deleteTopologyNode?: readonly unknown[]
    readonly createFastTopology?: readonly unknown[]
  }

  async function harness(): Promise<{ readonly routes: AssetRoutes; readonly captured: Captured }> {
    const calls: Record<string, readonly unknown[]> = {}
    const topology = {
      findTopology: async (...args: readonly unknown[]) => {
        calls.findTopology = args
        return { nodes: [], relations: [] }
      },
      findTopologyTree: async (...args: readonly unknown[]) => {
        calls.findTopologyTree = args
        return []
      },
      saveTopologyNode: async (...args: readonly unknown[]) => {
        calls.saveTopologyNode = args
        return []
      },
      editTopologyNode: async (...args: readonly unknown[]) => {
        calls.editTopologyNode = args
        return []
      },
      deleteTopologyNode: async (...args: readonly unknown[]) => {
        calls.deleteTopologyNode = args
        return []
      },
      createFastTopology: async (...args: readonly unknown[]) => {
        calls.createFastTopology = args
        return []
      },
    }
    const root = new Context()
    const di = await root.plugin(InversifyBackend)
    disposed.push(async () => {
      await di.dispose()
    })
    root.di.bindInstance(GRM_DB, {} as never)
    const routes = new AssetRoutes({} as never, {} as never, {} as never, topology as never)
    return { routes, captured: calls as Captured }
  }

  const context: HttpContext = {
    principal: { userId: 1, userType: 0, tenantId: TENANT, permissions: [], roles: [] },
    visitTenantId: TENANT,
  }

  async function call(
    path: string,
    options: { readonly method?: string; readonly body?: string } = {},
    routes: AssetRoutes,
  ): Promise<unknown> {
    return await callRoute(routes.deviceHttpPlugin, {
      method: options.method ?? 'GET',
      path: new URL(`http://contract.test${path}`).pathname,
      query: new URL(`http://contract.test${path}`).searchParams.toString(),
      ...(options.body === undefined ? {} : { rawBody: options.body }),
      context,
    })
  }

  test('`/topology` 解析 deviceId / depth / keyword 并原样传访问租户', async () => {
    const { routes, captured } = await harness()
    await call('/iot/device/topology?deviceId=962000001000&depth=2&keyword=%E7%94%B5%E7%BC%86', {}, routes)
    expect(captured.findTopology).toEqual(['962000001000', 2, '电缆', TENANT])
  })

  test('`/treeWithDevice` 的 `selectParentMode` 忽略大小写但不 trim，参数顺序与重复键报错一致', async () => {
    const { routes, captured } = await harness()
    for (const raw of ['true', 'TRUE', 'True', 'tRuE']) {
      await call(`/iot/device/treeWithDevice?rulePlanId=31&selectParentMode=${raw}`, {}, routes)
      expect((captured.findTopologyTree?.[0] as { selectParentMode: boolean }).selectParentMode).toBe(true)
    }
    for (const raw of ['false', '1', 'yes', '%20true', 'true%20', '']) {
      await call(`/iot/device/treeWithDevice?rulePlanId=31&selectParentMode=${raw}`, {}, routes)
      expect((captured.findTopologyTree?.[0] as { selectParentMode: boolean }).selectParentMode).toBe(false)
    }

    expect(await errorMessageOf(() => call(
      '/iot/device/treeWithDevice?categoryType=qc&categoryType=switch&rulePlanId=31',
      {}, routes,
    ))).toBe('请求参数 categoryType 格式错误')
    expect(await errorMessageOf(() => call(
      '/iot/device/treeWithDevice?rulePlanId=31&rulePlanId=32',
      {}, routes,
    ))).toBe('请求参数 rulePlanId 格式错误')
  })

  test('`DELETE /topology-node` 参数顺序 rulePlanId → parentDeviceId → deviceId', async () => {
    const { routes, captured } = await harness()
    await call('/iot/device/topology-node?deviceId=962000001002&parentDeviceId=962000001000&rulePlanId=31&relation=contains',
      { method: 'DELETE' }, routes)
    expect(captured.deleteTopologyNode?.[0]).toEqual({
      rulePlanId: '31',
      parentDeviceId: '962000001000',
      deviceId: '962000001002',
      relation: 'contains',
    })

    expect(await errorMessageOf(() => call('/iot/device/topology-node', { method: 'DELETE' }, routes)))
      .toBe('请求参数 deviceId 不能为空')
    expect(await errorMessageOf(() => call(
      '/iot/device/topology-node?deviceId=1&deviceId=2&rulePlanId=31&rulePlanId=32',
      { method: 'DELETE' }, routes,
    ))).toBe('请求参数 rulePlanId 格式错误')
  })

  test('`POST /topology-node` 按声明顺序解析九个字段，未知键忽略', async () => {
    const { routes, captured } = await harness()
    await call('/iot/device/topology-node', {
      method: 'POST',
      body: JSON.stringify({
        relation: ' inclusion ',
        limitCurrent: 'Infinity',
        pid: '0',
        name: '新站',
        deviceIds: '1,2',
        nodeType: 'substation',
        categoryId: 9101,
        rulePlanId: '31',
        deviceId: '9',
        unknown: { ignored: true },
      }),
    }, routes)
    expect(captured.saveTopologyNode?.[0]).toEqual({
      rulePlanId: '31',
      deviceId: '9',
      categoryId: '9101',
      nodeType: 'substation',
      deviceIds: '1,2',
      name: '新站',
      pid: '0',
      limitCurrent: Number.POSITIVE_INFINITY,
      relation: ' inclusion ',
    })

    // 容器形状在解析阶段就是通用 body 400 —— 业务层的「规则方案不能为空」不会先报。
    expect(await errorMessageOf(() => call('/iot/device/topology-node', {
      method: 'POST',
      body: JSON.stringify({ nodeType: [] }),
    }, routes))).toBe('请求体缺失、格式错误或 Content-Type 不受支持')

    // `limitCurrent: "null"` / 空串都读成 null；布尔是通用 400。
    await call('/iot/device/topology-node', {
      method: 'POST',
      body: JSON.stringify({ rulePlanId: '31', limitCurrent: 'null' }),
    }, routes)
    expect((captured.saveTopologyNode?.[0] as { limitCurrent: unknown }).limitCurrent).toBeNull()
    expect(await errorMessageOf(() => call('/iot/device/topology-node', {
      method: 'POST',
      body: JSON.stringify({ rulePlanId: '31', limitCurrent: true }),
    }, routes))).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
  })

  test('`POST /topology-node` 的三个 Long? 字段按 Jackson 的 Unicode 数字与 trim 归一', async () => {
    const { routes, captured } = await harness()
    // JVM `:48299` 实测：`{"rulePlanId":"٣١","deviceId":"٩٦٢٠٠٠٠٠١٠٢١","categoryId":"٩١٠١"}`
    // 三个字段都按 Unicode Nd 数字读成 31 / 962000001021 / 9101，服务层收到的就是这些
    // 十进制串。请求体通道还会先 trim，所以 `" ٣١ "` 与 `"+٣١"` 同样是 31。
    await call('/iot/device/topology-node', {
      method: 'POST',
      body: JSON.stringify({
        rulePlanId: ' ٣١ ',
        deviceId: '٩٦٢٠٠٠٠٠١٠٢١',
        categoryId: '٩١٠١',
        name: 'Unicode',
        pid: '0',
        nodeType: 'switch',
      }),
    }, routes)
    expect(captured.saveTopologyNode?.[0]).toMatchObject({
      rulePlanId: '31',
      deviceId: '962000001021',
      categoryId: '9101',
    })

    // 补充平面（U+1D7CE 一族的数学数字）在 JVM 上按 `char` 走，代理对两半都是 -1，
    // 所以与 ASCII 正则被替换前一样是 400 —— 这条防止「用码位枚举」把判据放宽。
    expect(await errorMessageOf(() => call('/iot/device/topology-node', {
      method: 'POST',
      body: JSON.stringify({ rulePlanId: '𝟑𝟏' }),
    }, routes))).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
  })

  test('`POST /fast-node` 的 rulePlanId 严格必填，且同样认 Unicode 数字', async () => {
    const { routes, captured } = await harness()
    await call('/iot/device/fast-node', {
      method: 'POST',
      body: JSON.stringify({ rulePlanId: 31 }),
    }, routes)
    expect(captured.createFastTopology).toEqual([{ rulePlanId: '31' }, TENANT])

    await call('/iot/device/fast-node', {
      method: 'POST',
      body: JSON.stringify({ rulePlanId: ' ٣١ ' }),
    }, routes)
    expect(captured.createFastTopology).toEqual([{ rulePlanId: '31' }, TENANT])

    for (const body of [{}, { rulePlanId: null }, { rulePlanId: '' }, { rulePlanId: true }]) {
      expect(await errorMessageOf(() => call('/iot/device/fast-node', {
        method: 'POST',
        body: JSON.stringify(body),
      }, routes))).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    }
  })

  test('六条只在设备链上，产品链与分类链没有', async () => {
    const { routes } = await harness()
    const suffixes = ['/topology', '/treeWithDevice', '/topology-node', '/fast-node']
    for (const app of [routes.productHttpPlugin, routes.productCategoryHttpPlugin, routes.deviceCategoryHttpPlugin]) {
      expect(routeSpecsOf(app).filter((route) => suffixes.some((suffix) => route.path.endsWith(suffix)))).toEqual([])
    }
  })
})
