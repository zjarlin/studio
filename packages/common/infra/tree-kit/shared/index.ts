/**
 * 树数据结构与树组件字段映射的最小语义集合。
 *
 * 这里**只放与业务无关的树能力**：平铺列表 ↔ 树、遍历、查找、过滤、映射、按 id 摘子树，
 * 以及 `el-tree` / `el-cascader` 的默认字段映射与后台树数据的便利模型（`TreeNode`）。
 * 它不认识菜单、部门、租户、权限，也不做任何 I/O：Node、Bun、浏览器三边都能直接 import。
 *
 * 设计约束（改之前先读）：
 *
 * 1. **不修改入参**。历史实现（`ui-kit/utils/tree.ts` 的 `handleTree`）直接给入参对象挂
 *    `children`，同一份数据调两次就把上一轮的子节点带进下一轮。这里一律先浅拷贝再建树。
 * 2. **叶子不挂空 `children`**。`children: []` 会被部分表格/树组件判成「有子节点」并画出
 *    展开箭头，因此只在真的有子节点时才写这个字段。
 * 3. **不丢数据**。父节点缺失、指向自己、成环、id 重复的条目都作为独立根节点保留，
 *    而不是从结果里静默消失——树少一层比多一条难查得多。
 * 4. **禁止 `export *`**：后续若引入其它半边，其顶层 `name` / `inject` 会被同名导出顶掉。
 */

/** 树节点的字段约定：哪一列是 id、哪一列指向父节点、子节点挂在哪个键上。 */
export interface TreeFields {
  /** 节点主键字段名，默认 `id`。 */
  id: string
  /** 父节点字段名，默认 `parentId`（与后端 `parent_id` 的驼峰一致）。 */
  parentId: string
  /** 子节点字段名，默认 `children`。 */
  children: string
}

/**
 * 后台树数据的结构骨架：`id` / `name` / `parentId?` / `meta?` / `children?`。
 *
 * 不要直接用它——用下面的 {@link TreeNode}。单独导出只是为了让交叉类型能自引用：
 * `TreeNode<F>` 需要把「带业务字段的自己」塞进 `children`。
 *
 * `name` 必须在骨架里，不能搬进 `meta`：`el-tree` 的 `:props.label` 只做**单层**取值
 * （`data[config]`，见 element-plus `tree/src/model/node.mjs` 的 `getPropertyFromData`），
 * 传 `'meta.name'` 拿到的是 `undefined`，整棵树立马没有标签。
 */
export interface TreeNodeShape<T = unknown, M = unknown> {
  /** 节点主键。后端 BIGINT 可能超过 `Number.MAX_SAFE_INTEGER`，也可能序列化成字符串。 */
  id: number | string
  /** 显示文本：`defaultTreeProps.label` 指向的就是它（见上方说明，不能进 `meta`）。 */
  name: string
  /** 父节点 id。根节点是 `null` / 缺省；历史数据里的 `0` 由调用方按业务约定归一。 */
  parentId?: number | string | null
  /** 树组件不看的业务列。也可以不用它，直接把业务字段平铺进来（见 {@link TreeNode} 的 `F`）。 */
  meta?: M
  /** 子节点，元素类型是 `T`——由 {@link TreeNode} 传成「带业务字段的自己」。 */
  children?: T[]
}

