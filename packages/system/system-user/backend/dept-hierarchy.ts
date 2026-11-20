/**
 * 部门树的纯逻辑。
 *
 * 逐条对齐 Kotlin `DepartmentHierarchy.kt`（{@link https://gitlab 内的 71 行}）。
 * 不碰数据库，输入已按 `sort ASC, id ASC` 排好 —— 排序在 SQL 里做，
 * 这一层只负责分组、剪枝、成环校验。
 *
 * **与 `hierarchy.ts`（菜单）的三处刻意不同**，不要为了「统一」合并成一个文件：
 *
 * 1. **`tree` 会改写 `leafFlag`。** Kotlin 的 `withChildren` 除了挂子节点，还会把
 *    `leafFlag` 覆写成 `children.isEmpty()`。也就是说这个字段在 `list` 里读库里那一列，
 *    在 `tree` 里是**算出来的** —— 库里的值可能已经过期（部门加了下级但没人回写）。
 * 2. **`parentId` 的 `0` 在两种出口形状里不一样。** 两条序列化路径对同一个
 *    `parent_id = 0` 给出不同结果，182 逐行实测：
 *    - `list` / `page` / `get` / `list-by-condition` → `"parentId": null` 且
 *      **没有** `parent` 键（父级要连表加载，库里没有 id = 0 的行，于是关联解析成空，
 *      `AssociationIdPropertyWriter` 取 `associated?.id` 得到 null）；
 *    - `tree` / `breadcrumb` → `"parent": "0"`、`"parentId": "0"`（`withChildren`
 *      重建后父级退化成裸外键值，原样输出）。
 *
 *    差异不在这一层（这一层只搬运 `parentId`），在数据装载：详见 `dept-read.ts`
 *    头部对两条 serialization 路径的说明。
 * 3. **`name` 可能为 null。** 菜单的 `name` 是 NOT NULL，部门的 `name` 可空，
 *    `keyword` 匹配要先判 null（Kotlin: `department.name?.contains(...) == true`）。
 */

import { platformError } from '@zjarlin/platform-http/shared'

/**
 * 树操作需要的最小列集合。
 *
 * `name` 写成**可选**：`system_dept.name` 可空，而读侧的序列化是 `NON_NULL`
 * 语义 —— 值为 `null` 时整个键不出现。用 `string | null` 会逼调用方在视图类型里
 * 也留 `| null`，于是「键缺失」这件事在类型上消失，`toEqual` 也就比不出来。
 */
export interface DeptHierarchyRow {
  readonly id: string
  readonly name?: string | null
  readonly parentId: string | null
}

/**
 * 带 `children` 的节点。
 *
 * 交叉类型而不是 `extends`：`tree` 传进来的是已经带全部标量的完整视图，
 * 返回类型必须把其余字段一起带出去，否则调用方得再断言一次。
 */
export type DeptHierarchyNode<T extends DeptHierarchyRow> = T & {
  readonly children: readonly DeptHierarchyNode<T>[]
}

/** `parentId == null || parentId == '0'` 视为「挂到根」。 */
function isRootParent(parentId: string | null): boolean {
  return parentId === null || parentId === '0'
}

/**
 * 扁平部门列表 → 树。
 *
 * 三个与直觉不同的点，逐条来自 Kotlin：
 *
 * 1. **根判定是 `parentId == null || '0' || 父级不在表里`**。最后一条是关键：
 *    `parent_id` 指向已删除的部门时，这行仍要出现在顶层，否则它连同整棵子树
 *    一起从部门树里消失 —— 用户在「用户表单」的部门选择器里会看到「部门少了」。
 * 2. **`keyword` 是剪枝而不是过滤**：命中的节点保留，它的祖先也保留，
 *    但不把祖先的其它子树带进来。搜「部门」只剩含「部门」的那几条链。
 * 3. **`keyword` 只比 `name`，大小写不敏感**，且 `name == null` 时算不命中。
 */
export function buildDeptTree<T extends DeptHierarchyRow>(
  departments: readonly T[],
  keyword: string | null = null,
): readonly DeptHierarchyNode<T>[] {
  const ids = new Set(departments.map((department) => department.id))
  const childrenByParentId = new Map<string | null, T[]>()
  for (const department of departments) {
    const siblings = childrenByParentId.get(department.parentId)
    if (siblings === undefined) {
      childrenByParentId.set(department.parentId, [department])
    } else {
      siblings.push(department)
    }
  }
  const needle = keyword === null ? null : keyword.toLowerCase()
  const buildNode = (department: T): DeptHierarchyNode<T> | null => {
    const children: DeptHierarchyNode<T>[] = []
    for (const child of childrenByParentId.get(department.id) ?? []) {
      const built = buildNode(child)
      if (built !== null) {
        children.push(built)
      }
    }
    // `department.name?.contains(keyword, ignoreCase = true) == true` —— null 名字不算命中。
    const name = department.name ?? null
    const matches = needle === null || (name !== null && name.toLowerCase().includes(needle))
    if (!matches && children.length === 0) {
      return null
    }
    return { ...department, children }
  }
  const roots: DeptHierarchyNode<T>[] = []
  for (const department of departments) {
    const parentId = department.parentId
    if (!isRootParent(parentId) && ids.has(parentId as string)) {
      continue
    }
    const built = buildNode(department)
    if (built !== null) {
      roots.push(built)
    }
  }
  return roots
}

/**
 * 从根到 `nodeId` 的路径，`children` 一律清空。
 *
 * `visited` 防环：`parent_id` 没有外键约束，历史数据成环时 `while` 会无限循环。
 * **必须显式 `has` 再 `add`** —— `Set.add` 返回 Set 本身（恒真），
 * 写进 `while` 条件等于没有防护（菜单读侧就是这么错过一次，整包测试卡到超时）。
 *
 * 找不到节点抛 `树节点不存在: <id>`，与 Kotlin `ValidationException` 同文案。
 */
export function buildDeptBreadcrumb<T extends DeptHierarchyRow>(
  departments: readonly T[],
  nodeId: string,
): readonly DeptHierarchyNode<T>[] {
  const byId = new Map(departments.map((department) => [department.id, department]))
  const result: DeptHierarchyNode<T>[] = []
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
 * 顺序也是契约：先判 `nodeId` 存在 → `parentId` 是根就直接放行 → 判自指 →
 * 再沿 `parentId` 往上爬找 `nodeId`。换顺序会换文案。
 *
 * 这一份现在只有写侧会调（`change-parent` / `move` / 表单保存上级），
 * 写侧未迁移所以它暂时没有线上调用方 —— 但仍然实现并测好：
 * 迁移写侧时要复用同一份判据，两处各写一遍必然对同一份数据给出不同结论。
 */
export function validateDeptParentChange(
  departments: readonly DeptHierarchyRow[],
  nodeId: string,
  parentId: string | null,
): void {
  const byId = new Map(departments.map((department) => [department.id, department]))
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
  let current: DeptHierarchyRow | undefined = direct
  while (current !== undefined && !visited.has(current.id)) {
    visited.add(current.id)
    if (current.id === nodeId) {
      throw platformError('validation', '不能设置自己的子节点为父节点')
    }
    const next: string | null = current.parentId
    current = isRootParent(next) ? undefined : byId.get(next as string)
  }
}
