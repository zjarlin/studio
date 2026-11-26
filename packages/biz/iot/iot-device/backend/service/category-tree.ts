/**
 * 分类树的服务端投影：把「分类行 + `base_node_relation` 边」还原成 Kotlin
 * `PersistentGraphOperations.findGraph()` → `Graph.toTree()` → `filterTree()`
 * 那三段**可见行为**。
 *
 * ## 为什么不在 SQL 里做
 *
 * 层级不是分类表上的列：`V20260826_091600` 把 `parent_id` 删掉之后，父子关系只存在于
 * `base_node_relation(relation='contains', graph_id IS NULL)`。树是**图**的一棵投影，
 * 没有任何「每个节点只有一个父级」的约束。用递归 CTE 写一遍两种方言，等于把 Kotlin
 * 的语义翻译两次；而分类是人工维护的小表，一次取全量在内存里组装更贴近原实现、
 * 也更容易逐条对拍。
 *
 * ## 完整树（`toCompleteTree`）的四条语义
 *
 * 1. **版本收敛**：先取该命名空间下的全部节点，再用「这些节点之间边的最大
 *    `graph_version`」（没有边时 `1`）筛边。旧版本残留的边不会让节点重复出现。
 * 2. **去重**：同一 id 只算一个节点；同一条边重复登记只挂一次子节点。
 *    Kotlin 用 `distinctBy(BaseNode::id)`，这里用 `includes` 判重（边数是边长级，
 *    不值得为它建第二张索引）。
 * 3. **防环**：沿路径 `path` 已经出现过的节点不再展开。成环的子树被截断，
 *    而不是无限递归或整支消失。
 * 4. **根**：先取「没有入边」的节点，再补上「没有被任何根覆盖到」的节点 ——
 *    整圈成环、互相指认的连通分量也会各自成为根。所以**入参有几条，输出就能数出几条**
 *    （同一个节点被多个父节点引用时会在每个父节点下各出现一次，与 Kotlin 一致）。
 *
 * 排序：同级先按 `sort`（缺省排末尾，对应 Kotlin 的 `Int.MAX_VALUE` 兜底），再按 `id`
 * 升序。设备分类没有 `sort` 列，于是纯按 `id`。
 *
 * ## 关键词裁剪（`filterTree`）
 *
 * 空白关键词等于不裁剪。否则**自底向上**：节点自身 `name` 命中（`contains`、忽略
 * 大小写），或者它过滤后还有子节点，就保留。命中父节点**不**顺带保留未命中的子节点 ——
 * 前端 `CategoryManager` 的搜索框走 `el-tree.filter()`，同样是自底向上，两端同口径
 * 才不会出现「搜索前后两种结果」。
 *
 * ## 类型流（`toTypedTree`）
 *
 * `nodeTypeFlow` 非空时走类型流投影：根是 `nodeType == flow[0]` 的节点（`flow[1]` 与
 * `flow[0]` 相同时，排除「被同类型父节点引用」的嵌套根），每一层只挂 `nodeType ==
 * flow[i+1]` 的子节点，走到最后一段就**不再挂子节点**。类型流里没出现的节点不会出现
 * 在结果里 —— 这是 Kotlin 的原语义，与完整树的「不丢数据」相反，不要混为一谈。
 */

/** 一条投影输入：分类表的行（已归一成字符串 / 数字）。 */
export interface CategoryNodeRow {
  readonly id: string
  readonly name?: string
  readonly namespace?: string
  readonly nodeType?: string
  readonly sort?: number
}

/** `base_node_relation` 的一条 `contains` 边（`graphVersion` 取原始值用于收敛）。 */
export interface CategoryEdgeRow {
  readonly fromNodeId: string
  readonly toNodeId: string
  readonly graphVersion?: number
}

/** 投影结果：节点字段平铺，`children` 恒在（空数组）。 */
export interface CategoryTreeNodeView {
  readonly id: string
  readonly name?: string
  readonly namespace?: string
  readonly nodeType?: string
  readonly sort?: number
  readonly children: CategoryTreeNodeView[]
}

/** Kotlin `PersistentGraphOperations.DEFAULT_GRAPH_VERSION`。 */
export const DEFAULT_GRAPH_VERSION = 1

/**
 * 把「已按 `sort` / `id` 排好的节点行」和 `contains` 边投影成树。
 *
 * 节点行的顺序即 Kotlin `queryNodes()` 的 `sortedNodes()` 结果（`ORDER BY sort, id`）；
 * 这里在**每个节点的子节点**与**根列表**上再排一次，是为了让「边出现顺序」不影响输出 ——
 * 这与 Kotlin 在 `buildNode` 里对 `children` 调用 `sortedNodes()` 是同一件事。
 *
 * @param edges 边列表；调用方应已按「两端都属于本次节点集合」在 SQL 里收窄
 *   （Kotlin `queryRelations` 的 `fromNodeId / toNodeId valueIn nodeIds`）。
 *   这里仍按 `byId` 再过滤一遍 —— 多一道判据，代价是 O(边数)。
 * @param options.namespace 只让该命名空间的节点参与投影（Kotlin `queryNodes(namespace)`）；
 *   缺省 = 不过滤。**必须先筛节点再建图**：先建图再筛会把「父在别的命名空间」的子节点
 *   连着子树一起删掉，而 Kotlin 里那些子节点会因为边消失各自成为根。
 * @param options.nodeTypeFlow 类型流（`?nodeTypeFlow=A,B`）；空数组 = 完整树。
 */
