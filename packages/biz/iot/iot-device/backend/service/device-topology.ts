/**
 * 「供电拓扑」六条端点的服务层。
 *
 * ## 形状从哪来
 *
 * 冻结基线是 Kotlin 的 `IotDeviceTopologyServiceImpl` + `IotDeviceTopologyTree.kt` +
 * `IotDeviceTopologyMutation.kt`。这里逐条照抄判定**顺序**与文案，因为顺序本身
 * 是契约的一部分：同一次坏请求在两处报不同的错，前端按文案分支就会错位。
 *
 * ## 四条最容易写错、且都实测过的反直觉点
 *
 * 1. **新建节点写访问租户**。Kotlin 基线把这一列落成 `NULL`，结果同一请求的返回树
 *    看不见刚建的节点，同名节点也能重复创建。TS 写侧按访问租户归属，既让写后读
 *    一致，也避免新节点成为后续无法编辑的孤儿。
 * 2. **新建节点→父级不校验层级**，只有 `deviceIds` 里列的 child 才逐个过
 *    `validateTopologyParent`。所以「把新 substation 挂到 switch 下」是 200。
 * 3. **同名检查受租户过滤**：同一租户、同一规则方案下不允许重复节点。
 * 4. **`pid=0` 删该节点在该 `(rulePlanId, relation)` 下、两端均属于当前租户且
 *    可见的全部入边**；`pid!=0` 只 upsert 新边、保留旧父边（网状拓扑，允许多父）。
 *
 * ## bigint 的口径
 *
 * 全程十进制字符串。任何排序比较走 `compareDecimal`（纯树模块里），不经过
 * `Number()` —— 19 位编号折成 double 之后顺序会**静默**出错。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { bindId } from '@zjarlin/entity-model/backend'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type OrmSession,
  type QueryOrder,
} from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import {
  currentTimestamp,
  dateTimeText,
  legacyIdGenerator,
  optionalInt,
  optionalText,
} from '@zjarlin/system-api/backend'
import { jsonTokenText } from '@zjarlin/platform-wire/backend'
import type {
  AssetFiniteNumber,
  CategoryView,
  DeviceTopologyDeleteQuery,
  DeviceTopologyDeviceView,
  DeviceTopologyGraphView,
  DeviceTopologyNodeInput,
  DeviceTopologyRelationView,
  DeviceTreeQuery,
  DeviceTreeNodeView,
  FastTopologyInput,
} from '../model/asset-model.ts'
import { normalizeDeviceConfig, normalizeDisplayConfig } from './grm-asset-read.ts'
import {
  allowsParent,
  POWER_TOPOLOGY_CODES,
  powerTopologyTypeOf,
  toFilteredDeviceTreeNodes,
  toSelectableParentTreeNodes,
  type PowerTopologyCode,
  type PowerTopologyType,
  type TopologyTreeDevice,
  type TopologyTreeGraph,
  type TopologyTreeRelation,
} from './device-topology-tree.ts'
import '../model/asset-relations.ts'

const DEVICE = 'IotDevice'
const DEVICE_CATEGORY = 'IotDeviceCategory'
const MAPPING = 'DeviceCategoryMapping'
const RELATION = 'BaseNodeRelation'

/** Kotlin `DEFAULT_TOPOLOGY_DEPTH`。 */
const DEFAULT_TOPOLOGY_DEPTH = 4
/** Kotlin `DEFAULT_TOPOLOGY_ROOT_LIMIT`：根设备最多 50 条。 */
const DEFAULT_TOPOLOGY_ROOT_LIMIT = 50
/** Kotlin `DEFAULT_TOPOLOGY_RELATION_LIMIT`：默认图与树的关系查询都截 500 条。 */
const DEFAULT_TOPOLOGY_RELATION_LIMIT = 500
/** Kotlin `DEFAULT_TOPOLOGY_RELATION`。 */
const DEFAULT_TOPOLOGY_RELATION = 'inclusion'
/** Kotlin `ROOT_PARENT_DEVICE_ID`。 */
const ROOT_PARENT_DEVICE_ID = '0'

/** 快速建图的固定节点（Kotlin `FAST_TOPOLOGY_*`）。 */
const FAST_ROOT_NAME = '变电站1'
const FAST_BRANCH_NAME = '低压受总1'
const FAST_LEAVES: readonly { readonly code: PowerTopologyCode; readonly name: string }[] = [
  { code: 'switch', name: '刀闸1' },
  { code: 'cable', name: '电缆1' },
  { code: 'cabinet', name: '变电柜1' },
]

/** 设备表的投影列序（与 `deviceBriefViewOf` 的 27 键一一对应）。 */
const DEVICE_PROPERTIES = [
  'id', 'name', 'namespace', 'nodeType', 'createTime', 'updateTime', 'status', 'tenantId',
  'activeTime', 'address', 'deviceKey', 'deviceStatus', 'image', 'industryType',
  'installDate', 'keepaliveTime', 'latitude', 'longitude', 'offlineTime', 'onlineTime',
  'ratedCurrent', 'rulePlanId', 'serialNumber', 'topologyLimitCurrent', 'videoUrl',
  'config', 'displayConfig',
] as const

/**
 * 关系行的投影列序：`graphId` 排在 `graphVersion` **之前**。
 *
 * 响应键序照实测（7 键），而键序由这里的投影顺序决定 —— 调换两列的位置会让
 * JSON 的键序与 JVM 不同，`expect` 的深比较虽然不受影响，但前端如果按 `Object.keys`
 * 渲染表格列，列序就变了。
 */
const RELATION_PROPERTIES = [
  'id', 'createTime', 'updateTime', 'graphId', 'graphVersion', 'fromNodeId', 'toNodeId', 'relation',
] as const

const DEVICE_CATEGORY_PROPERTIES = ['id', 'name', 'namespace', 'nodeType'] as const

const NOT_DELETED: FieldFilter = { kind: 'notEquals', property: 'deleted', value: 1 }
const ID_ASC: readonly QueryOrder[] = [{ property: 'id', direction: 'asc' }]

/** 一条关系行（`base_node_relation` 的子集）。 */
interface RelationRow {
  readonly id: unknown
  readonly createTime?: unknown
  readonly updateTime?: unknown
  readonly graphId?: unknown
  readonly graphVersion?: unknown
  readonly fromNodeId: unknown
  readonly toNodeId: unknown
  readonly relation?: unknown
}

/** 设备行（只声明本服务会读的列）。 */
interface DeviceRow {
  readonly id: unknown
  readonly name?: unknown
  readonly namespace?: unknown
  readonly nodeType?: unknown
  readonly createTime?: unknown
  readonly updateTime?: unknown
  readonly status?: unknown
  readonly tenantId?: unknown
  readonly activeTime?: unknown
  readonly address?: unknown
  readonly deviceKey?: unknown
  readonly deviceStatus?: unknown
  readonly image?: unknown
  readonly industryType?: unknown
  readonly installDate?: unknown
  readonly keepaliveTime?: unknown
  readonly latitude?: unknown
  readonly longitude?: unknown
  readonly offlineTime?: unknown
  readonly onlineTime?: unknown
  readonly ratedCurrent?: unknown
  readonly rulePlanId?: unknown
  readonly serialNumber?: unknown
  readonly topologyLimitCurrent?: unknown
  readonly videoUrl?: unknown
  readonly config?: unknown
  readonly displayConfig?: unknown
}

