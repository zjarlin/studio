/**
 * 供电拓扑的**树投影与排序**：`GET /treeWithDevice` 与三条写端点的返回树共用。
 *
 * 全部是纯函数（输入行、输出节点），所以可以脱离数据库逐条钉住：
 *
 * | 判据 | 为什么必须单独钉 |
 * | --- | --- |
 * | 子边排序 `(from, 子类型序, 子名, to, 边 id)` | 比较器写反一处，树看起来「差不多」，但根的顺序与 JVM 不同 |
 * | 根排序 `(类型序, 名, id)` | 同上 |
 * | 防环（路径已含该 id → `children: []`） | 忘掉它，一条自环边会让递归永不终止 |
 * | 补祖先 / 补后代的方向 | 普通模式两侧都补；父选择模式**只补祖先** |
 * | `selectable` 的来源 | 普通模式恒 `true`；父选择模式按「允许的上级类型」标记 |
 *
 * ## 19 位编号的比较
 *
 * 子边排序里的 `fromNodeId` / `toNodeId` / 边 `id` 都是 `bigint`。`Number()` 在
 * 19 位值上会**静默**给出错误顺序（两个不同 id 折成同一个 double），排序结果
 * 看起来「有点怪」而不报错。所以这里用 {@link compareDecimal}：按符号 + 位数 +
 * 字典序比十进制字符串，与 `BigInt` 比较同序，但不构造大整数。
 *
 * ## 节点 id 是**路径串**
 *
 * `id = "device:" + pathDeviceIds.join("/")`。多父节点因此在树上出现多次、每次一条
 * 不同路径 —— 这是基线行为（`toDeviceTreeNode` 每次递归调用都新拼一次），不是 bug。
 */
import type { AssetFiniteNumber, CategoryView, DeviceTreeNodeView } from '../model/asset-model.ts'

/** 五个供电拓扑类型，顺序即 `PowerTopologyCategoryType.entries`。 */
export const POWER_TOPOLOGY_TYPES = [
  { code: 'substation', desc: '变电站' },
  { code: 'low_voltage', desc: '低压受总' },
  { code: 'switch', desc: '刀闸' },
  { code: 'cable', desc: '电缆' },
  { code: 'cabinet', desc: '变电柜' },
] as const

/** Kotlin `PowerTopologyCategoryType`。 */
export type PowerTopologyType = (typeof POWER_TOPOLOGY_TYPES)[number]
/** 五个类型的 code 联合。 */
export type PowerTopologyCode = PowerTopologyType['code']

/** Kotlin `POWER_TOPOLOGY_CATEGORY_CODES`。 */
export const POWER_TOPOLOGY_CODES: readonly string[] = POWER_TOPOLOGY_TYPES.map((type) => type.code)

/** Kotlin `POWER_RULE_TARGET_CATEGORY_TYPES`：可挂规则的三种叶子类型。 */
export const RULE_TARGET_CODES: ReadonlySet<string> = new Set<string>(['switch', 'cable', 'cabinet'])

/**
 * Kotlin `TopologyHierarchyConfig.DEFAULT`。
 *
 * 这张表同时服务两处：写侧的 `validateTopologyParent`，以及父选择模式的
 * 「可选上级」。**不要**在两个调用点各写一份 —— 改一处漏一处会让「能建出来、
 * 但选不回去」这种不对称行为出现。
 */
export const ALLOWED_PARENT_TYPES: Readonly<Record<PowerTopologyCode, readonly PowerTopologyCode[]>> = {
  substation: [],
  low_voltage: ['substation'],
  switch: ['low_voltage', 'switch', 'cable', 'cabinet'],
  cable: ['low_voltage', 'switch', 'cable', 'cabinet'],
  cabinet: ['low_voltage', 'switch', 'cable', 'cabinet'],
}

/** 类型序；未知类型排到 `Int.MAX_VALUE`（Kotlin `categoryTypeOrder`）。 */
const UNKNOWN_TYPE_ORDER = Number.MAX_SAFE_INTEGER

/** 树投影输入的一台设备（只声明本模块读的列）。 */
export interface TopologyTreeDevice {
  readonly id: string
  readonly name?: string | null
  readonly nodeType?: string | null
  readonly tenantId?: string | null
  readonly deviceKey?: string | null
  readonly serialNumber?: string | null
  readonly address?: string | null
  readonly topologyLimitCurrent?: AssetFiniteNumber | null
  readonly categories: readonly CategoryView[]
}

/** 树投影输入的一条边。 */
export interface TopologyTreeRelation {
  readonly id: string
  readonly fromNodeId: string
  readonly toNodeId: string
}

/** 树投影的输入图。 */
export interface TopologyTreeGraph {
  readonly devices: readonly TopologyTreeDevice[]
  readonly relations: readonly TopologyTreeRelation[]
}

