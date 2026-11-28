/**
 * 图 → 树的投影（本包产品 / 设备 / 两个分类共用的那一份）。
 *
 * 与 {@link ./category-tree.ts} 是**同一套语义、不同的节点形状**：
 *
 * | | `category-tree.ts` | 这里 |
 * | --- | --- | --- |
 * | 节点 | 封闭的 `{id,name,namespace,nodeType,sort}` | 实体整行（任意键） |
 * | 用在 | 分类树（`GraphController<Category>`） | 产品 / 设备树（`GraphController<Product>`） |
 *
 * 分类树那一条已经 26 条用例钉住，且节点形状是封闭的（多一个键就是结构变化）；
 * 产品/设备树的节点是「实体整行 + `updaterId`/`categoryId` 这类派生键」，键集合有
 * 二十多个且随实体增删列变化。把两者塞进同一个泛型会把分类那份的强类型优势丢掉，
 * 所以**两个文件并存**，语义逐字对齐（下面每一条都注明与 `category-tree.ts` 的对应段）。
 *
 * ## 语义（与 `category-tree.ts` 逐条相同，来源是 Kotlin `GraphTreeProjection.kt`）
 *
 * 1. **版本收敛**：先取该命名空间下的全部节点，再用「这些节点之间边的最大
 *    `graph_version`」（没有边时 `1`）筛边。
 * 2. **去重**：同 id 只算一个节点；同一条边重复登记只挂一次子节点。
 * 3. **防环**：沿路径 `path` 已经出现过的节点不再展开。
 * 4. **根**：先取「没有入边」的节点，再补上「没有被任何根覆盖到」的节点。
 * 5. **排序**：同级先按 `sort`（缺省排末尾，对应 Kotlin 的 `Int.MAX_VALUE` 兜底），
 *    再按 `id` 升序（`compareId`，19 位字符串不能转 `number`）。
 * 6. **关键词裁剪**（`filterTree`）：空白关键词等于不裁剪；否则**自底向上**保留。
 * 7. **类型流**（`toTypedTree`）：根是 `nodeType == flow[0]`，每层只挂
 *    `nodeType == flow[i+1]`；`flow[1] == flow[0]` 时排除「被同类型父节点引用」的嵌套根。
 *
 * ## 键序：`children` 必须在节点所有字段之后
 *
 * Kotlin 的 `GraphTreeNodeSerializer` 逐个字段 `writeName(entry.key)` 之后才
 * `writeName("children")`，所以 JSON 里 `children` 永远是最后一个键。这里靠
 * `{ ...node, children }` 的对象展开保证 —— 展开在前、`children` 在后。
 * 反过来写（`{ children, ...node }`）在 JS 里也是「node 的 children 覆盖前面的」，
 * 但那要求 node 里恰好没有 `children` 键；显式放在后面才不依赖这个前提。
 */

/** 一条投影输入的边（`base_node_relation` 的 `contains` 子集）。 */
export interface GraphEdgeRow {
  readonly fromNodeId: string
  readonly toNodeId: string
  /** 原始值，用于版本收敛（缺省按 `DEFAULT_GRAPH_VERSION`）。 */
  readonly graphVersion?: number
}

/**
 * 投影输入的节点：**实体整行**。
 *
 * `id` 必填（图的主键），`nodeType` / `sort` / `name` 是可选的语义键 ——
 * 类型流要用 `nodeType`、排序要用 `sort`、关键词裁剪要用 `name`。
 * 其余键原样进响应（含 `namespace`、`tenantId`、`config`…）。
 */
export type GraphNodeRow = Readonly<Record<string, unknown>> & {
  readonly id: string
  readonly nodeType?: string
  readonly sort?: number
  readonly name?: string
}

/** 投影结果：节点字段平铺，`children` **恒在**（空数组）且是最后一个键。 */
export type GraphTreeNodeView = Readonly<Record<string, unknown>> & {
  readonly id: string
  readonly children: readonly GraphTreeNodeView[]
}

/** Kotlin `PersistentGraphOperations.DEFAULT_GRAPH_VERSION`。 */
export const DEFAULT_GRAPH_VERSION = 1

/**
 * 节点行 + `contains` 边 → 树。
 *
 * @param rows 节点行。顺序不影响结果（内部按 `sort` / `id` 再排一次），
 *   但传「SQL 的 `ORDER BY sort, id`」结果最坏情况只是多一次排序。
 * @param edges 边列表；建议调用方已在 SQL 里收窄成「两端都属于本次节点集合」。
 *   这里仍按 `byId` 再过滤一遍 —— 多一道判据，代价是 O(边数)。
 * @param options.namespace 只让该命名空间的节点参与投影。**必须先筛节点再建图**：
 *   先建图再筛会把「父在别的命名空间」的子节点连着子树一起删掉，而 Kotlin 里
 *   那些子节点会因为边消失各自成为根。
 * @param options.nodeTypeFlow 类型流（`?nodeTypeFlow=A,B`）；空数组 = 完整树。
 */