/**
 * 后台树节点：结构骨架 + **任意数量的业务字段平铺在节点根上**。
 *
 * ```ts
 * // 1) 不带业务字段：现成的平铺行（id / name / parentId）直接就是 TreeNode
 * const tree: TreeNode[] = listToTree(rows)
 *
 * // 2) 业务字段平铺：`F` 里的字段直接长在节点根上，子节点同样带它们
 * interface DeptExtra { status: number; sort: number; leaderUserId?: number }
 * type DeptTreeNode = TreeNode<DeptExtra>
 * const depts: DeptTreeNode[] = listToTree(deptRows)
 * depts[0]?.status        // number
 * depts[0]?.children?.[0]?.sort   // 子节点也有，不是 any
 * ```
 *
 * 为什么是交叉类型而不是 `[key: string]: any`：索引签名虽然也「接受任意字段」，
 * 但会把每个属性都变成 `any` —— 拼错字段名（`statuss`）、子节点漏字段、把
 * `children` 覆盖成字符串，全都静默通过，类型检查等于关掉。`F` 由调用方给出，
 * 字段数量不限、每个字段都有真实类型，拼错会报 `TS2551`。
 *
 * 与 `meta` 的分工：**平铺适合「这一棵树自己的字段」**（部门的状态、排序），
 * **`meta` 适合「不想弄脏节点根」的聚合块**（接口返回的一整行原样带上）。
 * 两者可以并用：`TreeNode<DeptExtra, { raw: DeptVO }>`。
 *
 * **它不是本包算法的契约**。`listToTree` / `withoutSubtree` / `findNode` 等只认
 * {@link TreeFields} 里的三个键：传 `{ pid, upId, kids }` 的裸对象照样能用，不必先转成
 * 这个类型。泛型也**不做形状转换**——`{ key, title }` 那种树要靠
 * `treeMap(tree, { conversion })` 换过来，类型约束替代不了那次映射。
 */
export type TreeNode<F extends object = object, M = unknown> = TreeNodeShape<
  TreeNode<F, M>,
  M
> &
  F

const DEFAULT_FIELDS: TreeFields = {
  id: 'id',
  parentId: 'parentId',
  children: 'children'
}

type UnknownRecord = Record<string, unknown>

function resolveFields(fields: Partial<TreeFields> = {}): TreeFields {
  return {
    id: fields.id ?? DEFAULT_FIELDS.id,
    parentId: fields.parentId ?? DEFAULT_FIELDS.parentId,
    children: fields.children ?? DEFAULT_FIELDS.children
  }
}

function fieldOf(node: unknown, key: string): unknown {
  return (node as UnknownRecord)[key]
}

function withoutChildren<T extends object>(node: T, childrenKey: string): T {
  const copy: UnknownRecord = { ...(node as UnknownRecord) }
  delete copy[childrenKey]
  return copy as T
}

/**
 * `el-tree` / `el-cascader` 的默认字段映射：主键是 `id`、显示文本是 `name`。
 *
 * 只描述「树数据怎么喂给组件」，不绑定任何业务字段语义；宿主命名不同就自己写一份等价对象
 * 传 `:props`，不要为了个别页面改这里的默认值。
 */
export const defaultTreeProps = {
  children: 'children',
  label: 'name',
  value: 'id',
  isLeaf: 'leaf',
  /** 级联选择器用：选中时只回传末级节点的值，不返回整条路径。 */
  emitPath: false
}

/**
 * 平铺列表转树形结构。
 *
 * - 顺序稳定：同级节点保持入参里的相对顺序，根节点同样按入参顺序排列。
 * - 父节点缺失（`parentId` 指向不在列表里的记录）、指向自己、成环、id 重复的早期条目，
 *   都作为独立根节点返回，保证「入参有几条，结果里就能数出几条」。
 * - 入参自带的 `children` 会被丢弃并重建：平铺列表的层级只由 `parentId` 决定，沿用旧值会把
 *   上一轮建好的子树混进这一轮。
 *
 * @param list 平铺列表，元素必须是对象
 * @param fields 字段映射；默认 `{ id: 'id', parentId: 'parentId', children: 'children' }`
 * @returns 节点数组；每个节点都是入参元素的浅拷贝，入参不受影响
 */
