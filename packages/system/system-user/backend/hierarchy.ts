/**
 * 菜单树的纯逻辑。
 *
 * 逐条对齐 Kotlin `MenuHierarchy.kt`（109 行）。这一半不碰数据库，全部输入都是
 * 已经按 `sort ASC, id ASC` 排好的完整菜单列表 —— 排序在 SQL 里做，
 * 这里只负责分组、剪枝、成环校验。
 *
 * 与 `catalog.ts` 的分工：那个文件是「声明 → 菜单行」的物化，这个是
 * 「菜单行 → 树/面包屑」的读取与父子关系校验。两者都会算 `parentId`，
 * 但判据不同（物化看 `parentMetaId`，这里看 `parent_id`），不要合并。
 *
 * **编号一律是十进制字符串。** 菜单主键是 BIGINT，真库里既有负的
 * `-277030977315324`，也有 `9000000000021`。`Number` 在 2^53 以上丢精度，
 * `el-tree` 的 `node-key` 拿它做等值比较，丢精度会表现为「点一个节点、
 * 另一个跟着展开」。JVM 也把 `id` 序列化成字符串。
 */

import { platformError } from '@zjarlin/platform-http/shared'
import { dropUnreachable, filterTree, listToTree, treeMap } from '@zjarlin/tree-kit/shared'

/** `common_status` 字典里「开启」的取值。与 `UserConstants.ENABLED_STATUS` 一致。 */
export const ENABLED_STATUS = 1

/** `/system/menu/list` 的状态条件只认 0 / 1，其余是 400 `状态只能是 0 或 1`。 */
export function assertMenuStatus(status: number): void {
  if (status !== 0 && status !== 1) {
    throw platformError('validation', '状态只能是 0 或 1')
  }
}

/** 树操作需要的最小列集合。 */
export interface MenuHierarchyRow {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  readonly status: number
}

/**
 * 带 `children` 的节点。
 *
 * 用交叉类型而不是 `extends MenuHierarchyRow`：`tree` / `breadcrumb` 传进来的是
 * 已经补好 `createTime` / `status_dictText` 的完整视图，返回类型必须把
 * `T` 的其余字段一起带出去 —— `extends` 会把它缩窄回四个字段，
 * 调用方就得再断言一次「其实是完整视图」。
 */
export type MenuHierarchyNode<T extends MenuHierarchyRow> = T & {
  readonly children: readonly MenuHierarchyNode<T>[]
}

/** `parentId == null || parentId == '0'` 视为「挂到根」。 */
function isRootParent(parentId: string | null): boolean {
  return parentId === null || parentId === '0'
}

/**
 * 把扁平菜单列表变成树。
 *
 * 三个与直觉不同的点，逐条来自 Kotlin：
 *
 * 1. **根判定是 `parentId == null || parentId == '0' || parentId 不在表里`**。
 *    最后一条是关键：`parent_id` 指向一条已被物理删除的菜单时，这行仍然要出现在
 *    顶层，否则它连同整棵子树一起从侧栏消失 —— 用户看到的是「菜单少了」，
 *    而不是「有个孤儿节点」。
 * 2. **`keyword` 是剪枝而不是过滤**：命中的节点保留，它的祖先也保留（靠 `children`
 *    为空且自身不命中来判断），但**不**把祖先的其它子树带进来。所以搜「基础」
 *    只会留下「基础设施 → 接口文档」这一条链，不会把「基础设施」下面 20 个同级菜单
 *    一起返回。
 * 3. **`keyword` 只比 `name`**，大小写不敏感。不比 `path` / `component` / `permission`。
 */
export function buildMenuTree<T extends MenuHierarchyRow>(
  menus: readonly T[],
  keyword: string | null = null,
): readonly MenuHierarchyNode<T>[] {
  // 分组、剪枝、补空 children 三段都在 tree-kit 里，这里只留本模块的两条业务口径：
  //
  // 1. **`parentId = '0'` 是「挂到根」**，不是「去找 0 号节点」。tree-kit 不认这个约定
  //    （它不绑业务语义），所以先把 `'0'` 归一成 `null` 再建树。
  // 2. **叶子必须带 `children: []`**。这是 Kotlin 的线格式：`MenuTreeNode` 的 `children`
  //    是空集合而非缺键，前端 `children.length === 0` 判叶子。tree-kit 刻意不写空数组
  //    （空数组会被部分树组件判成「有子节点」），所以由 `treeMap` 在出口补上。
  // 归一化只是给 tree-kit 看的中间态：它不认「`'0'` 等于无父级」这条业务约定。
  // `parentId` 本身是线格式的一部分，建完树要贴回原值（见下面的 `conversion`）。
  const originalParentId = new Map<string, string | null>()
  const normalized = menus.map((menu) => {
    originalParentId.set(menu.id, menu.parentId)
    return isRootParent(menu.parentId) ? { ...menu, parentId: null } : menu
  })
  // 与部门树同一条 Kotlin 约定：环上的节点整组消失（不是被提升成根）。
  // 见 `@zjarlin/tree-kit` 的 `dropUnreachable` 对「孤儿留下、环消失」的说明。
  const tree = listToTree(dropUnreachable(normalized))
  const needle = keyword === null ? null : keyword.toLowerCase()
  const kept = needle === null
    ? tree
    : filterTree(tree, (menu) => menu.name.toLowerCase().includes(needle))
  return treeMap(kept, {
    conversion: (menu) => ({
      ...menu,
      parentId: originalParentId.get(menu.id) ?? menu.parentId,
      children: [] as MenuHierarchyNode<T>[]
    })
  })
}