export function projectGraphTree(
  rows: readonly GraphNodeRow[],
  edges: readonly GraphEdgeRow[],
  options: {
    readonly namespace?: string
    readonly nodeTypeFlow?: readonly string[]
  } = {},
): readonly GraphTreeNodeView[] {
  const visible = options.namespace === undefined
    ? rows
    : rows.filter((row) => row.namespace === options.namespace)
  const { byId, childrenOf } = buildGraph(visible, edges)
  if (byId.size === 0) return []
  const flow = normalizeFlow(options.nodeTypeFlow ?? [])
  return flow.length === 0
    ? completeTree(byId, childrenOf, visible)
    : typedTree(byId, childrenOf, flow)
}

/** 关键词裁剪（Kotlin `filterTree`）。空白关键词等于不裁剪。 */
export function filterGraphTree(
  tree: readonly GraphTreeNodeView[],
  keyword: string | null | undefined,
): readonly GraphTreeNodeView[] {
  const normalized = keyword?.trim()
  if (normalized === undefined || normalized.length === 0) return [...tree]
  const needle = normalized.toLowerCase()
  const keep = (node: GraphTreeNodeView): GraphTreeNodeView | undefined => {
    const children = node.children
      .map(keep)
      .filter((child): child is GraphTreeNodeView => child !== undefined)
    const matches = String(node.name ?? '').toLowerCase().includes(needle)
    if (!matches && children.length === 0) return undefined
    return { ...node, children }
  }
  return tree
    .map(keep)
    .filter((node): node is GraphTreeNodeView => node !== undefined)
}

// ------------------------------------------------------------------ 图

interface Graph {
  /** 去重后的节点（同 id 以最后一条为内容，顺序按首次出现）。 */
  readonly byId: ReadonlyMap<string, GraphNodeRow>
  /** 父 id → 子 id 列表（同一条边重复登记只算一次）。 */
  readonly childrenOf: ReadonlyMap<string, readonly string[]>
}

function buildGraph(
  rows: readonly GraphNodeRow[],
  edges: readonly GraphEdgeRow[],
): Graph {
  const byId = new Map<string, GraphNodeRow>()
  for (const row of rows) byId.set(row.id, row)

  // 版本收敛：只看**两端都在节点集合里**的边（见函数头的第 1 条）。
  const inGraph = edges.filter(
    (edge) => byId.has(edge.fromNodeId) && byId.has(edge.toNodeId),
  )
  const version = resolvedGraphVersion(inGraph)

  const childrenOf = new Map<string, string[]>()
  for (const edge of inGraph) {
    if ((edge.graphVersion ?? DEFAULT_GRAPH_VERSION) !== version) continue
    // 自环：`a → a` 在 `path` 检查里本来就会被截断，这里直接跳过，
    // 免得它把 `a` 记成「有入边」从而藏掉一个真实根。
    if (edge.fromNodeId === edge.toNodeId) continue
    const list = childrenOf.get(edge.fromNodeId) ?? []
    if (!list.includes(edge.toNodeId)) list.push(edge.toNodeId)
    childrenOf.set(edge.fromNodeId, list)
  }
  return { byId, childrenOf }
}

function resolvedGraphVersion(edges: readonly GraphEdgeRow[]): number {
  let max: number | undefined
  for (const edge of edges) {
    const version = edge.graphVersion ?? DEFAULT_GRAPH_VERSION
    if (max === undefined || version > max) max = version
  }
  return max ?? DEFAULT_GRAPH_VERSION
}

/** Kotlin `sortedNodes()`：`sort` 缺省视为 `Int.MAX_VALUE`，再按 `id` 升序。 */
function orderIds(ids: readonly string[], byId: ReadonlyMap<string, GraphNodeRow>): string[] {
  return [...ids].sort((left, right) => {
    const leftSort = byId.get(left)?.sort
    const rightSort = byId.get(right)?.sort
    const leftOrder = leftSort === undefined ? Number.MAX_SAFE_INTEGER : leftSort
    const rightOrder = rightSort === undefined ? Number.MAX_SAFE_INTEGER : rightSort
    return leftOrder === rightOrder ? compareId(left, right) : leftOrder - rightOrder
  })
}

// ------------------------------------------------------------------ 完整树