export function listToTree<T extends object>(
  list: readonly T[],
  fields: Partial<TreeFields> = {}
): T[] {
  const { id: idKey, parentId: parentIdKey, children: childrenKey } = resolveFields(fields)
  const nodes = list.map((item) => withoutChildren(item, childrenKey))

  // id 重复时以最后一次出现的为准（Map 覆盖语义）；更早的同 id 条目不做别人的子节点，
  // 直接当根节点保留，避免这类脏数据整条消失。
  const canonical = new Map<unknown, T>()
  for (const node of nodes) {
    canonical.set(fieldOf(node, idKey), node)
  }

  const childrenOf = new Map<T, T[]>()
  const roots: T[] = []
  for (const node of nodes) {
    if (canonical.get(fieldOf(node, idKey)) !== node) {
      roots.push(node)
      continue
    }
    const parent = canonical.get(fieldOf(node, parentIdKey))
    if (!parent || parent === node) {
      roots.push(node)
      continue
    }
    const siblings = childrenOf.get(parent)
    if (siblings) {
      siblings.push(node)
    } else {
      childrenOf.set(parent, [node])
    }
  }

  const attach = (node: T, ancestors: ReadonlySet<T>): void => {
    const kids = childrenOf.get(node)
    if (!kids || kids.length === 0) {
      return
    }
    // 环（a → b → a）：已经在祖先链上的节点不再挂进来，否则得到的是自引用的对象图。
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(node)
    const attached = kids.filter((kid) => !nextAncestors.has(kid))
    if (attached.length === 0) {
      return
    }
    ;(node as UnknownRecord)[childrenKey] = attached
    for (const kid of attached) {
      attach(kid, nextAncestors)
    }
  }

  for (const root of roots) {
    attach(root, new Set())
  }

  // 整圈成环的节点没有任何可达根：补成根节点（并接回它自己的子树），绝不静默丢弃。
  for (const node of nodes) {
    if (isReachable(node, roots, childrenKey)) {
      continue
    }
    roots.push(node)
    attach(node, new Set())
  }

  return roots
}

/** 节点能否从 `roots` 出发沿 `children` 走到（用于识别成环、没有任何入口的节点）。 */
function isReachable(node: unknown, roots: readonly unknown[], childrenKey: string): boolean {
  const seen = new Set<unknown>()
  const stack: unknown[] = [...roots]
  while (stack.length > 0) {
    const current = stack.pop()
    if (current === node) {
      return true
    }
    if (current === null || typeof current !== 'object' || seen.has(current)) {
      continue
    }
    seen.add(current)
    const kids = (current as UnknownRecord)[childrenKey]
    if (Array.isArray(kids)) {
      stack.push(...kids)
    }
  }
  return false
}

/**
 * 树形结构摊平成列表（`listToTree` 的逆向操作），层序输出：父节点总在子节点之前。
 *
 * 结果里的节点不再带子节点字段，因此 `treeToList(listToTree(list))` 等于「去掉 `children`
 * 的入参」。节点本身不修改，返回的是副本。
 */
export function treeToList<T extends object>(
  tree: readonly T[],
  fields: Partial<TreeFields> = {}
): T[] {
  const { children: childrenKey } = resolveFields(fields)
  const queue: T[] = [...tree]
  const result: T[] = []
  for (let index = 0; index < queue.length; index += 1) {
    const node = queue[index] as T
    const kids = fieldOf(node, childrenKey)
    result.push(withoutChildren(node, childrenKey))
    if (Array.isArray(kids)) {
      queue.push(...(kids as T[]))
    }
  }
  return result
}

/** 遍历时给节点的上下文：它挂在哪、在第几层。 */
export interface TreeVisitContext<T> {
  /** 直接父节点；根节点是 `undefined`。 */
  parent: T | undefined
  /** 层深，根节点是 `0`。 */
  depth: number
}