interface CategoryRow {
  readonly id: unknown
  readonly name?: unknown
  readonly namespace?: unknown
  readonly nodeType?: unknown
}

@Single()
export class DeviceTopologyService {
  constructor(@inject(GRM_DB) private readonly db: Db) {}

  // ------------------------------------------------------------------ 读：/topology

  /**
   * `GET /iot/device/topology`。
   *
   * 两个分支的方向不同，这是基线里最容易被「顺手统一」的地方：
   *
   * - **无 `deviceId` 且 `keyword` 去空白后为空**：从 `base_node_relation` 的
   *   **默认图**（`graph_id IS NULL`）出发，取两端设备都可见的边；
   * - **否则**：从设备表找根（最多 50 条），沿出边**向下** BFS，深度缺省 4。
   *   这个分支**不看 `graph_id`**，也不补祖先 —— 所以 `?keyword=柜` 会跨规则方案。
   */
  async findTopology(
    deviceId: string | null,
    depth: number | null,
    keyword: string | null,
    tenantId: string | null,
  ): Promise<DeviceTopologyGraphView> {
    const normalizedKeyword = normalizedTextOf(keyword)
    if (deviceId === null && normalizedKeyword === null) {
      const relations = await this.queryDefaultTopology()
      const nodeIds = distinctStrings(relations.flatMap((relation) => [relation.fromNodeId, relation.toNodeId]))
      const devices = await this.queryDevicesByIds(nodeIds, tenantId)
      return this.toTopologyResponse(devices, relations)
    }
    const roots = await this.queryRootDevices(deviceId, normalizedKeyword, tenantId)
    const effectiveDepth = depth === null ? DEFAULT_TOPOLOGY_DEPTH : Math.max(depth, 0)
    return this.queryDescendantTopology(roots, effectiveDepth, tenantId)
  }

  /** 默认图：`graph_id IS NULL` 的边，`id asc`，截 500 条。 */
  private queryDefaultTopology(): Promise<readonly RelationRow[]> {
    return this.db.queries<RelationRow>(RELATION, RELATION_PROPERTIES).range({
      filters: [{ kind: 'isNull', property: 'graphId' }],
      orders: ID_ASC,
      limit: DEFAULT_TOPOLOGY_RELATION_LIMIT,
    })
  }

  /** 根设备：可选 `id`/关键词，租户 + `deleted <> 1`，`id asc`，截 50 条。 */
  private queryRootDevices(
    deviceId: string | null,
    keyword: string | null,
    tenantId: string | null,
  ): Promise<readonly DeviceRow[]> {
    const filters: FieldFilter[] = []
    if (deviceId !== null) filters.push({ kind: 'equals', property: 'id', value: deviceId })
    if (keyword !== null) {
      // 基线的 `or(name ilike, deviceKey ilike, serialNumber ilike)`：三列同一关键词。
      filters.push({ kind: 'anyContains', properties: ['name', 'deviceKey', 'serialNumber'], value: keyword })
    }
    filters.push(...deviceFilters(tenantId))
    return this.db.queries<DeviceRow>(DEVICE, DEVICE_PROPERTIES).range({
      filters,
      orders: ID_ASC,
      limit: DEFAULT_TOPOLOGY_ROOT_LIMIT,
    })
  }

  /**
   * 沿出边向下 BFS。**边查询不带 `graphId` / 租户 / `deleted`**（基线如此）。
   *
   * `nodes` 顺序 = 根（`id asc`）→ 每层新设备（`id asc`）；`parentDevices` /
   * `childrenDevices` 顺序 = 边的输入顺序（`id asc`）。
   */
  private async queryDescendantTopology(
    roots: readonly DeviceRow[],
    depth: number,
    tenantId: string | null,
  ): Promise<DeviceTopologyGraphView> {
    const devices = new Map<string, DeviceRow>(roots.map((device) => [String(device.id), device]))
    const relations = new Map<string, RelationRow>()
    const visited = new Set<string>(roots.map((device) => String(device.id)))
    let frontier: readonly string[] = [...visited]
    let remainingDepth = depth
    while (frontier.length > 0 && remainingDepth > 0) {
      const outgoing = await this.queryOutgoingRelations(frontier)
      const targets = await this.queryDevicesByIds(outgoing.map((relation) => String(relation.toNodeId)), tenantId)
      for (const relation of outgoing) relations.set(String(relation.id), relation)
      for (const device of targets) devices.set(String(device.id), device)
      const nextFrontier: string[] = []
      for (const device of targets) {
        const id = String(device.id)
        if (!visited.has(id)) {
          visited.add(id)
          nextFrontier.push(id)
        }
      }
      frontier = nextFrontier
      remainingDepth -= 1
    }
    return this.toTopologyResponse([...devices.values()], [...relations.values()])
  }

  private queryOutgoingRelations(fromIds: readonly string[]): Promise<readonly RelationRow[]> {
    if (fromIds.length === 0) return Promise.resolve([])
    return this.db.queries<RelationRow>(RELATION, RELATION_PROPERTIES).list({
      filters: [{ kind: 'oneOf', property: 'fromNodeId', value: distinctStrings(fromIds) }],
      orders: ID_ASC,
    })
  }

  private queryDevicesByIds(ids: readonly string[], tenantId: string | null): Promise<readonly DeviceRow[]> {
    if (ids.length === 0) return Promise.resolve([])
    return this.db.queries<DeviceRow>(DEVICE, DEVICE_PROPERTIES).list({
      filters: [{ kind: 'oneOf', property: 'id', value: distinctStrings(ids) }, ...deviceFilters(tenantId)],
      orders: ID_ASC,
    })
  }

  /**
   * 行 → `{ nodes, relations }`。
   *
   * 只保留**两端设备都在集合里**的边 —— 这就是「跨租户 / 已删设备不出边」的全部
   * 机制（`base_node_relation` 本身没有租户列）。`relations` 元素顺序沿用输入顺序。
   */
  private async toTopologyResponse(
    devices: readonly DeviceRow[],
    relations: readonly RelationRow[],
  ): Promise<DeviceTopologyGraphView> {
    const deviceById = new Map(devices.map((row) => [String(row.id), row]))
    const categories = await this.loadDeviceCategories(this.db, devices.map((row) => String(row.id)))
    const parentById = new Map<string, DeviceTopologyDeviceView[]>()
    const childById = new Map<string, DeviceTopologyDeviceView[]>()
    const validRelations = relations.filter((relation) => {
      const from = deviceById.get(String(relation.fromNodeId))
      const to = deviceById.get(String(relation.toNodeId))
      if (from === undefined || to === undefined) return false
      appendTo(parentById, String(to.id), topologyDeviceViewOf(from, categories.get(String(from.id)) ?? []))
      appendTo(childById, String(from.id), topologyDeviceViewOf(to, categories.get(String(to.id)) ?? []))
      return true
    })
    return {
      nodes: devices.map((device) => {
        const id = String(device.id)
        return {
          device: topologyDeviceViewOf(device, categories.get(id) ?? []),
          parentDevices: parentById.get(id) ?? [],
          childrenDevices: childById.get(id) ?? [],
        }
      }),
      relations: validRelations.map(relationViewOf),
    }
  }