/** `powerTopologyCategoryTypeOrNull`。 */
export function powerTopologyTypeOf(code: string | null | undefined): PowerTopologyType | undefined {
  if (code === null || code === undefined) return undefined
  return POWER_TOPOLOGY_TYPES.find((type) => type.code === code)
}

/**
 * `TopologyHierarchyConfig.allowsParent`。
 *
 * `null` 的 child（没填类型）按「不约束」放行；**非空但未知**的 code 则查不到
 * 允许表，结果是 `false` —— 这两档在 Kotlin 里也是分开的（`nodeType ?: return true`），
 * 合并成「未知识别成 null」会让一条坏数据变成合法层级。
 */
export function allowsParent(childCode: string | null, parentCode: string | null): boolean {
  if (childCode === null) return true
  if (parentCode === null) return false
  const child = powerTopologyTypeOf(childCode)
  if (child === undefined) return false
  return ALLOWED_PARENT_TYPES[child.code].some((allowed) => allowed === parentCode)
}

/** 父选择模式下「允许作为该类型上级」的类型集合。 */
export function selectableParentTypesOf(categoryType: PowerTopologyType | undefined): readonly PowerTopologyCode[] {
  if (categoryType === undefined) return ['switch', 'cable', 'cabinet']
  return ALLOWED_PARENT_TYPES[categoryType.code]
}

/** 普通模式：类型过滤 + 关键词，**向上补祖先、向下补后代**。 */
export function toFilteredDeviceTreeNodes(
  graph: TopologyTreeGraph,
  categoryType: PowerTopologyType | undefined,
  keyword: string | null,
): readonly DeviceTreeNodeView[] {
  return projectTree(graph, {
    visible: visibleDeviceIds(graph, categoryType === undefined ? undefined : new Set([categoryType.code]), keyword, true),
    selectableCategoryTypes: undefined,
  })
}

/** 父选择模式：只保留「允许的上级类型」+ 关键词命中者的**祖先**，不补后代。 */
export function toSelectableParentTreeNodes(
  graph: TopologyTreeGraph,
  categoryType: PowerTopologyType | undefined,
  keyword: string | null,
): readonly DeviceTreeNodeView[] {
  const selectableTypes = selectableParentTypesOf(categoryType)
  if (selectableTypes.length === 0) return []
  return projectTree(graph, {
    visible: visibleDeviceIds(graph, new Set(selectableTypes), keyword, false),
    selectableCategoryTypes: new Set<string>(selectableTypes),
  })
}

// ------------------------------------------------------------------ 可见集合

/**
 * 可见设备集合。
 *
 * `categoryTypes` 与 `keyword` 都为 `undefined` 时**不裁剪**（直接返回全部设备）。
 * 否则先取命中者，再沿入边向上补祖先；普通模式还要沿出边向下补后代。
 *
 * 注意这里的方向：`childRelations.get(id)` 拿到的是「以 id 为**后代**」的边，
 * 由它取 `fromNodeId` 就是祖先。名字容易看反，所以两条队列分开写。
 */
function visibleDeviceIds(
  graph: TopologyTreeGraph,
  categoryTypes: ReadonlySet<string> | undefined,
  keyword: string | null,
  includeDescendants: boolean,
): ReadonlySet<string> | undefined {
  if (categoryTypes === undefined && keyword === null) return undefined
  const deviceById = new Map(graph.devices.map((device) => [device.id, device]))
  const { parentRelations, childRelations } = splitRelations(graph, deviceById)
  const matched = new Set<string>()
  for (const device of graph.devices) {
    if (matchesTreeFilter(device, categoryTypes, keyword)) matched.add(device.id)
  }
  if (matched.size === 0) return new Set()
  const visible = new Set<string>(matched)
  const ancestorQueue = [...matched]
  for (let index = 0; index < ancestorQueue.length; index += 1) {
    const deviceId = ancestorQueue[index] as string
    for (const relation of childRelations.get(deviceId) ?? []) {
      if (visible.has(relation.fromNodeId)) continue
      visible.add(relation.fromNodeId)
      ancestorQueue.push(relation.fromNodeId)
    }
  }
  if (includeDescendants) {
    const descendantQueue = [...matched]
    for (let index = 0; index < descendantQueue.length; index += 1) {
      const deviceId = descendantQueue[index] as string
      for (const relation of parentRelations.get(deviceId) ?? []) {
        if (visible.has(relation.toNodeId)) continue
        visible.add(relation.toNodeId)
        descendantQueue.push(relation.toNodeId)
      }
    }
  }
  return visible
}