/**
 * 深度优先遍历，先父后子，同级按入参顺序。
 *
 * 回调返回 `true` 时提前结束整棵树的遍历（用于「找到一个就停」）；返回其它值表示继续。
 * 遍历不修改节点，也不支持用返回值替换节点——要换形状请用 `treeMap`。
 *
 * 第二个参数带 `parent` / `depth`：扁平化、回填父级、按层级缩进这类操作都需要上下文，
 * 而 `treeMap` 的 `conversion` 只拿到节点本身。调用方不需要上下文时直接省略即可。
 */
export function eachTree<T extends object>(
  tree: readonly T[],
  visit: (node: T, context: TreeVisitContext<T>) => boolean | void,
  fields: Partial<TreeFields> = {}
): void {
  const { children: childrenKey } = resolveFields(fields)
  // 栈里带上父节点与层深，避免为了拿上下文再回头建一张「子 → 父」表。
  const stack: { node: T; parent: T | undefined; depth: number }[] = [...tree]
    .reverse()
    .map((node) => ({ node, parent: undefined, depth: 0 }))
  while (stack.length > 0) {
    const { node, parent, depth } = stack.pop() as { node: T; parent: T | undefined; depth: number }
    if (visit(node, { parent, depth }) === true) {
      return
    }
    const kids = fieldOf(node, childrenKey)
    if (Array.isArray(kids) && kids.length > 0) {
      stack.push(...([...(kids as T[])].reverse()).map((kid) => ({ node: kid, parent: node, depth: depth + 1 })))
    }
  }
}

/**
 * 找到第一个满足条件的节点（深度优先，先父后子）。
 *
 * 找不到返回 `undefined`（不返回 `null`：调用方用 `?.` / `??` 更直观，也不必区分两种空值）。
 */
export function findNode<T extends object>(
  tree: readonly T[],
  predicate: (node: T) => boolean,
  fields: Partial<TreeFields> = {}
): T | undefined {
  let hit: T | undefined
  eachTree(
    tree,
    (node) => {
      if (predicate(node)) {
        hit = node
        return true
      }
      return false
    },
    fields
  )
  return hit
}

/** 找到所有满足条件的节点（深度优先，先父后子），顺序与 `eachTree` 一致。 */
export function findNodeAll<T extends object>(
  tree: readonly T[],
  predicate: (node: T) => boolean,
  fields: Partial<TreeFields> = {}
): T[] {
  const hits: T[] = []
  eachTree(
    tree,
    (node) => {
      if (predicate(node)) {
        hits.push(node)
      }
      return false
    },
    fields
  )
  return hits
}

/**
 * 找到第一个满足条件的节点，并返回从根到它的路径（含首尾）。
 *
 * 找不到返回 `undefined`。路径里是原节点引用，调用方可以直接拿来渲染面包屑。
 */
export function findPath<T extends object>(
  tree: readonly T[],
  predicate: (node: T) => boolean,
  fields: Partial<TreeFields> = {}
): T[] | undefined {
  const { children: childrenKey } = resolveFields(fields)
  const path: T[] = []
  const walk = (nodes: readonly T[]): boolean => {
    for (const node of nodes) {
      path.push(node)
      if (predicate(node)) {
        return true
      }
      const kids = fieldOf(node, childrenKey)
      if (Array.isArray(kids) && kids.length > 0 && walk(kids as T[])) {
        return true
      }
      path.pop()
    }
    return false
  }
  return walk(tree) ? [...path] : undefined
}

/**
 * 找到所有满足条件的节点，返回「一条路径一个数组」的集合（深度优先，先父后子）。
 *
 * 命中节点的子树仍会继续搜索，所以父与子同时命中时两条路径都会出现。
 */
export function findPathAll<T extends object>(
  tree: readonly T[],
  predicate: (node: T) => boolean,
  fields: Partial<TreeFields> = {}
): T[][] {
  const { children: childrenKey } = resolveFields(fields)
  const paths: T[][] = []
  const path: T[] = []
  const walk = (nodes: readonly T[]): void => {
    for (const node of nodes) {
      path.push(node)
      if (predicate(node)) {
        paths.push([...path])
      }
      const kids = fieldOf(node, childrenKey)
      if (Array.isArray(kids) && kids.length > 0) {
        walk(kids as T[])
      }
      path.pop()
    }
  }
  walk(tree)
  return paths
}