  // --------------------------------------------------------------- 读：/treeWithDevice

  /**
   * `GET /iot/device/treeWithDevice`。
   *
   * `rulePlanId` 必填（缺省时固定回「且未配置启用的规则方案」那一句：本仓没有
   * `DeviceTopologyRulePlanResolver` 的实现）；`categoryType` / `relation` /
   * `keyword` 去空白后空串等于「没给」。
   */
  async findTopologyTree(query: DeviceTreeQuery, tenantId: string | null): Promise<readonly DeviceTreeNodeView[]> {
    const rulePlanId = resolveRulePlanId(query.rulePlanId ?? null)
    const categoryType = requireTopologyCategoryType(query.categoryType ?? null)
    const keyword = normalizedTextOf(query.keyword ?? null)
    const relation = normalizedTextOf(query.relation ?? null)
    const graph = await this.queryTopologyTreeGraph(rulePlanId, relation, tenantId)
    return query.selectParentMode
      ? toSelectableParentTreeNodes(graph, categoryType, keyword)
      : toFilteredDeviceTreeNodes(graph, categoryType, keyword)
  }

  /** 树的两条查询：边（`graph_id = ?`，截 500）与设备（`rule_plan_id = ?`，不截）。 */
  private async queryTopologyTreeGraph(
    rulePlanId: string,
    relation: string | null,
    tenantId: string | null,
  ): Promise<TopologyTreeGraph> {
    const relationFilters: FieldFilter[] = [{ kind: 'equals', property: 'graphId', value: rulePlanId }]
    if (relation !== null) relationFilters.push({ kind: 'equals', property: 'relation', value: relation })
    const relations = await this.db.queries<RelationRow>(RELATION, RELATION_PROPERTIES).range({
      filters: relationFilters,
      orders: ID_ASC,
      limit: DEFAULT_TOPOLOGY_RELATION_LIMIT,
    })
    const devices = await this.db.queries<DeviceRow>(DEVICE, DEVICE_PROPERTIES).list({
      filters: [{ kind: 'equals', property: 'rulePlanId', value: rulePlanId }, ...deviceFilters(tenantId)],
      orders: ID_ASC,
    })
    return treeGraphOf(devices, relations, await this.loadDeviceCategories(this.db, devices.map((row) => String(row.id))))
  }

  // ------------------------------------------------------------------ 写：节点

  /**
   * `POST /iot/device/topology-node`。
   *
   * 判定顺序逐条照抄（顺序就是契约）：规则方案 → relation → name → pid →
   * deviceIds → 设备存在性/自引用 → （name 为空则只建边）→ 同名 → 节点类型 →
   * 分类存在性 → 建节点 → 建边 → 返回树。
   */
  async saveTopologyNode(
    input: DeviceTopologyNodeInput,
    tenantId: string | null,
  ): Promise<readonly DeviceTreeNodeView[]> {
    return this.db.transaction(async (session) => {
      const rulePlanId = resolveRulePlanId(input.rulePlanId ?? null)
      const relation = normalizeRelation(input.relation ?? null)
      const name = normalizedTextOf(input.name ?? null)
      const parentDeviceId = requiredParentDeviceId(input.pid ?? null)
      const realParentId = parentDeviceId === ROOT_PARENT_DEVICE_ID ? null : parentDeviceId
      const childIds = parseDeviceIds(input.deviceIds ?? null)
      await this.validateTopologyDevices(session, childIds, realParentId, tenantId)

      if (name === null) {
        if (realParentId !== null) {
          for (const childId of childIds) {
            await this.validateTopologyParent(session, childId, realParentId, tenantId)
            await this.upsertTopologyRelation(session, rulePlanId, realParentId, childId, relation, tenantId)
          }
        }
        return this.buildTopologyTree(session, rulePlanId, relation, tenantId)
      }

      await this.validateTopologyNodeNameUnique(session, rulePlanId, name, null, tenantId)
      const nodeType = requirePowerTopologyNodeType(input.nodeType ?? null)
      const category = await this.findOptionalDeviceCategory(session, input.categoryId ?? null)
      const newDeviceId = await this.createTopologyDevice(
        session, rulePlanId, nodeType, category, name, input.limitCurrent ?? null, tenantId,
      )
      if (realParentId !== null) {
        await this.upsertTopologyRelation(session, rulePlanId, realParentId, newDeviceId, relation, tenantId)
      }
      for (const childId of childIds) {
        await this.validateTopologyParent(session, childId, newDeviceId, tenantId)
        await this.upsertTopologyRelation(session, rulePlanId, newDeviceId, childId, relation, tenantId)
      }
      return this.buildTopologyTree(session, rulePlanId, relation, tenantId)
    })
  }

  /**
   * `PUT /iot/device/topology-node`。
   *
   * `categoryId` 为 null 时**不动**分类映射（Kotlin 的
   * `if (category != null) setAssociatedModeAll(REPLACE)`）；非 null 时整体替换。
   * `limitCurrent` 缺省即 `null`，于是**任何 PUT 都会把限流值写成 NULL** ——
   * 与 `UPDATE_ONLY` 的「提交值优先、未提交的列按实体缺省」同一条语义，实测如此。
   */
  async editTopologyNode(
    input: DeviceTopologyNodeInput,
    tenantId: string | null,
  ): Promise<readonly DeviceTreeNodeView[]> {
    return this.db.transaction(async (session) => {
      const deviceId = input.deviceId ?? null
      if (deviceId === null) throw platformError('validation', '编辑节点的设备 ID 不能为空')
      const topologyDevice = await this.requireSupplyTopologyDevice(session, deviceId, tenantId)
      const rulePlanId = resolveTopologyNodeRulePlanId(input.rulePlanId ?? null, rowRulePlanIdOf(topologyDevice))
      const relation = normalizeRelation(input.relation ?? null)
      const name = normalizedTextOf(input.name ?? null)
      if (name === null) throw platformError('validation', '节点名称不能为空')
      const parentDeviceId = requiredParentDeviceId(input.pid ?? null)
      const realParentId = parentDeviceId === ROOT_PARENT_DEVICE_ID ? null : parentDeviceId
      await this.validateTopologyDevices(session, [], realParentId, tenantId)
      await this.validateTopologyParent(session, deviceId, realParentId, tenantId)
      await this.validateTopologyNodeNameUnique(session, rulePlanId, name, deviceId, tenantId)
      const nodeType = requirePowerTopologyNodeType(input.nodeType ?? null)
      const category = await this.findOptionalDeviceCategory(session, input.categoryId ?? null)

      await this.updateTopologyDevice(session, deviceId, nodeType, category, name, input.limitCurrent ?? null)
      if (realParentId === null) {
        await this.deleteIncomingTopologyRelation(session, rulePlanId, deviceId, relation, tenantId)
      } else {
        await this.upsertTopologyRelation(session, rulePlanId, realParentId, deviceId, relation, tenantId)
      }
      return this.buildTopologyTree(session, rulePlanId, relation, tenantId)
    })
  }