/**
 * 从根到 `nodeId` 的路径，`children` 一律清空。
 *
 * Kotlin 用 `visited` 防环：数据里真出现 `1 → 2 → 1` 时，`while` 会无限循环。
 * 这里保留同一层保护（`visited.has` 就停），因为 `parent_id` 没有任何数据库约束
 * 能保证不成环 —— 成环校验只在写路径上做，历史数据不受它约束。
 *
 * 找不到节点时抛 `树节点不存在: <id>`，与 Kotlin `ValidationException` 同文案。
 * `parent_id = 0` 是「挂到根」，不是「去找 0 号节点」，所以到它为止。
 */
export function buildMenuBreadcrumb<T extends MenuHierarchyRow>(
  menus: readonly T[],
  nodeId: string,
): readonly MenuHierarchyNode<T>[] {
  const byId = new Map(menus.map((menu) => [menu.id, menu]))
  const result: MenuHierarchyNode<T>[] = []
  const visited = new Set<string>()
  let current = byId.get(nodeId)
  while (current !== undefined && !visited.has(current.id)) {
    visited.add(current.id)
    result.push({ ...current, children: [] })
    const parentId = current.parentId
    current = isRootParent(parentId) ? undefined : byId.get(parentId as string)
  }
  if (result.length === 0) {
    throw platformError('validation', `树节点不存在: ${nodeId}`)
  }
  return result.reverse()
}

/**
 * 校验把 `nodeId` 挂到 `parentId` 下不会成环。
 *
 * 表单保存上级（CRUD `update`）与 `change-parent` / `move inner` 共用这一份规则 ——
 * Kotlin 的注释写得很明确：「避免只有一条链路拦住环」。TS 侧如果在 `move` 里
 * 自己再写一遍判据，两条链路迟早会对同一个数据给出不同结论。
 *
 * 顺序也是契约：先判 `nodeId` 存在 → `parentId` 是根就直接放行 → 判自指 →
 * 再沿 `parentId` 往上爬找 `nodeId`。换顺序会换文案。
 */
export function validateMenuParentChange(
  menus: readonly MenuHierarchyRow[],
  nodeId: string,
  parentId: string | null,
): void {
  const byId = new Map(menus.map((menu) => [menu.id, menu]))
  if (!byId.has(nodeId)) {
    throw platformError('validation', `树节点不存在: ${nodeId}`)
  }
  if (isRootParent(parentId)) {
    return
  }
  if (nodeId === parentId) {
    throw platformError('validation', '不能设置自己为父节点')
  }
  const direct = byId.get(parentId as string)
  if (direct === undefined) {
    throw platformError('validation', `树节点不存在: ${parentId}`)
  }
  const visited = new Set<string>()
  // 显式 `current !== undefined` 而不是依赖 `while` 的赋值 —— `noUncheckedIndexedAccess`
  // 下 `Map.get` 每次都可能是 `undefined`，靠「上面刚判过」不足以收窄。
  let current: MenuHierarchyRow | undefined = direct
  // `visited.add()` 返回的是 Set 本身（恒真），写进 `while` 条件等于没有防护：
  // 历史数据带环时这里会**死循环**，而它跑在请求线程上 —— 表现为接口挂住、
  // 前端一直转圈。必须显式判 `has` 再 `add`。
  // 这一条是被 `history数据已带成环时也能跳出` 那条用例抓出来的（真红过）。
  while (current !== undefined && !visited.has(current.id)) {
    visited.add(current.id)
    if (current.id === nodeId) {
      throw platformError('validation', '不能设置自己的子节点为父节点')
    }
    const next: string | null = current.parentId
    current = isRootParent(next) ? undefined : byId.get(next as string)
  }
}

/**
 * 「自身与所有祖先都是启用状态」的菜单编号。
 *
 * 不是「自身 `status == 1`」——`simple-list` 要用这份集合做 `IN` 过滤，若只判自身，
 * 一个启用但有停用父级的菜单会出现在选择器里，用户选中后却因为父级停用而
 * 在侧栏看不见它。Kotlin `hasEnabledAncestors` 逐级往上检查，遇到 `parent_id = 0`
 * 就停止（不把 `0` 当节点去查表）。
 */