/**
 * 生成只保留命中节点及其祖先的新树。
 *
 * 判定口径是**自底向上**：节点自身命中 `keep`，或者它过滤后还有子节点，就保留。
 * 命中节点的子节点仍然逐个判定（不会因为父节点命中就整支保留），否则「父节点有 field、
 * 子节点没有」这种表头会被整支带出来。想保留整支就别用本函数，直接取 `findPath` 的结果。
 *
 * `keep` 拿到的是副本：子节点字段已经是过滤后的形状，改副本不会影响入参。
 * 返回新树；入参节点不修改。
 */
export function filterTree<T extends object>(
  tree: readonly T[],
  keep: (node: T) => boolean,
  fields: Partial<TreeFields> = {}
): T[] {
  const { children: childrenKey } = resolveFields(fields)
  const walk = (nodes: readonly T[]): T[] => {
    const kept: T[] = []
    for (const node of nodes) {
      const kids = fieldOf(node, childrenKey)
      const nextKids = Array.isArray(kids) ? walk(kids as T[]) : []
      const copy: UnknownRecord = { ...(node as UnknownRecord) }
      if (nextKids.length > 0) {
        copy[childrenKey] = nextKids
      } else {
        delete copy[childrenKey]
      }
      if (keep(copy as T) || nextKids.length > 0) {
        kept.push(copy as T)
      }
    }
    return kept
  }
  return walk(tree)
}

/**
 * 树映射：`conversion` 决定每个节点输出什么，子节点递归映射后挂到同名字段上。
 *
 * `children` 同时是**读取**与**写回**的子节点字段（默认 `children`），源树与结果树必须用同一个键；
 * 要换键就先摊平再重建，不要指望这一个参数同时扮演两个角色。
 * `conversion` 返回 `undefined` 的节点连同整棵子树一起丢弃（用于「这一层不参与输出」）；
 * 返回对象时先展开它、再挂真实子节点，所以返回结果里的同名子字段会被子节点覆盖。
 */
export function treeMap<T extends object, R extends object>(
  tree: readonly T[],
  options: { conversion: (node: T) => R | undefined; children?: string }
): R[] {
  const childrenKey = options.children ?? DEFAULT_FIELDS.children
  const each = (node: T): R | undefined => {
    const converted = options.conversion(node)
    if (converted === undefined) {
      return undefined
    }
    const kids = fieldOf(node, childrenKey)
    if (!Array.isArray(kids) || kids.length === 0) {
      return { ...converted }
    }
    const mapped: R[] = []
    for (const kid of kids as T[]) {
      const item = each(kid)
      if (item !== undefined) {
        mapped.push(item)
      }
    }
    // 子节点全被丢弃时不挂空数组：空 `children` 会被树/表格判成「有子节点」。
    return mapped.length > 0 ? { ...converted, [childrenKey]: mapped } : { ...converted }
  }

  const result: R[] = []
  for (const node of tree) {
    const item = each(node)
    if (item !== undefined) {
      result.push(item)
    }
  }
  return result
}

/**
 * 从树里摘掉指定节点及其整棵子树（按 id 匹配，数字与字符串混用也能对上）。
 *
 * 编辑树节点时用它把「自己」从候选上级里排掉，避免提交后才被后端判成环。
 * `id` 为 `null` / `undefined`（新建场景）时原样返回入参，不做无意义的深拷贝。
 */