  /**
   * `DELETE /iot/device/topology-node`。
   *
   * 级联范围是「删除集合里可达、且在外面没有其它入边」的节点：删一个根会把整条
   * 供电链上 detached 的节点一起软删，而**终端设备不动**
   * （`deleteDetachedSupplyDevices` 只处理五个供电类型）。
   */
  async deleteTopologyNode(
    query: DeviceTopologyDeleteQuery,
    tenantId: string | null,
  ): Promise<readonly DeviceTreeNodeView[]> {
    return this.db.transaction(async (session) => {
      const relation = normalizeRelation(query.relation ?? null)
      const topologyDevice = await this.requireSupplyTopologyDevice(session, query.deviceId, tenantId)
      const rulePlanId = resolveTopologyNodeRulePlanId(query.rulePlanId ?? null, rowRulePlanIdOf(topologyDevice))
      const topologyRelations = await this.queryTopologyRelations(session, rulePlanId, relation, tenantId)
      const relationIdsToDelete = resolveTopologyRelationIdsToDelete(
        topologyRelations,
        query.deviceId,
        query.parentDeviceId ?? null,
      )
      const detachedIds = resolveDetachedTopologyDeviceIds(
        topologyRelations,
        query.deviceId,
        query.parentDeviceId ?? null,
        relationIdsToDelete,
      )
      await this.deleteTopologyRelations(session, relationIdsToDelete)
      await this.deleteDetachedSupplyDevices(session, detachedIds, tenantId)
      return this.buildTopologyTree(session, rulePlanId, relation, tenantId)
    })
  }

  /** `POST /iot/device/fast-node`：五个固定节点 + 四条边，全部 find-or-create。 */
  async createFastTopology(
    input: FastTopologyInput,
    tenantId: string | null,
  ): Promise<readonly DeviceTreeNodeView[]> {
    return this.db.transaction(async (session) => {
      const rulePlanId = requiredRulePlanId(input.rulePlanId)
      const rootId = await this.findOrCreateTopologyDevice(session, rulePlanId, 'substation', FAST_ROOT_NAME, tenantId)
      const branchId = await this.findOrCreateTopologyDevice(session, rulePlanId, 'low_voltage', FAST_BRANCH_NAME, tenantId)
      const leafIds: string[] = []
      for (const leaf of FAST_LEAVES) {
        leafIds.push(await this.findOrCreateTopologyDevice(session, rulePlanId, leaf.code, leaf.name, tenantId))
      }
      await this.upsertTopologyRelation(
        session, rulePlanId, rootId, branchId, DEFAULT_TOPOLOGY_RELATION, tenantId,
      )
      for (const leafId of leafIds) {
        await this.upsertTopologyRelation(
          session, rulePlanId, branchId, leafId, DEFAULT_TOPOLOGY_RELATION, tenantId,
        )
      }
      return this.buildTopologyTree(session, rulePlanId, DEFAULT_TOPOLOGY_RELATION, tenantId)
    })
  }

  // ------------------------------------------------------------------ 内部：写

  /**
   * 新建一个供电拓扑设备。
   *
   * 除拓扑字段与分类映射外，还显式写入请求的访问租户。`status` 是库上的
   * NOT NULL 列，写 1。这样同一请求返回的树能看到新节点，后续编辑和删除也能
   * 按租户命中。
   */
  private async createTopologyDevice(
    session: OrmSession,
    rulePlanId: string,
    nodeType: PowerTopologyCode,
    category: CategoryRow | null,
    name: string,
    limitCurrent: number | null,
    tenantId: string | null,
  ): Promise<string> {
    const id = legacyIdGenerator.next()
    const now = currentTimestamp()
    await this.db.insertsIn(session, DEVICE).values({
      id,
      createTime: now,
      updateTime: now,
      name,
      nodeType,
      rulePlanId,
      status: 1,
      deleted: 0,
      // 拓扑节点与普通设备共用同一张表，必须显式写入访问租户（无租户上下文时为空）。
      ...(tenantId === null ? {} : { tenantId }),
      ...(limitCurrent === null ? {} : { topologyLimitCurrent: limitCurrent }),
    })
    if (category !== null) {
      await this.db.insertsIn(session, MAPPING).values({ deviceId: id, categoryId: String(category.id) })
    }
    return id
  }

  /** 更新一条供电拓扑设备。`category` 非 null 时整体替换分类映射。 */
  private async updateTopologyDevice(
    session: OrmSession,
    deviceId: string,
    nodeType: PowerTopologyCode,
    category: CategoryRow | null,
    name: string,
    limitCurrent: number | null,
  ): Promise<void> {
    await this.db.updatesIn(session, DEVICE).where({ id: bindId(deviceId) ?? deviceId }).set({
      name,
      nodeType,
      topologyLimitCurrent: limitCurrent,
      updateTime: currentTimestamp(),
    })
    if (category !== null) {
      await this.db.deletesIn(session, MAPPING).where({ deviceId: bindId(deviceId) ?? deviceId })
      await this.db.insertsIn(session, MAPPING).values({ deviceId, categoryId: String(category.id) })
    }
  }

  /** find-or-create（`rulePlanId + name + nodeType`，租户过滤）。 */
  private async findOrCreateTopologyDevice(
    session: OrmSession,
    rulePlanId: string,
    nodeType: PowerTopologyCode,
    name: string,
    tenantId: string | null,
  ): Promise<string> {
    const existing = await this.db.queriesIn<DeviceRow>(session, DEVICE, ['id']).list({
      filters: [
        { kind: 'equals', property: 'rulePlanId', value: rulePlanId },
        { kind: 'equals', property: 'name', value: name },
        { kind: 'equals', property: 'nodeType', value: nodeType },
        ...deviceFilters(tenantId),
      ],
      orders: ID_ASC,
    })
    const first = existing[0]
    if (first !== undefined) return String(first.id)
    return this.createTopologyDevice(session, rulePlanId, nodeType, null, name, null, tenantId)
  }