export function enabledMenuIds(menus: readonly MenuHierarchyRow[]): readonly string[] {
  const byId = new Map(menus.map((menu) => [menu.id, menu]))
  return menus
    .filter((menu) => hasEnabledAncestors(menu, byId))
    .map((menu) => menu.id)
}

function hasEnabledAncestors(
  menu: MenuHierarchyRow,
  byId: ReadonlyMap<string, MenuHierarchyRow>,
): boolean {
  const visited = new Set<string>()
  let current: MenuHierarchyRow | undefined = menu
  // 同 `validateMenuParentChange`：`visited.add()` 恒真，不能当循环条件用。
  while (current !== undefined && !visited.has(current.id)) {
    visited.add(current.id)
    if (current.status !== ENABLED_STATUS) {
      return false
    }
    const parentId: string | null = current.parentId
    current = isRootParent(parentId) ? undefined : byId.get(parentId as string)
  }
  // 成环时 `current` 停在重复节点上 → 不是「链完整」，按禁用处理（与 Kotlin 同）。
  return current === undefined
}


/**
 * 同级重排：`move` 的 `before` / `after` 两支。
 *
 * 与 `validateMenuParentChange` 的分工：那个判「能不能挂过去」，这个判「挂过去之后
 * 同一层怎么排」。`move inner` 走前者、`before`/`after` 走后者。
 *
 * ## 算法（四个易错点，逐条来自 182 实测）
 *
 * 1. **兄弟集合拿 `target.parentId` 筛**（严格相等，**不做 `0` / `NULL` 归一**）。
 *    同级时两者相等，所以这一条只在「调用方没先验同级」时才看得出区别 —— 但
 *    `move` 已经在上面用 `拖拽排序仅支持同级节点` 拦住了，这里照抄是为了与
 *    Kotlin 的 `MenuHierarchy.kt` 同构。**`0` 与 `NULL` 是两个不同的层**。
 * 2. **先把 `source` 从兄弟里排掉**再找 `target` 的位置。否则 `source` 在
 *    `target` 前面时 `indexOf(target)` 会多算一位，`before` 变成不动。
 * 3. **`after` 是 `targetIndex + 1`**，插在 `target` 后面。
 * 4. **全部重编号成 `1..n`**，不是「只挪 source 一个」—— 整层压实。
 *
 * ## 实测（`pv51` / `pv52` / `pv53`，`wt-jvm-post` 容器 / 库 `wt_dept_cmp`）
 *
 * `1185` 的子按 `sort` 是 `5=1 1186=2 1200=3`，每组都在 `reset()` 之后的干净库上跑：
 *
 * | 操作 | 落库后的 `sort` | 被写 `update_time` 的行 |
 * | --- | --- | --- |
 * | `1200 before 5` | `1200=1 5=2 1186=3` | 三行全写（`01:08:00.474470~474471`） |
 * | `5 after 1200` | `1186=1 1200=2 5=3` | 三行全写 |
 * | `1186 after 5`（顺序本来就不变） | `5=1 1186=2 1200=3` | **三行仍然全写**（`01:08:47.986504~986505`） |
 *
 * 第三行是关键：**即使排完序与原来一模一样，整层也照写一遍**。所以这里不比对
 * 「旧 `sort` 与新 `sort` 是否相同」，一律回全层的新编号 —— 一条「没变化就跳过」
 * 的优化会让 `update_time` 与 `overrides.applied` 在 JVM 上分叉。
 *
 * ## 找不到目标
 *
 * `target` 不在同一层时抛 `目标节点不在当前层级`（Kotlin 同文案）。实测走到它的是
 * **`source == target` 的 `before` / `after`**：同级判定成立，但 source 被剔除出
 * 兄弟集合后 `indexOf(target)` 落空。`move` 已先比过 `parentId`，别的路径走不到。
 */
export function reorderMenuSiblings(
  menus: readonly MenuHierarchyRow[],
  sourceId: string,
  targetId: string,
  dropType: 'before' | 'after',
): readonly (readonly [string, number])[] {
  const source = menus.find((menu) => menu.id === sourceId)
  const target = menus.find((menu) => menu.id === targetId)
  if (source === undefined || target === undefined) {
    throw platformError('validation', `树节点不存在: ${source === undefined ? sourceId : targetId}`)
  }
  const siblings = menus.filter(
    (menu) => menu.parentId === target.parentId && menu.id !== sourceId,
  )
  const targetIndex = siblings.findIndex((menu) => menu.id === targetId)
  if (targetIndex < 0) {
    throw platformError('validation', '目标节点不在当前层级')
  }
  const insertAt = dropType === 'after' ? targetIndex + 1 : targetIndex
  const ordered = [
    ...siblings.slice(0, insertAt),
    source,
    ...siblings.slice(insertAt),
  ]
  return ordered.map((menu, index) => [menu.id, index + 1] as const)
}