export function withoutSubtree<T extends object>(
  tree: readonly T[],
  id: number | string | null | undefined,
  fields: Partial<TreeFields> = {}
): T[] {
  if (id === null || id === undefined) {
    return tree as T[]
  }
  const { id: idKey, children: childrenKey } = resolveFields(fields)
  const target = String(id)
  const walk = (nodes: readonly T[]): T[] => {
    const kept: T[] = []
    for (const node of nodes) {
      if (String(fieldOf(node, idKey)) === target) {
        continue
      }
      const kids = fieldOf(node, childrenKey)
      if (!Array.isArray(kids)) {
        kept.push(node)
        continue
      }
      const nextKids = walk(kids as T[])
      const copy: UnknownRecord = { ...(node as UnknownRecord) }
      if (nextKids.length > 0) {
        copy[childrenKey] = nextKids
      } else {
        delete copy[childrenKey]
      }
      kept.push(copy as T)
    }
    return kept
  }
  return walk(tree)
}

/**
 * 某个节点的**直接**父节点 id（不是路径，是它上面那一层）。
 *
 * `findPath` 也能做到（取倒数第二个），但它要构造整条路径数组、且命中后还要回溯；
 * 「编辑表单回填上级」这种每开一次表单调一次的用法只需要一层，所以单列一个函数。
 * 命中根节点时返回 `undefined`——根没有上级，与「找不到该节点」共用同一种空值：
 * 两者在调用方那里的处理相同（不回填 / 不剔除）。
 *
 * 比较一律走 `String()`：菜单主键是 BIGINT，真库里既有负值也有 `9000000000021`，
 * 而前端拿到的 id 有时是 number、有时是 string，严格相等会让一半场景静默找不到。
 */
export function findParentId<T extends object>(
  tree: readonly T[],
  id: number | string,
  fields: Partial<TreeFields> = {}
): unknown {
  const { id: idKey, children: childrenKey } = resolveFields(fields)
  const target = String(id)
  const walk = (nodes: readonly T[], parent: unknown): { found: true; parent: unknown } | undefined => {
    for (const node of nodes) {
      const nodeId = fieldOf(node, idKey)
      if (String(nodeId) === target) {
        return { found: true, parent }
      }
      const kids = fieldOf(node, childrenKey)
      if (!Array.isArray(kids)) {
        continue
      }
      const hit = walk(kids as T[], nodeId)
      if (hit !== undefined) {
        return hit
      }
    }
    return undefined
  }
  const hit = walk(tree, undefined)
  return hit?.parent
}

/**
 * 按 id 摘掉一个节点，**其余节点保持原引用**。
 *
 * 与 `withoutSubtree` 的区别是「要不要重造整棵树」：那个函数为了清掉空 `children`
 * 会给每个节点都做一次浅拷贝，适合「拿结果去渲染」；这个只在真正要改的路径上复制，
 * 没被摘到的兄弟节点连引用都不换。用途是让 `computed` / `watch` 的依赖比较不做无用功
 * ——尤其是「上级选择器」这种每敲一个字就重算一次的场景。
 *
 * `children` 被摘空时同样删掉这个键，理由与 `filterTree` 一致：空数组会被树/表格组件
 * 判成「有子节点」并画出展开箭头。
 *
 * 找不到该 id 时返回入参本身（同一个引用），调用方不必分辨「没找到」与「摘完没变」。
 */
export function removeNode<T extends object>(
  tree: readonly T[],
  id: number | string | null | undefined,
  fields: Partial<TreeFields> = {}
): T[] {
  if (id === null || id === undefined) {
    return tree as T[]
  }
  const { id: idKey, children: childrenKey } = resolveFields(fields)
  const target = String(id)
  let changed = false
  const walk = (nodes: readonly T[]): T[] => {
    const kept: T[] = []
    for (const node of nodes) {
      if (String(fieldOf(node, idKey)) === target) {
        changed = true
        continue
      }
      const kids = fieldOf(node, childrenKey)
      if (!Array.isArray(kids)) {
        kept.push(node)
        continue
      }
      const nextKids = walk(kids as T[])
      if (nextKids === kids) {
        kept.push(node)
        continue
      }
      changed = true
      const copy: UnknownRecord = { ...(node as UnknownRecord) }
      if (nextKids.length > 0) {
        copy[childrenKey] = nextKids
      } else {
        delete copy[childrenKey]
      }
      kept.push(copy as T)
    }
    return kept.length === nodes.length && nodes.every((node, index) => node === kept[index])
      ? (nodes as T[])
      : kept
  }
  const result = walk(tree)
  return changed ? result : (tree as T[])
}