  /**
   * 幂等建边：同 `(graphId, from, to, relation)` 已存在就不做任何事。
   *
   * 插入值逐列照写探针：`graphVersion = 1`、`slot = ''`、`sort = 0`（库侧默认值同值，
   * 显式给出来是为了「靠默认值还是靠显式值」这个差异不出现在两种部署的对拍里）。
   */
  private async upsertTopologyRelation(
    session: OrmSession,
    rulePlanId: string,
    parentDeviceId: string,
    deviceId: string,
    relation: string,
    tenantId: string | null,
  ): Promise<void> {
    // 建边原语自己再校验一次两端可见性，避免后续新增调用方绕过写路径的外层校验。
    await this.validateTopologyDevices(session, [deviceId], parentDeviceId, tenantId)
    const exists = await this.db.queriesIn<RelationRow>(session, RELATION, ['id']).list({
      filters: [
        { kind: 'equals', property: 'graphId', value: rulePlanId },
        { kind: 'equals', property: 'fromNodeId', value: parentDeviceId },
        { kind: 'equals', property: 'toNodeId', value: deviceId },
        { kind: 'equals', property: 'relation', value: relation },
      ],
    })
    if (exists.length > 0) return
    const now = currentTimestamp()
    await this.db.insertsIn(session, RELATION).values({
      id: legacyIdGenerator.next(),
      createTime: now,
      updateTime: now,
      graphId: rulePlanId,
      graphVersion: 1,
      fromNodeId: parentDeviceId,
      toNodeId: deviceId,
      relation,
      slot: '',
      sort: 0,
    })
  }

  /** `pid = 0` 时删该节点在该 `(rulePlanId, relation)` 下、两端均可见的全部入边。 */
  private async deleteIncomingTopologyRelation(
    session: OrmSession,
    rulePlanId: string,
    deviceId: string,
    relation: string,
    tenantId: string | null,
  ): Promise<void> {
    const relations = await this.queryTopologyRelations(session, rulePlanId, relation, tenantId)
    const incomingIds = relations
      .filter((item) => item.toNodeId === deviceId)
      .map((item) => item.id)
    await this.deleteTopologyRelations(session, incomingIds)
  }

  private async queryTopologyRelations(
    session: OrmSession,
    rulePlanId: string,
    relation: string,
    tenantId: string | null,
  ): Promise<readonly TopologyTreeRelation[]> {
    const rows = await this.db.queriesIn<RelationRow>(session, RELATION, ['id', 'fromNodeId', 'toNodeId']).list({
      filters: [
        { kind: 'equals', property: 'graphId', value: rulePlanId },
        { kind: 'equals', property: 'relation', value: relation },
      ],
      orders: ID_ASC,
    })
    const nodeIds = distinctStrings(rows.flatMap((row) => [row.fromNodeId, row.toNodeId]))
    if (nodeIds.length === 0) return []
    const visible = await this.db.queriesIn<DeviceRow>(session, DEVICE, ['id']).list({
      filters: [
        { kind: 'oneOf', property: 'id', value: nodeIds },
        ...deviceFilters(tenantId),
      ],
    })
    const visibleIds = new Set(visible.map((row) => String(row.id)))
    return rows
      .filter((row) => visibleIds.has(String(row.fromNodeId)) && visibleIds.has(String(row.toNodeId)))
      .map((row) => ({ id: String(row.id), fromNodeId: String(row.fromNodeId), toNodeId: String(row.toNodeId) }))
  }

  private async deleteTopologyRelations(session: OrmSession, ids: readonly string[]): Promise<void> {
    for (const id of distinctStrings(ids)) {
      await this.db.deletesIn(session, RELATION).where({ id })
    }
  }

  /**
   * 断开集合里属于五个供电类型的那部分**逻辑删除**（`deleted = 1`）。
   *
   * 不推进 `update_time`、不写 `updater`（写探针确认），也不碰终端设备。
   */
  private async deleteDetachedSupplyDevices(
    session: OrmSession,
    ids: readonly string[],
    tenantId: string | null,
  ): Promise<void> {
    const candidates = distinctStrings(ids)
    if (candidates.length === 0) return
    const supply = await this.db.queriesIn<DeviceRow>(session, DEVICE, ['id']).list({
      filters: [
        { kind: 'oneOf', property: 'id', value: candidates },
        { kind: 'oneOf', property: 'nodeType', value: [...POWER_TOPOLOGY_CODES] },
        ...deviceFilters(tenantId),
      ],
    })
    for (const row of supply) {
      await this.db.updatesIn(session, DEVICE).where({ id: String(row.id) }).set({ deleted: 1 })
    }
  }

  // ---------------------------------------------------------------- 内部：校验

  /** 设备存在性（`deleted <> 1`）与「不能选自己当上级」。 */
  private async validateTopologyDevices(
    session: OrmSession,
    deviceIds: readonly string[],
    parentDeviceId: string | null,
    tenantId: string | null,
  ): Promise<void> {
    const all = distinctStrings([...deviceIds, ...(parentDeviceId === null ? [] : [parentDeviceId])])
    if (all.length === 0) return
    const existing = await this.db.queriesIn<DeviceRow>(session, DEVICE, ['id']).list({
      filters: [
        { kind: 'oneOf', property: 'id', value: all },
        ...deviceFilters(tenantId),
      ],
    })
    const present = new Set(existing.map((row) => String(row.id)))
    const missing = all.filter((id) => !present.has(id))
    if (missing.length > 0) {
      throw platformError('validation', `设备不存在：${missing.join(', ')}`)
    }
    if (parentDeviceId !== null && deviceIds.includes(parentDeviceId)) {
      throw platformError('validation', '设备不能选择自己作为上级设备')
    }
  }

  /**
   * 层级校验：`child → parent` 的类型组合必须得到
   * {@link ALLOWED_PARENT_TYPES} 的允许。
   *
   * 这一条**只对 `deviceIds` 里的 child 生效**（`pid` 一侧在新建分支上不校验）——
   * 见文件头第 2 条。
   */
  private async validateTopologyParent(
    session: OrmSession,
    deviceId: string,
    parentDeviceId: string | null,
    tenantId: string | null,
  ): Promise<void> {
    if (parentDeviceId === null) return
    if (parentDeviceId === deviceId) {
      throw platformError('validation', '设备不能选择自己作为上级设备')
    }
    const child = await this.requireSupplyTopologyDevice(session, deviceId, tenantId)
    const parent = await this.requireSupplyTopologyDevice(session, parentDeviceId, tenantId)
    const childType = powerTopologyTypeOf(optionalText(child.nodeType))
    const parentType = powerTopologyTypeOf(optionalText(parent.nodeType))
    if (!allowsParentOf(childType, parentType)) {
      throw platformError(
        'validation',
        `不允许的上级类型：${childType?.code ?? '未知'} 的上级不能是 ${parentType?.code ?? '未知'}`,
      )
    }
  }