/** Kotlin `matchesTreeFilter`：类型 + 关键词（五列不区分大小写的子串）。 */
function matchesTreeFilter(
  device: TopologyTreeDevice,
  categoryTypes: ReadonlySet<string> | undefined,
  keyword: string | null,
): boolean {
  const type = powerTopologyTypeOf(device.nodeType ?? null)
  if (categoryTypes !== undefined && (type === undefined || !categoryTypes.has(type.code))) return false
  if (keyword === null) return true
  const haystack = [device.name, device.deviceKey, device.serialNumber, type?.code, type?.desc]
  const needle = keyword.toLowerCase()
  return haystack.some((candidate) => candidate !== null && candidate !== undefined && candidate.toLowerCase().includes(needle))
}

// ------------------------------------------------------------------ 投影

interface ProjectOptions {
  /** `undefined` = 不裁剪（全部设备可见）。 */
  readonly visible: ReadonlySet<string> | undefined
  /** `undefined` = 普通模式（`selectable` 恒 true）。 */
  readonly selectableCategoryTypes: ReadonlySet<string> | undefined
}

/**
 * 图 → 树。
 *
 * 1. 边先按 `(from, 子类型序, 子名, to, 边 id)` 排序（`sortedRelations`）；
 * 2. `parentRelations` 按 `fromNodeId` 分组（向下走）、`childRelations` 按
 *    `toNodeId` 分组（向上判根）；
 * 3. 根 = 可见集合里「没有可见父边」的节点；**一个都没有时**取整个可见集合
 *    （Kotlin 的 `ifEmpty`）—— 环形图靠这条至少能出节点；
 * 4. 递归展开，路径已含当前 id 时 `children: []`。
 */
function projectTree(graph: TopologyTreeGraph, options: ProjectOptions): readonly DeviceTreeNodeView[] {
  const deviceById = new Map(graph.devices.map((device) => [device.id, device]))
  if (deviceById.size === 0) return []
  const deviceMapForOrder = new Map([...deviceById].map(([id, device]) => [id, device]))
  const { parentRelations, childRelations } = splitRelations(graph, deviceMapForOrder)
  const visible = options.visible
  const visibleIds = visible === undefined ? new Set(deviceById.keys()) : visible
  if (visibleIds.size === 0) return []

  const roots = [...visibleIds]
    .filter((deviceId) => {
      const incoming = childRelations.get(deviceId) ?? []
      return !incoming.some((relation) => visibleIds.has(relation.fromNodeId))
    })
  const rootIds = (roots.length > 0 ? roots : [...visibleIds]).sort(compareDeviceIds(deviceById))

  return rootIds.flatMap((deviceId) => {
    const device = deviceById.get(deviceId)
    if (device === undefined) return []
    return [buildTreeNode(device, null, null, [], [], {
      parentRelations,
      visibleIds,
      deviceById,
      selectableCategoryTypes: options.selectableCategoryTypes,
    })]
  })
}

interface TreeNodeContext {
  readonly parentRelations: ReadonlyMap<string, readonly TopologyTreeRelation[]>
  readonly visibleIds: ReadonlySet<string>
  readonly deviceById: ReadonlyMap<string, TopologyTreeDevice>
  readonly selectableCategoryTypes: ReadonlySet<string> | undefined
}

function buildTreeNode(
  device: TopologyTreeDevice,
  parentNodeId: string | null,
  parentDeviceId: string | null,
  pathDeviceIds: readonly string[],
  ancestorBreadcrumbs: readonly string[],
  context: TreeNodeContext,
): DeviceTreeNodeView {
  const currentPath = [...pathDeviceIds, device.id]
  const nodeId = deviceTreeNodeIdOf(currentPath)
  const type = powerTopologyTypeOf(device.nodeType ?? null)
  const nodeName = device.name ?? ''
  const breadcrumbs = [...ancestorBreadcrumbs, nodeName]
  const children = pathDeviceIds.includes(device.id)
    ? []
    : (context.parentRelations.get(device.id) ?? [])
      .filter((relation) => context.visibleIds.has(relation.toNodeId))
      .flatMap((relation) => {
        const child = context.deviceById.get(relation.toNodeId)
        if (child === undefined) return []
        return [buildTreeNode(child, nodeId, device.id, currentPath, breadcrumbs, context)]
      })
  const selectableTypes = context.selectableCategoryTypes
  return {
    id: nodeId,
    pid: parentNodeId,
    name: nodeName,
    deviceId: device.id,
    parentDeviceId,
    categories: device.categories,
    canDeleteFlag: type !== undefined,
    canAddRuleFlag: type !== undefined && RULE_TARGET_CODES.has(type.code),
    selectable: selectableTypes === undefined || (type !== undefined && selectableTypes.has(type.code)),
    deviceKey: device.deviceKey ?? null,
    serialNumber: device.serialNumber ?? null,
    deviceWorkStatus: null,
    limitCurrent: device.topologyLimitCurrent ?? null,
    address: device.address ?? null,
    breadcrumbs,
    breadcrumbIds: currentPath,
    children,
  }
}