/**
 * 去掉「从任何根都走不到」的节点：整个互指环，以及挂在环上的那些行。
 *
 * 这是 `listToTree` 的**可选**前置步骤，不是它的默认行为——两者的取舍正好相反：
 *
 * | | 成环 / 挂在环上的节点 |
 * | --- | --- |
 * | `listToTree` | 补成根节点，「绝不静默丢弃」 |
 * | `dropUnreachable` | 整组丢弃，与 Kotlin 后端 `filter { parentId == 0 \|\| ids.contains(parentId) }` 一致 |
 *
 * 为什么需要它：后端的菜单/部门/地区三棵树都对齐 Kotlin 的那条 filter，环上的节点
 * **整组消失**是有意为之（`dept-hierarchy.test.ts` 把「消失」固定成契约）。若直接用
 * `listToTree`，环会被提升成根，前端就会看到线上不存在的节点。
 *
 * 判据要区分两件长得很像的事，它们的待遇相反：
 *
 * - **孤儿**（`parentId` 指向一条已被物理删除的行）→ **留下并升为根**。它连同整棵子树
 *   都要出现在选择器里，否则用户看到的是「少了一条」。
 * - **环**（`1 → 2 → 1`，谁都不指向根）→ **整组丢弃**。
 *
 * 所以要真按 `parentId` 往上爬到根：能爬到就留下，爬不到（撞回自己、构成环）就排除。
 * 判环靠 `seen`，不是靠遍历次数上限：`parentId` 没有外键约束，历史数据里的环长度不确定，
 * 靠上限既可能误杀长链、也可能被长环拖慢。
 *
 * 与 `listToTree` 一样不改入参；返回的是原节点引用组成的子集（不复制）。
 */
export function dropUnreachable<T extends object>(
  rows: readonly T[],
  fields: Partial<TreeFields> = {}
): T[] {
  const { id: idKey, parentId: parentIdKey } = resolveFields(fields)
  const byId = new Map<string, T>()
  for (const row of rows) byId.set(String(fieldOf(row, idKey)), row)

  /** 每行「能否爬到根」的结论；同一条链上的节点共用（避免重复爬）。 */
  const verdict = new Map<string, boolean>()
  const reachesRoot = (start: T): boolean => {
    const chain: string[] = []
    const seen = new Set<string>()
    let current: T | undefined = start
    while (current !== undefined) {
      const key = String(fieldOf(current, idKey))
      const known = verdict.get(key)
      if (known !== undefined) {
        for (const id of chain) verdict.set(id, known)
        return known
      }
      if (seen.has(key)) {
        // 绕回自己：环，且没有出口。
        for (const id of chain) verdict.set(id, false)
        return false
      }
      seen.add(key)
      chain.push(key)
      const parentId = fieldOf(current, parentIdKey)
      // 根：没有父级，或父级是历史写法 `0`。
      if (parentId === null || parentId === undefined || parentId === '0') {
        for (const id of chain) verdict.set(id, true)
        return true
      }
      const parent = byId.get(String(parentId))
      if (parent === undefined) {
        // 孤儿：父级不在集合里，当作根，自身可达。
        for (const id of chain) verdict.set(id, true)
        return true
      }
      current = parent
    }
    for (const id of chain) verdict.set(id, false)
    return false
  }
  return rows.filter((row) => reachesRoot(row))
}