  /**
   * 同名检查：`rulePlanId + name`，**带租户**，排除自身。
   *
   * 新节点会写入访问租户，因此第二次提交同名节点能在同一请求租户内命中并报重名。
   * 返回的「分类」文案同样来自节点自身类型（未知类型写 `未知分类`）。
   */
  private async validateTopologyNodeNameUnique(
    session: OrmSession,
    rulePlanId: string,
    name: string,
    excludedDeviceId: string | null,
    tenantId: string | null,
  ): Promise<void> {
    const filters: FieldFilter[] = [
      { kind: 'equals', property: 'rulePlanId', value: rulePlanId },
      { kind: 'equals', property: 'name', value: name },
      ...deviceFilters(tenantId),
    ]
    if (excludedDeviceId !== null) filters.push({ kind: 'notEquals', property: 'id', value: excludedDeviceId })
    const existing = await this.db.queriesIn<DeviceRow>(session, DEVICE, ['id', 'nodeType']).list({
      filters,
      orders: ID_ASC,
    })
    const first = existing[0]
    if (first === undefined) return
    const desc = powerTopologyTypeOf(optionalText(first.nodeType))?.desc ?? '未知分类'
    throw platformError('validation', `供电拓扑节点名称已存在:${name}，分类为:${desc}`)
  }

  /**
   * 节点必须存在且是五个供电类型之一。两条文案各自独立：先「不存在」，再「终端设备」。
   *
   * `tenantId` 只在写路径上传（读路径的节点来自已过滤的结果集）。
   */
  private async requireSupplyTopologyDevice(
    session: OrmSession,
    deviceId: string,
    tenantId: string | null,
  ): Promise<DeviceRow> {
    const rows = await this.db.queriesIn<DeviceRow>(session, DEVICE, ['id', 'nodeType', 'rulePlanId', 'name']).list({
      filters: [{ kind: 'equals', property: 'id', value: deviceId }, ...deviceFilters(tenantId)],
    })
    const device = rows[0]
    if (device === undefined) throw platformError('validation', `供电拓扑节点不存在：${deviceId}`)
    if (powerTopologyTypeOf(optionalText(device.nodeType)) === undefined) {
      throw platformError('validation', '终端设备不可删除供电拓扑关系')
    }
    return device
  }

  private async findOptionalDeviceCategory(
    session: OrmSession,
    categoryId: string | null,
  ): Promise<CategoryRow | null> {
    if (categoryId === null) return null
    const rows = await this.db.selectsIn<CategoryRow>(session, DEVICE_CATEGORY, DEVICE_CATEGORY_PROPERTIES)
      .whereIn('id', [categoryId])
    const category = rows[0]
    if (category === undefined) throw platformError('validation', `设备分类不存在：${categoryId}`)
    return category
  }

  // ---------------------------------------------------------------- 内部：读

  /** 设备 → 分类映射（映射表与分类表都没有租户 / `deleted` 列）。 */
  private async loadDeviceCategories(
    db: Db | OrmSession,
    deviceIds: readonly string[],
  ): Promise<Map<string, CategoryView[]>> {
    const result = new Map<string, CategoryView[]>()
    if (deviceIds.length === 0) return result
    const unique = distinctStrings(deviceIds)
    const mappings = isSession(db)
      ? await this.db.selectsIn<{ readonly deviceId: unknown; readonly categoryId: unknown }>(
        db, MAPPING, ['deviceId', 'categoryId'],
      ).whereIn('deviceId', unique)
      : await this.db.selects<{ readonly deviceId: unknown; readonly categoryId: unknown }>(
        MAPPING, ['deviceId', 'categoryId'],
      ).whereIn('deviceId', unique)
    if (mappings.length === 0) return result
    const categoryIds = distinctStrings(mappings.map((mapping) => mapping.categoryId))
    if (categoryIds.length === 0) return result
    const categories = isSession(db)
      ? await this.db.selectsIn<CategoryRow>(db, DEVICE_CATEGORY, DEVICE_CATEGORY_PROPERTIES).whereIn('id', categoryIds)
      : await this.db.selects<CategoryRow>(DEVICE_CATEGORY, DEVICE_CATEGORY_PROPERTIES).whereIn('id', categoryIds)
    const categoryById = new Map(categories.map((row) => [String(row.id), categoryViewOf(row)]))
    for (const mapping of mappings) {
      const view = categoryById.get(String(mapping.categoryId))
      if (view === undefined) continue
      appendTo(result, String(mapping.deviceId), view)
    }
    return result
  }

  private async buildTopologyTree(
    session: OrmSession,
    rulePlanId: string,
    relation: string,
    tenantId: string | null,
  ): Promise<readonly DeviceTreeNodeView[]> {
    const relations = await this.db.queriesIn<RelationRow>(session, RELATION, ['id', 'fromNodeId', 'toNodeId']).range({
      filters: [
        { kind: 'equals', property: 'graphId', value: rulePlanId },
        { kind: 'equals', property: 'relation', value: relation },
      ],
      orders: ID_ASC,
      limit: DEFAULT_TOPOLOGY_RELATION_LIMIT,
    })
    const devices = await this.db.queriesIn<DeviceRow>(session, DEVICE, DEVICE_PROPERTIES).list({
      filters: [{ kind: 'equals', property: 'rulePlanId', value: rulePlanId }, ...deviceFilters(tenantId)],
      orders: ID_ASC,
    })
    return toFilteredDeviceTreeNodes(
      treeGraphOf(devices, relations, await this.loadDeviceCategories(session, devices.map((row) => String(row.id)))),
      undefined,
      null,
    )
  }
}

// ------------------------------------------------------------------ 领域规则

/**
 * 写侧层级判定：**复用树模块的同一份实现**。
 *
 * 曾经这里另有一份 `allowsParentType`，两份对「非空未知类型」的答案不同（一份
 * 放行、一份拒绝）。虽然写路径先经 `requireSupplyTopologyDevice` 已把未知类型挡在
 * 外面、当前不可达，但两份判据本身就是下一个改动的陷阱，所以只留一处。
 */
function allowsParentOf(child: PowerTopologyType | undefined, parent: PowerTopologyType | undefined): boolean {
  return allowsParent(child?.code ?? null, parent?.code ?? null)
}

/**
 * `Long?.requiredRulePlanId()`：`<= 0` 的文案带原值。
 *
 * 值是十进制字符串，比较走 `BigInt` —— `-0` 与 `0` 都是「格式不正确」，
 * 而 19 位正数不能经过 `Number()`。
 */
function requiredRulePlanId(value: string | null): string {
  if (value === null) throw platformError('validation', '规则方案 ID 不能为空')
  const parsed = BigInt(value)
  if (parsed <= 0n) throw platformError('validation', `规则方案 ID 格式不正确：${value}`)
  return parsed.toString()
}

function resolveRulePlanId(requested: string | null): string {
  if (requested === null) {
    throw platformError('validation', '规则方案 ID 不能为空，且未配置启用的规则方案')
  }
  return requiredRulePlanId(requested)
}

/** 编辑 / 删除：节点自身必须有方案，请求值若给了就必须一致。 */
function resolveTopologyNodeRulePlanId(requested: string | null, nodeRulePlanId: string | null): string {
  const resolvedNode = requiredRulePlanId(nodeRulePlanId)
  if (requested === null) return resolvedNode
  const resolvedRequested = requiredRulePlanId(requested)
  if (resolvedRequested !== resolvedNode) {
    throw platformError('validation', '规则方案 ID 与供电拓扑节点所属方案不一致')
  }
  return resolvedNode
}