export function projectCategoryTree(
  rows: readonly CategoryNodeRow[],
  edges: readonly CategoryEdgeRow[],
  options: { readonly namespace?: string; readonly nodeTypeFlow?: readonly string[] } = {},
): CategoryTreeNodeView[] {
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
export function filterCategoryTree(
  tree: readonly CategoryTreeNodeView[],
  keyword: string | null | undefined,
): CategoryTreeNodeView[] {
  const normalized = keyword?.trim()
  if (normalized === undefined || normalized.length === 0) return [...tree]
  const needle = normalized.toLowerCase()
  const keep = (node: CategoryTreeNodeView): CategoryTreeNodeView | undefined => {
    const children = node.children
      .map(keep)
      .filter((child): child is CategoryTreeNodeView => child !== undefined)
    const matches = (node.name ?? '').toLowerCase().includes(needle)
    if (!matches && children.length === 0) return undefined
    return { ...node, children }
  }
  return tree
    .map(keep)
    .filter((node): node is CategoryTreeNodeView => node !== undefined)
}

// ------------------------------------------------------------------ 图

interface Graph {
  /** 去重后的节点（同 id 以最后一条为内容，顺序按首次出现）。 */
  readonly byId: ReadonlyMap<string, CategoryNodeRow>
  /** 父 id → 子 id 列表（同一条边重复登记只算一次）。 */
  readonly childrenOf: ReadonlyMap<string, readonly string[]>
}

function buildGraph(
  rows: readonly CategoryNodeRow[],
  edges: readonly CategoryEdgeRow[],
): Graph {
  const byId = new Map<string, CategoryNodeRow>()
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

function resolvedGraphVersion(edges: readonly CategoryEdgeRow[]): number {
  let max: number | undefined
  for (const edge of edges) {
    const version = edge.graphVersion ?? DEFAULT_GRAPH_VERSION
    if (max === undefined || version > max) max = version
  }
  return max ?? DEFAULT_GRAPH_VERSION
}

/** Kotlin `sortedNodes()`：`sort` 缺省视为 `Int.MAX_VALUE`，再按 `id` 升序。 */
function orderIds(ids: readonly string[], byId: ReadonlyMap<string, CategoryNodeRow>): string[] {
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
  byId: ReadonlyMap<string, CategoryNodeRow>,
  childrenOf: ReadonlyMap<string, readonly string[]>,
  rows: readonly CategoryNodeRow[],
): CategoryTreeNodeView[] {
  const incoming = new Set<string>()
  for (const children of childrenOf.values()) {
    for (const child of children) incoming.add(child)
  }

  const build = (id: string, path: ReadonlySet<string>): CategoryTreeNodeView => {
    const nextPath = new Set(path)
    nextPath.add(id)
    const kids = orderIds(childrenOf.get(id) ?? [], byId)
      .filter((child) => !nextPath.has(child))
      .map((child) => build(child, nextPath))
    return { ...nodeViewOf(byId.get(id)!), children: kids }
  }

  // 入参顺序即 SQL 的 `ORDER BY sort, id`；这里仍用 `orderIds` 兜一次底，
  // 让「边出现顺序」与「行出现顺序」都不影响结果。
  const ordered = orderIds([...byId.keys()], byId)
  const degreeOrdered = orderIds(
    [...new Set(rows.map((row) => row.id))].filter((id) => !incoming.has(id)),
    byId,
  )

  const roots: CategoryTreeNodeView[] = []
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
 * `flow = [A, A]` → 根是 A，但「被另一个 A 引用」的 A 不算根（否则同一个节点会在
 * 自己的父节点下面又出现一次）。
 */
function typedTree(
  byId: ReadonlyMap<string, CategoryNodeRow>,
  childrenOf: ReadonlyMap<string, readonly string[]>,
  flow: readonly string[],
): CategoryTreeNodeView[] {
  const rootType = flow[0]!
  const build = (id: string, index: number, path: ReadonlySet<string>): CategoryTreeNodeView => {
    const node = byId.get(id)!
    if (index === flow.length - 1) return { ...nodeViewOf(node), children: [] }
    const nextType = flow[index + 1]!
    const nextPath = new Set(path)
    nextPath.add(id)
    const kids = orderIds(childrenOf.get(id) ?? [], byId)
      .filter((child) => byId.get(child)?.nodeType === nextType)
      .filter((child) => !nextPath.has(child))
      .map((child) => build(child, index + 1, nextPath))
    return { ...nodeViewOf(node), children: kids }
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

function nodeViewOf(row: CategoryNodeRow): Omit<CategoryTreeNodeView, 'children'> {
  return {
    id: row.id,
    ...(row.name === undefined ? {} : { name: row.name }),
    ...(row.namespace === undefined ? {} : { namespace: row.namespace }),
    ...(row.nodeType === undefined ? {} : { nodeType: row.nodeType }),
    ...(row.sort === undefined ? {} : { sort: row.sort }),
  }
}

function collectIds(node: CategoryTreeNodeView, target: Set<string>): void {
  target.add(node.id)
  for (const child of node.children) collectIds(child, target)
}

/**
 * `id` 是十进制字符串（19 位雪花号），不能转 `number` 比较。
 *
 * 同符号时比较「位数 → 字典序」等价于比较数值；负数单独排在正数之前。
 * 迁移里确实有负 id（`V20260826_091590` 用负数补关系边），所以这条不是理论分支。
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