function deviceTreeNodeIdOf(path: readonly string[]): string {
  return `device:${path.join('/')}`
}

// ------------------------------------------------------------------ 排序

interface SplitRelations {
  readonly parentRelations: ReadonlyMap<string, readonly TopologyTreeRelation[]>
  readonly childRelations: ReadonlyMap<string, readonly TopologyTreeRelation[]>
}

/**
 * 只保留「两端都可见」的边，并按基线比较器排序后分组。
 *
 * 比较器是 `(fromNodeId, 子节点类型序, 子节点名, toNodeId, 边 id)` —— 前两位与后两位
 * 都按**数值**比较，中间两位按字符串（Go 的 `<` / Kotlin 的 `String.compareTo` 逐码元）。
 */
function splitRelations(
  graph: TopologyTreeGraph,
  deviceById: ReadonlyMap<string, TopologyTreeDevice>,
): SplitRelations {
  const sorted = graph.relations
    .filter((relation) => deviceById.has(relation.fromNodeId) && deviceById.has(relation.toNodeId))
    .slice()
    .sort((left, right) => {
      const byFrom = compareDecimal(left.fromNodeId, right.fromNodeId)
      if (byFrom !== 0) return byFrom
      const leftChild = deviceById.get(left.toNodeId)
      const rightChild = deviceById.get(right.toNodeId)
      const byType = typeOrderOf(leftChild) - typeOrderOf(rightChild)
      if (byType !== 0) return byType
      const byName = compareText(leftChild?.name ?? '', rightChild?.name ?? '')
      if (byName !== 0) return byName
      const byTo = compareDecimal(left.toNodeId, right.toNodeId)
      if (byTo !== 0) return byTo
      return compareDecimal(left.id, right.id)
    })
  const parentRelations = new Map<string, TopologyTreeRelation[]>()
  const childRelations = new Map<string, TopologyTreeRelation[]>()
  for (const relation of sorted) {
    appendTo(parentRelations, relation.fromNodeId, relation)
    appendTo(childRelations, relation.toNodeId, relation)
  }
  return { parentRelations, childRelations }
}

/** 根排序：`(类型序, name, id 数值)`。 */
function compareDeviceIds(
  deviceById: ReadonlyMap<string, TopologyTreeDevice>,
): (left: string, right: string) => number {
  return (left, right) => {
    const leftDevice = deviceById.get(left)
    const rightDevice = deviceById.get(right)
    const byType = typeOrderOf(leftDevice) - typeOrderOf(rightDevice)
    if (byType !== 0) return byType
    const byName = compareText(leftDevice?.name ?? '', rightDevice?.name ?? '')
    if (byName !== 0) return byName
    return compareDecimal(left, right)
  }
}

function typeOrderOf(device: TopologyTreeDevice | undefined): number {
  const type = powerTopologyTypeOf(device?.nodeType ?? null)
  if (type === undefined) return UNKNOWN_TYPE_ORDER
  const index = POWER_TOPOLOGY_TYPES.findIndex((candidate) => candidate.code === type.code)
  return index < 0 ? UNKNOWN_TYPE_ORDER : index
}

/**
 * 十进制字符串的**数值**比较（同 `BigInt(a) - BigInt(b)` 的顺序）。
 *
 * 逐段：符号 → 位数 → 字典序。不构造大整数，也不经过 `Number()`。
 * 只处理可选的 `+`/`-` 与 ASCII 数字 —— 调用点的输入来自数据库的 `bigint` 列，
 * 不会是别的形态；真给了别的形态时按「文本比较」兜底而不是抛错。
 */
export function compareDecimal(left: string, right: string): number {
  const leftSign = left.startsWith('-') ? -1 : 1
  const rightSign = right.startsWith('-') ? -1 : 1
  if (leftSign !== rightSign) return leftSign < rightSign ? -1 : 1
  const leftDigits = left.replace(/^[+-]/, '').replace(/^0+(?=\d)/, '')
  const rightDigits = right.replace(/^[+-]/, '').replace(/^0+(?=\d)/, '')
  const byLength = leftDigits.length - rightDigits.length
  if (byLength !== 0) return leftSign >= 0 ? byLength : -byLength
  const byText = compareText(leftDigits, rightDigits)
  return leftSign >= 0 ? byText : -byText
}

/** 逐码元比较（Kotlin `String.compareTo` 同序，不依赖 locale）。 */
function compareText(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function appendTo<V>(map: Map<string, V[]>, key: string, value: V): void {
  const existing = map.get(key)
  if (existing === undefined) {
    map.set(key, [value])
    return
  }
  existing.push(value)
}