function completeTree(
  byId: ReadonlyMap<string, GraphNodeRow>,
  childrenOf: ReadonlyMap<string, readonly string[]>,
  rows: readonly GraphNodeRow[],
): readonly GraphTreeNodeView[] {
  const incoming = new Set<string>()
  for (const children of childrenOf.values()) {
    for (const child of children) incoming.add(child)
  }

  const build = (id: string, path: ReadonlySet<string>): GraphTreeNodeView => {
    const nextPath = new Set(path)
    nextPath.add(id)
    const kids = orderIds(childrenOf.get(id) ?? [], byId)
      .filter((child) => !nextPath.has(child))
      .map((child) => build(child, nextPath))
    // `children` 在展开之后 —— 键序见文件头。
    return { ...byId.get(id)!, children: kids }
  }

  const ordered = orderIds([...byId.keys()], byId)
  const degreeOrdered = orderIds(
    [...new Set(rows.map((row) => row.id))].filter((id) => !incoming.has(id)),
    byId,
  )

  const roots: GraphTreeNodeView[] = []
  const covered = new Set<string>()
  for (const id of [...degreeOrdered, ...ordered]) {
    if (covered.has(id)) continue
    const root = build(id, new Set())
    collectIds(root, covered)
    roots.push(root)
  }
  return roots
}

// ------------------------------------------------------------------ 类型流

/**
 * Kotlin `toTypedTree`。
 *
 * `flow = [A]` → 只列 `nodeType == A` 的节点，全部当根（走到最后一段就不再挂子节点）。
 * `flow = [A, B]` → 根是 A；每个 A 挂 `nodeType == B` 的子节点；B 不再展开。
 * `flow = [A, A]` → 根是 A，但「被另一个 A 引用」的 A 不算根。
 */
function typedTree(
  byId: ReadonlyMap<string, GraphNodeRow>,
  childrenOf: ReadonlyMap<string, readonly string[]>,
  flow: readonly string[],
): readonly GraphTreeNodeView[] {
  const rootType = flow[0]!
  const build = (id: string, index: number, path: ReadonlySet<string>): GraphTreeNodeView => {
    const node = byId.get(id)!
    if (index === flow.length - 1) return { ...node, children: [] }
    const nextType = flow[index + 1]!
    const nextPath = new Set(path)
    nextPath.add(id)
    const kids = orderIds(childrenOf.get(id) ?? [], byId)
      .filter((child) => byId.get(child)?.nodeType === nextType)
      .filter((child) => !nextPath.has(child))
      .map((child) => build(child, index + 1, nextPath))
    return { ...node, children: kids }
  }

  const nested = new Set<string>()
  if (flow[1] === rootType) {
    for (const [parent, children] of childrenOf) {
      if (byId.get(parent)?.nodeType !== rootType) continue
      for (const child of children) {
        if (byId.get(child)?.nodeType === rootType) nested.add(child)
      }
    }
  }

  return orderIds([...byId.keys()], byId)
    .filter((id) => byId.get(id)?.nodeType === rootType)
    .filter((id) => !nested.has(id))
    .map((id) => build(id, 0, new Set()))
}

function normalizeFlow(nodeTypeFlow: readonly string[]): string[] {
  return nodeTypeFlow
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
}

// ------------------------------------------------------------------ 工具

function collectIds(node: GraphTreeNodeView, target: Set<string>): void {
  target.add(node.id)
  for (const child of node.children) collectIds(child, target)
}

/**
 * `id` 是十进制字符串（19 位雪花号），不能转 `number` 比较。
 *
 * 同符号时比较「位数 → 字典序」等价于比较数值；负数单独排在正数之前。
 * 迁移里确实有负 id（`V20260826_091590` 用负数补关系边），所以这条不是理论分支。
 *
 * **与 `category-tree.ts` 的 `compareId` 是同一份实现**（那边没导出）：两份都是
 * 十几行纯函数，抽成公共模块会让「分类树那 26 条用例的判据」与「产品/设备树的判据」
 * 各自少一处可读的落点；而它们要是万一分叉，症状是同一棵树在两个端点上顺序不同。
 */
function compareId(left: string, right: string): number {
  const leftNegative = left.startsWith('-')
  const rightNegative = right.startsWith('-')
  if (leftNegative !== rightNegative) return leftNegative ? -1 : 1
  const leftMagnitude = leftNegative ? left.slice(1) : left
  const rightMagnitude = rightNegative ? right.slice(1) : right
  if (leftMagnitude.length !== rightMagnitude.length) {
    return leftNegative
      ? rightMagnitude.length - leftMagnitude.length
      : leftMagnitude.length - rightMagnitude.length
  }
  if (leftMagnitude === rightMagnitude) return 0
  return leftMagnitude < rightMagnitude ? -1 : 1
}