/** `String?.toTopologyRelation()`。 */
function normalizeRelation(value: string | null): string {
  const trimmed = normalizedTextOf(value)
  return trimmed ?? DEFAULT_TOPOLOGY_RELATION
}

/** `String?.requiredParentDeviceId()`：空白 → 0，负数/非数字 → 同一句文案。 */
function requiredParentDeviceId(value: string | null): string {
  const text = normalizedTextOf(value)
  if (text === null) return ROOT_PARENT_DEVICE_ID
  const parsed = decimalLongOf(text)
  if (parsed === null || BigInt(parsed) < 0n) {
    throw platformError('validation', `父设备 ID 格式不正确：${text}`)
  }
  return parsed
}

/** `DeviceTopologyNodeSaveInput.parseDeviceIds()`：逗号切、逐段 trim、丢空段。 */
function parseDeviceIds(value: string | null): readonly string[] {
  const text = normalizedTextOf(value)
  if (text === null) return []
  const result = new Set<string>()
  for (const raw of text.split(',')) {
    const item = raw.trim()
    if (item.length === 0) continue
    const parsed = decimalLongOf(item)
    if (parsed === null) throw platformError('validation', `设备 ID 格式不正确：${item}`)
    result.add(parsed)
  }
  return [...result]
}

/**
 * `String.toLongOrNull()` 的十进制形态。
 *
 * `+`/`-` 只认一个且在首位，不要 trim（调用方已按各自口径处理过空白）；
 * 越 int64 回 `null`。返回规范化十进制（前导零会被 `BigInt` 的 `toString` 去掉，
 * 与 JVM 把 `"007"` 读成 `7` 同结果）。
 */
function decimalLongOf(value: string): string | null {
  if (value.length === 0) return null
  if (!/^[+-]?\d+$/.test(value)) return null
  const parsed = BigInt(value)
  if (parsed < -(2n ** 63n) || parsed > 2n ** 63n - 1n) return null
  return parsed.toString()
}

/** `String?.toPowerTopologyCategoryType()`：空 → `undefined`；非法 code → 400。 */
function requireTopologyCategoryType(value: string | null): PowerTopologyType | undefined {
  const text = normalizedTextOf(value)
  if (text === null) return undefined
  const type = powerTopologyTypeOf(text)
  if (type === undefined) throw platformError('validation', `节点类型不属于供电拓扑：${text}`)
  return type
}

/** `requirePowerTopologyNodeType()`：空文案与非法文案两条。 */
function requirePowerTopologyNodeType(value: string | null): PowerTopologyCode {
  const text = normalizedTextOf(value)
  if (text === null) throw platformError('validation', '节点类型不能为空')
  const type = powerTopologyTypeOf(text)
  if (type === undefined) throw platformError('validation', `节点类型不属于供电拓扑：${text}`)
  return type.code
}

