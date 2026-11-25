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

import { dropUnreachable, filterTree, listToTree, treeMap } from '@studio/common/infra/tree-kit/shared'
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
    // 与 `buildMenuTree` 同构，差别只有本模块那三处刻意不同（见文件头）：
    // `'0'` 归一成根、`name` 可空、叶子必须带 `children: []`（`leafFlag` 的覆写在序列化层）。
    // 归一化是**只为建树**服务的中间态：tree-kit 不认「`'0'` 等于无父级」这条业务约定，
    // 所以先换成 `null` 再交给它。但 `parentId` 本身是线格式的一部分 ——
    // `tree` / `breadcrumb` 要原样输出 `"0"`（`dept-read.test.ts` 的「parent 是裸串」
    // 逐字锁定）。因此把原值记在旁路 Map 里，建完树再贴回去，不能把 `null` 漏到响应里。
    const originalParentId = new Map<string, string | null>()
    const normalized = departments.map((department) => {
        originalParentId.set(department.id, department.parentId)
        return isRootParent(department.parentId) ? { ...department, parentId: null } : department
    })
    // **先剪掉「挂在环上、且从任何根都到不了」的节点。**
    // Kotlin 的 `filter` 只让 `parentId` 是根或在表里能找到的节点进 `childrenByParentId`，
    // 于是互指的两个节点谁都不是根、谁也进不了别人的子树，最终**两者都从树里消失**；
    // 而 tree-kit 的 `listToTree` 刻意相反（把这类节点补成根，「绝不静默丢弃」）。
    // 两条口径都是对的，但这一层要的是 Kotlin 那条：`dept-hierarchy.test.ts` 的
    // 「成环的历史数据不会死循环」明确把「消失」固定成契约，前端据此才能判断「部门少了」。
    // 所以这里先把不可达节点排除，再交给 tree-kit 建树——否则环会被提升成根，与线上分叉。
    const rootsFirst = dropUnreachable(normalized)
    const tree = listToTree(rootsFirst)
    const needle = keyword === null ? null : keyword.toLowerCase()
    const kept = needle === null
        ? tree
        : filterTree(tree, (department) => {
            // `department.name?.contains(keyword, ignoreCase = true) == true` —— null 名字不算命中。
            const name = department.name ?? null
            return name !== null && name.toLowerCase().includes(needle)
        })
    // 不在这里碰 `leafFlag`：它由 `dept-read.ts` 的 `withDeptChildren` 在序列化层
    // 覆写成 `children.isEmpty()`（见文件头第 1 条），这一层只负责挂子节点。
    return treeMap(kept, {
        conversion: (department) => ({
            ...department,
            parentId: originalParentId.get(department.id) ?? department.parentId,
            children: [] as DeptHierarchyNode<T>[]
        })
    })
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

/**
 * 同级拖拽重排：把 `sourceId` 插到 `targetId` 的 `before` / `after` 位置，
 * 然后把该层**全部**兄弟重新编号成 `1..n`。
 *
 * 逐条对齐 Kotlin `DepartmentServiceImpl.reorderSiblings`（182 真库实测确认，
 * 见下面四组）。它只算「要写哪些 `{id, sort}`」，不碰数据库 —— 写与事务在
 * `dept-tree-write.ts`，与 `validateDeptParentChange` 的分工一致。
 *
 * ## 算法（四个易错点，全部来自实测）
 *
 * 1. **兄弟集合拿 `target.parentId` 筛**（严格相等，**不做 `0` / `NULL` 归一**），
 *    不是 `source.parentId`。同级时两者相等，所以这一条只在「调用方没先验同级」
 *    时才看得出区别 —— 但 `move` 已经在上面用 `拖拽排序仅支持同级节点` 拦住了，
 *    这里照抄是为了与 Kotlin 同构。**`0` 与 `NULL` 是两个不同的层**：
 *    实测 `parent_id = 0` 与 `parent_id = NULL` 的行不能一起重排（`wp-roots.py`）。
 * 2. **先把 `source` 从兄弟里排掉**再找 `target` 的位置。否则 `source` 在
 *    `target` 前面时 `indexOf(target)` 会多算一位，`before` 变成不动。
 * 3. **`after` 是 `targetIndex + 1`**，插在 `target` 后面。
 * 4. **全部重编号成 `1..n`**，不是「只挪 source 一个」。实测 `112` 的 `sort`
 *    从 `100` 变成 `6`：Kotlin 把整层压实，`sort` 的大值不会保留。
 *
 * ## 实测四组（干净库，`101` 的子按 `sort` 是 103=1 104=2 105=3 106=4 107=5 112=100）
 *
 * 每一组都在**独立干净库**上跑（`wp-dept4.py`，读 `tree` 的 `sort` 序），
 * 不是在同一库上连续叠做 —— 叠做会让第二组的基线是上一次的结果，结论不可复现。
 *
 * | 操作 | 结果（干净库上按 sort 读） |
 * | --- | --- |
 * | `105 after 106`（source 在 target 前） | `103=1 104=2 106=3 105=4 107=5 112=6` |
 * | `105 before 104`（source 在 target 后） | `103=1 105=2 104=3 106=4 107=5 112=6` |
 * | `106 after 104`（source 在 target 后，不紧邻） | `103=1 104=2 106=3 105=4 107=5 112=6` |
 * | `104 before 107`（source 在 target 前，不紧邻） | `103=1 105=2 106=3 104=4 107=5 112=6` |
 *
 * ⚠️ **不要把 `GET /system/dept/list?parentId=X` 的输出顺序当成 `sort` 序**：
 * 那个端点走 `ORDER BY id DESC`（读侧的六个别名共用它），所以 `list` 回的是
 * `106,105,104,103…`。我第一版就是照 `list` 的顺序推算法，结论全错了一轮。
 * 要比 `sort` 就显式 `ORDER BY sort ASC, id ASC`（或用 `tree`）。
 *
 * ## 找不到目标
 *
 * `target` 不在同一层时抛 `目标节点不在当前层级`（Kotlin 同文案）。实测走到它的是
 * **`source == target` 的 `before` / `after`**：同级判定成立，但 source 被剔除出
 * 兄弟集合后 `indexOf(target)` 落空。`move` 已先比过 `parentId`，别的路径走不到。
 */
export function reorderDeptSiblings(
    departments: readonly DeptHierarchyRow[],
    sourceId: string,
    targetId: string,
    dropType: 'before' | 'after',
): readonly (readonly [string, number])[] {
    const source = departments.find((department) => department.id === sourceId)
    const target = departments.find((department) => department.id === targetId)
    if (source === undefined || target === undefined) {
        throw platformError('validation', `树节点不存在: ${source === undefined ? sourceId : targetId}`)
    }
    // 兄弟集合用 **target** 的父级筛，且先把 source 排掉（见上面第 1、2 条）。
    const siblings = departments.filter(
        (department) => department.parentId === target.parentId && department.id !== sourceId,
    )
    const targetIndex = siblings.findIndex((department) => department.id === targetId)
    if (targetIndex < 0) {
        throw platformError('validation', '目标节点不在当前层级')
    }
    const insertAt = dropType === 'after' ? targetIndex + 1 : targetIndex
    const ordered = [
        ...siblings.slice(0, insertAt),
        source,
        ...siblings.slice(insertAt),
    ]
    // 整层压实成 1..n：`sort` 的旧大值（种子里 `112` 是 `100`）不保留。
    return ordered.map((department, index) => [department.id, index + 1] as const)
}