/** 去空白后空串 → `null`（Kotlin `optionalTrim`）。 */
function normalizedTextOf(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

// ------------------------------------------------------------------ 删除集合

/**
 * `List<BaseNodeRelation>.resolveTopologyRelationIdsToDelete`。
 *
 * 选中「指向 `deviceId` 的入边」（指定 `parentDeviceId` 时只选那一条，且它必须
 * 存在）。若删除集合之外还有入边（多父），就只删选中的那些；否则递归收集孤儿边。
 */
function resolveTopologyRelationIdsToDelete(
  relations: readonly TopologyTreeRelation[],
  deviceId: string,
  parentDeviceId: string | null,
): readonly string[] {
  const selected = relations
    .filter((relation) => relation.toNodeId === deviceId)
    .filter((relation) => parentDeviceId === null || relation.fromNodeId === parentDeviceId)
  if (parentDeviceId !== null && selected.length === 0) {
    throw platformError('validation', '指定父级下不存在该供电拓扑节点')
  }
  const ids = new Set(selected.map((relation) => relation.id))
  if (hasIncomingOutside(relations, deviceId, ids)) return [...ids]
  collectOrphanRelationIds(relations, deviceId, ids, new Set())
  return [...ids]
}

function collectOrphanRelationIds(
  relations: readonly TopologyTreeRelation[],
  deviceId: string,
  ids: Set<string>,
  visited: Set<string>,
): void {
  if (visited.has(deviceId)) return
  visited.add(deviceId)
  for (const relation of relations.filter((candidate) => candidate.fromNodeId === deviceId)) {
    ids.add(relation.id)
    const childId = relation.toNodeId
    if (hasIncomingOutside(relations, childId, ids)) continue
    for (const incoming of relations.filter((candidate) => candidate.toNodeId === childId)) ids.add(incoming.id)
    collectOrphanRelationIds(relations, childId, ids, visited)
  }
}

function hasIncomingOutside(
  relations: readonly TopologyTreeRelation[],
  deviceId: string,
  ids: ReadonlySet<string>,
): boolean {
  return relations.some((relation) => !ids.has(relation.id) && relation.toNodeId === deviceId)
}

/**
 * `resolveDetachedTopologyDeviceIds`：没有外部入边的节点才算断开，沿删除集合里的
 * 出边递归。指定了 `parentDeviceId` 但选中的边不含「该父 → 该节点」时，空集合。
 */
function resolveDetachedTopologyDeviceIds(
  relations: readonly TopologyTreeRelation[],
  deviceId: string,
  parentDeviceId: string | null,
  relationIdsToDelete: readonly string[],
): readonly string[] {
  const ids = new Set(relationIdsToDelete)
  if (parentDeviceId !== null) {
    if (ids.size === 0) return []
    const matched = relations.some(
      (relation) => ids.has(relation.id) && relation.fromNodeId === parentDeviceId && relation.toNodeId === deviceId,
    )
    if (!matched) return []
  }
  const detached = new Set<string>()
  collectDetached(relations, deviceId, ids, detached, new Set())
  return [...detached]
}

function collectDetached(
  relations: readonly TopologyTreeRelation[],
  deviceId: string,
  ids: ReadonlySet<string>,
  detached: Set<string>,
  visited: Set<string>,
): void {
  if (visited.has(deviceId) || hasIncomingOutside(relations, deviceId, ids)) return
  visited.add(deviceId)
  detached.add(deviceId)
  for (const relation of relations.filter((candidate) => ids.has(candidate.id) && candidate.fromNodeId === deviceId)) {
    collectDetached(relations, relation.toNodeId, ids, detached, visited)
  }
}

// ------------------------------------------------------------------ 行 / 视图

/**
 * 设备表的两条固定过滤：租户 + `deleted <> 1`。
 *
 * 「没租户」不是「不过滤」：`tenant_id IS NULL` 与「任何租户」是两组不同的行。
 * 基线在无租户上下文时**不加租户条件**（`deviceAssociationFilters` 同口径），
 * 于是无租户的调用能看到全部；逻辑删除那一条则恒在（Jimmer 对逻辑删除实体
 * 自动过滤，裸 SQL 路径要显式补上）。
 */
function deviceFilters(tenantId: string | null): readonly FieldFilter[] {
  return tenantId === null
    ? [NOT_DELETED]
    : [{ kind: 'equals', property: 'tenantId', value: tenantId }, NOT_DELETED]
}

function rowRulePlanIdOf(row: DeviceRow): string | null {
  return optionalText(row.rulePlanId) ?? null
}

function isSession(value: Db | OrmSession): value is OrmSession {
  // `Db` 自己也有 `query()`（裸 SQL 通道），所以不能拿它当会话判据 ——
  // 那会把「直接读」误送进 `selectsIn()`，随后在 `session.sql.rawSql` 上炸掉。
  // 会话独有的形状是 `sql.rawSql`。
  return typeof (value as OrmSession).sql?.rawSql === 'function'
}

function treeGraphOf(
  devices: readonly DeviceRow[],
  relations: readonly { readonly id: unknown; readonly fromNodeId: unknown; readonly toNodeId: unknown }[],
  categories: ReadonlyMap<string, CategoryView[]>,
): TopologyTreeGraph {
  return {
    devices: devices.map((row): TopologyTreeDevice => {
      const id = String(row.id)
      return {
        id,
        name: optionalText(row.name) ?? null,
        nodeType: optionalText(row.nodeType) ?? null,
        tenantId: optionalText(row.tenantId) ?? null,
        deviceKey: optionalText(row.deviceKey) ?? null,
        serialNumber: optionalText(row.serialNumber) ?? null,
        address: optionalText(row.address) ?? null,
        topologyLimitCurrent: doubleOf(row.topologyLimitCurrent) ?? null,
        categories: categories.get(id) ?? [],
      }
    }),
    relations: relations.map((row): TopologyTreeRelation => ({
      id: String(row.id),
      fromNodeId: String(row.fromNodeId),
      toNodeId: String(row.toNodeId),
    })),
  }
}

/** 关系行 → 响应（7 键；可空列缺席）。 */
function relationViewOf(row: RelationRow): DeviceTopologyRelationView {
  const graphId = optionalText(row.graphId)
  const createTime = dateTimeText(row.createTime)
  const updateTime = dateTimeText(row.updateTime)
  const relation = optionalText(row.relation)
  return {
    id: String(row.id),
    ...(createTime === undefined ? {} : { createTime }),
    ...(updateTime === undefined ? {} : { updateTime }),
    ...(graphId === undefined ? {} : { graphId }),
    graphVersion: optionalInt(row.graphVersion) ?? 1,
    fromNodeId: String(row.fromNodeId),
    toNodeId: String(row.toNodeId),
    ...(relation === undefined ? {} : { relation }),
  }
}

function categoryViewOf(row: CategoryRow): CategoryView {
  return {
    id: String(row.id),
    ...optional('name', optionalText(row.name) ?? undefined),
    ...optional('namespace', optionalText(row.namespace) ?? undefined),
    ...optional('nodeType', optionalText(row.nodeType) ?? undefined),
  }
}

/** 拓扑图里的设备：27 个标量 + `categories` + `categoryIds`（29 键最全样例）。 */
function topologyDeviceViewOf(row: DeviceRow, categories: readonly CategoryView[]): DeviceTopologyDeviceView {
  const config = normalizeDeviceConfig(row.config)
  const displayConfig = normalizeDisplayConfig(row.displayConfig)
  return {
    id: String(row.id),
    ...optional('name', optionalText(row.name) ?? undefined),
    ...optional('namespace', optionalText(row.namespace) ?? undefined),
    ...optional('nodeType', optionalText(row.nodeType) ?? undefined),
    ...optional('createTime', dateTimeText(row.createTime) ?? undefined),
    ...optional('updateTime', dateTimeText(row.updateTime) ?? undefined),
    ...optional('status', optionalInt(row.status) ?? undefined),
    ...optional('tenantId', optionalText(row.tenantId) ?? undefined),
    ...optional('activeTime', dateTimeText(row.activeTime) ?? undefined),
    ...optional('address', optionalText(row.address) ?? undefined),
    ...optional('deviceKey', optionalText(row.deviceKey) ?? undefined),
    ...optional('deviceStatus', optionalText(row.deviceStatus) ?? undefined),
    ...optional('image', optionalText(row.image) ?? undefined),
    ...optional('industryType', optionalText(row.industryType) ?? undefined),
    ...optional('installDate', legacyDateTextOf(row.installDate)),
    ...optional('keepaliveTime', optionalInt(row.keepaliveTime) ?? undefined),
    ...optional('latitude', numberOf(row.latitude)),
    ...optional('longitude', numberOf(row.longitude)),
    ...optional('offlineTime', dateTimeText(row.offlineTime) ?? undefined),
    ...optional('onlineTime', dateTimeText(row.onlineTime) ?? undefined),
    ...optional('ratedCurrent', doubleOf(row.ratedCurrent)),
    ...optional('rulePlanId', optionalText(row.rulePlanId) ?? undefined),
    ...optional('serialNumber', optionalText(row.serialNumber) ?? undefined),
    ...optional('topologyLimitCurrent', doubleOf(row.topologyLimitCurrent)),
    ...optional('videoUrl', optionalText(row.videoUrl) ?? undefined),
    ...(config === undefined ? {} : { config }),
    ...(displayConfig === undefined ? {} : { displayConfig }),
    categories,
    categoryIds: categories.map((category) => category.id),
  }
}

/** `installDate` 的 `yyyy-MM-dd`（`DATE` 列两种方言各给一种形态）。 */
function legacyDateTextOf(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  const text = String(value)
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text)
  return match?.[1]
}

/** 与读侧 `doubleOf` 同口径：非有限数折成字符串，`NaN` 保留。 */
function doubleOf(value: unknown): AssetFiniteNumber | undefined {
  if (value === null || value === undefined) return undefined
  const token = jsonTokenText(value)
  const text = token ?? (typeof value === 'number' ? String(value) : String(value).trim())
  const parsed = Number(text)
  if (Number.isNaN(parsed) && text !== 'NaN') return undefined
  if (!Number.isFinite(parsed)) {
    return parsed === Infinity ? 'Infinity' : parsed === -Infinity ? '-Infinity' : 'NaN'
  }
  return parsed
}

/** 与读侧 `numberOf` 同口径（`BigDecimal` 那一档，非有限数视为没值）。 */
function numberOf(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  const token = jsonTokenText(value)
  const parsed = token !== undefined
    ? Number(token)
    : typeof value === 'number' ? value : Number(String(value).trim())
  return Number.isFinite(parsed) ? parsed : undefined
}

function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: V })
}

function distinctStrings(values: readonly unknown[]): readonly string[] {
  const seen = new Set<string>()
  for (const value of values) {
    if (value === null || value === undefined) continue
    seen.add(String(value))
  }
  return [...seen]
}

function appendTo<V>(map: Map<string, V[]>, key: string, value: V): void {
  const existing = map.get(key)
  if (existing === undefined) {
    map.set(key, [value])
    return
  }
  existing.push(value)
}
