/**
 * `/system/dept` 的**树写侧**两个手写端点：`PUT /change-parent` 与 `PUT /move`。
 *
 * 这两个不属于通用 CRUD。`MODEL:systemDept` 的 `tree` 字段是 `null`，所以走不到
 * `PersistentCrudTreeOperations`；它们是 `SystemDeptController.installDepartmentEndpoints`
 * 里手写注册的，实现落在 `DepartmentServiceImpl.{changeParent,move}`。
 *
 * 与 `role-write.ts` 一样，**每一条都来自 182 真库实测**（探针
 * `/root/tswork/probe/wp-dept{,2,3,4}.py`），不是从「合理的 CRUD 语义」推的。
 *
 * ## 一、错误全是 `ValidationException`（HTTP 200 + `code:400`）
 *
 * 部门的树校验通篇抛 `ValidationException`，**不是** `BusinessException`。
 * 所以这里一律 `platformError('validation', …)`，不要用 `businessError`
 * —— 后者是 `code:1002002xxx` 那种业务码，部门一个都没有。
 *
 * ## 二、`call.receive<T>()` 失败只有一个文案
 *
 * `nodeId` / `sourceId` / `targetId` / `dropType` 是命令 DTO 上的**非空**字段，
 * 缺键、`null`、`"null"`、`""`、`true`、超出 `Long` 一律落到 Ktor 的
 * `ContentTransformationException`，被 `PlatformWeb` 翻成**同一句**
 * `请求体缺失、格式错误或 Content-Type 不受支持`。实测（`wp-dept4` B1/B2/B3/B7/B8、
 * B15/B16/B17）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `nodeId` 缺键 / `null` / `"null"` / `""` / `true` / `2^63` | `400 请求体缺失、格式错误或 Content-Type 不受支持` |
 * | `nodeId: 1.9` | **截断成 1**，然后 `400 树节点不存在: 1`（不是形状错误） |
 * | `nodeId: "105"` / `" 105 "` | 合法，`105`（Jackson 自己 trim） |
 * | `dropType: null` | 形状错误；`dropType: ""` / `123` | `400 请求参数 dropType 只能是 before、after 或 inner` |
 * | body 是数组 / 裸标量 | 形状错误 |
 *
 * 这一点与 `role-write.ts` 的 `update.id` 正相反：那边缺 id 是
 * `400 角色编号不能为空`（服务里自己补的一句），这边没有那样的分支。
 *
 * 因此「非空整数键」不能用 `legacyBodyLong`（它把 `"null"` / `""` 读成 `null`），
 * 必须先看它是不是 `null | undefined`，是就抛形状错误 —— 见 {@link requiredLongOf}。
 *
 * ## 三、`change-parent` 的规则
 *
 * | 请求 | 结果 |
 * | --- | --- |
 * | 正常 | `true` |
 * | `parentId` 缺键 / `null` / `0` / `"null"` / `""` | **归根**，写 `parent_id = NULL`，`true` |
 * | 悬空 `nodeId` / `parentId` | `400 树节点不存在: <id>` |
 * | `nodeId == parentId` | `400 不能设置自己为父节点` |
 * | `parentId` 是自己的子孙 | `400 不能设置自己的子节点为父节点` |
 *
 * `parentId` 是可空 `Long?`，走 `legacyBodyLong`（`"null"` / `""` → `null`），
 * 与上面非空字段的通道**不同** —— 实测 B9/B10 都是 `true` 而不是形状错误。
 *
 * ## 四、`move` 的次序（换顺序就换文案）
 *
 * 1. `dropType ∉ {before, after, inner}` → `400 请求参数 dropType 只能是 before、after 或 inner`
 *    （**大小写敏感**：`INNER` 也是 400）
 * 2. `sourceId` 查不到 → `400 树节点不存在: <sourceId>`；再查 `targetId`
 *    （**source 先于 target**，实测 `sourceId=0` 报 `树节点不存在: 0`）
 * 3. `inner` → 等价于 `changeParent(sourceId → targetId)`，走完整成环校验
 *    （`source == target` 的 `不能设置自己为父节点` 由那一支给出）
 * 4. 否则比对**原始** `source.parentId !== target.parentId` →
 *    `400 拖拽排序仅支持同级节点`（`NULL` 与 `0` 是**不同层**，见第五节）
 * 5. 同级 → {@link reorderDeptSiblings} 全层压实成 `1..n`。`source == target`
 *    在这一支落到 `400 目标节点不在当前层级`
 *
 * `dropType` 的校验**在存在性之前**：实测 `dropType=bad` 且两个 id 都真实存在时
 * 报的是 dropType 那句，不是「树节点不存在」。
 *
 * ⚠️ **`source == target` 的文案取决于 `dropType`**（`wp-selfref.py` 干净库实测）：
 *
 * | `dropType` | 结果 |
 * | --- | --- |
 * | `inner` | `400 不能设置自己为父节点` |
 * | `before` / `after` | `400 目标节点不在当前层级` |
 *
 * 不要「统一」成同一句 —— 两句都来自 Kotlin 的不同分支，前端按文案分支。
 *
 * ## 五、`move` 的同级判定用原始 `parent_id`，`NULL` 与 `0` 不同层
 *
 * 干净库实测（`wp-roots.py` / `wp-orphan.py`）：
 *
 * | `source.parent_id` | `target.parent_id` | 结果 |
 * | --- | --- | --- |
 * | `NULL` | `NULL` | `true` |
 * | `0` | `0` | `true` |
 * | `0` | `NULL`（任一方向） | `400 拖拽排序仅支持同级节点` |
 * | `199`（悬挂） | `199`（悬挂） | `true` |
 * | `199`（悬挂） | `NULL` / `0` / `198` | `400 拖拽排序仅支持同级节点` |
 *
 * 这与 `change-parent` 的「`parentId` 为 `0` 或 `null` 都是归根」**方向相反**，
 * 两条语义共存才是 Kotlin 的原样。原因是取数方式：`DEPARTMENT_TREE_FETCHER`
 * 用 `FetcherImpl.add("parent")`，那是只取 id 的引用（不 join、不验存在），
 * 所以 `parent?.id` 就是**原始外键值**，悬挂父级拿到的仍是 `199`。
 * 「悬挂 `199` 与悬挂 `199` 同层、与 `NULL` 不同层」这一对最能区分两种模型：
 * 按关联解析（查不到即 `null`）会把它们全判成同层，实测不是。
 *
 * ## 六、写库只动两列
 *
 * `change-parent` 只写 `parent_id` + `update_time`；重排只写 `sort` + `update_time`。
 * **不碰 `leaf_flag`** —— 那个字段读侧在 `tree` 里会算成 `children.isEmpty()`，
 * 写侧不回写它（实测 `change-parent` 前后 `leaf_flag` 一位不变）。
 * `createTime` / `creator` 也不动。
 */

import { bindId, repoOf } from '@zjarlin/entity-model/backend'
import { platformError, visitTenantIdOf, type CallContext } from '@zjarlin/platform-http/shared'
import {
  LEGACY_BODY_SHAPE_ERROR,
  legacyBodyLong,
  legacyBodyText,
  andCondition,
  type Ordering,
  type ProjectionColumn,
  readRows,
} from '@zjarlin/system-api/backend'

import type { EntityManager } from 'typeorm'
import type { MenuCatalogDbConnection, MenuCatalogDbSession } from './contract.ts'

import {
  reorderDeptSiblings,
  validateDeptParentChange,
  type DeptHierarchyRow,
} from './dept-hierarchy.ts'
import type { DeptReadService } from './dept-read.ts'

/** `DepartmentServiceImpl` 的三个 `dropType` 取值；大小写敏感。 */
const VALID_DROP_TYPES = new Set(['before', 'after', 'inner'])

/** `ROOT_TREE_NODE_ID`：`parent_id = 0` 与 `NULL` 都表示「挂到根」。 */
const ROOT_PARENT_ID = '0'

/** `system_dept` 的实体元数据名与别名（`EntitySchema.name`，不是表名）。 */
const DEPT_ENTITY = 'SystemDept'
const DEPT_ALIAS = 'd'

/**
 * 树校验用到的三列。故意不带 `email` / `phone` 等 —— 重排不需要它们。
 *
 * 编号列走 `CAST(... AS TEXT)`：`sort` / `parent_id` 是 `BIGINT`/`INTEGER`，
 * sql.js 交回 `number`、`pg` 交回字符串，而这一列的语义是「按字符串比较」
 * （呼叫方全程用 `string`，`'0'` 与 `0` 是两件事）。
 */
const TREE_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(d.id AS TEXT)', as: 'id' },
  { select: 'd.name', as: 'name' },
  { select: 'CAST(d.parentId AS TEXT)', as: 'parent_id' },
  { select: 'd.sort', as: 'sort' },
]

/** `findAllBlocking()` 的 `ORDER BY`：`sort ASC, id ASC`。 */
const TREE_ORDER_BY: readonly Ordering[] = [
  { column: 'd.sort', direction: 'ASC' },
  { column: 'd.id', direction: 'ASC' },
]

/**
 * 非空 `Long` 字段（命令 DTO 上的 `nodeId` / `sourceId` / `targetId`）。
 *
 * 与 `legacyBodyLong` 的差别**只在「空」这一档**：`Long?` 的通道把 `"null"` /
 * `""` 读成 `null`（那是可空字段的 Jackson 语义），而非空 `Long` 读到 `null`
 * 之后会在 Jackson 构造 DTO 时抛 `ContentTransformationException` —— 也就是
 * 那一句形状错误。所以这里把 `null` / `undefined` 统一翻成形状错误，
 * 而不是返回 `null` 让调用方自己判（调用方判会写出五六种文案）。
 */
function requiredLongOf(body: Readonly<Record<string, unknown>>, key: string): string {
  const value = legacyBodyLong(body, key)
  if (value === null || value === undefined) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return value
}

/**
 * 非空 `String` 字段（`dropType`）。
 *
 * `dropType: null` → 形状错误（Jackson 拒），`dropType: ""` / `123` 都能过
 * Jackson（`""` 是合法字符串、`123` 走 `String` 强转），然后由
 * {@link VALID_DROP_TYPES} 判 400。实测 B17/B18/B19 三条分得很清楚。
 */
function requiredTextOf(body: Readonly<Record<string, unknown>>, key: string): string {
  const value = legacyBodyText(body, key)
  if (value === null || value === undefined) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return value
}

/** 树写侧。 */
export class DeptTreeWriteService {
  constructor(
    private readonly db: MenuCatalogDbConnection,
    /**
     * 读侧实例：只为**共用同一个连接**，不调用它的方法。
     *
     * `change-parent` 与紧随其后的重排必须看到彼此已提交的状态，各持一个连接时
     * 事务隔离会让「刚改完 `parent_id` 就重算兄弟序」变成随机故障 —— 与
     * `role-write.ts` 持有 `RoleReadService` 的理由相同。
     */
    private readonly read: DeptReadService,
  ) {
    void this.read
  }

  /**
   * `PUT /system/dept/change-parent`。
   *
   * 返回 `true`（Kotlin 的 `Boolean`），不是受影响行数。
   */
  async changeParent(
    context: CallContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<boolean> {
    const nodeId = requiredLongOf(body, 'nodeId')
    // 可空：缺键 / null / "null" / "" 都是「归根」。
    const parentId = legacyBodyLong(body, 'parentId') ?? null
    const tenant = visitTenantIdOf(context)
    return await this.db.transaction(async (session) => {
      const rows = await this.treeRows(session, tenant)
      validateDeptParentChange(rows, nodeId, parentId)
      await this.writeParent(session, nodeId, parentId, tenant)
      return true
    })
  }

  /**
   * `PUT /system/dept/move`。
   *
   * 次序见文件头第四节 —— `dropType` 先于存在性，`source` 先于 `target`。
   */
  async move(context: CallContext, body: Readonly<Record<string, unknown>>): Promise<boolean> {
    // ① 三个字段先全部解析完（Jackson 也是先读完整份请求体），再判业务。
    const sourceId = requiredLongOf(body, 'sourceId')
    const targetId = requiredLongOf(body, 'targetId')
    const dropType = requiredTextOf(body, 'dropType')
    const tenant = visitTenantIdOf(context)
    // ② dropType 的取值域在**存在性之前**判定。
    if (!VALID_DROP_TYPES.has(dropType)) {
      throw platformError('validation', '请求参数 dropType 只能是 before、after 或 inner')
    }
    return await this.db.transaction(async (session) => {
      const rows = await this.treeRows(session, tenant)
      // ③ source 先查、target 后查 —— 换过来会换文案。
      requireNode(rows, sourceId)
      requireNode(rows, targetId)
      if (dropType === 'inner') {
        // ④ inner 就是「换父级」，复用同一份成环校验 —— `source == target` 的
        //    「不能设置自己为父节点」也是从里面出来的，这里**不要**另判一次自指。
        validateDeptParentChange(rows, sourceId, targetId)
        await this.writeParent(session, sourceId, targetId, tenant)
        return true
      }
      // ⑤ 同级判定比的是**原始 `parent_id`**，`NULL` 与 `0` 是**不同层**。
      //
      //    这与 `change-parent` 里「`0` 与 `NULL` 都是根」**方向相反**，实测
      //    （`wp-roots.py` / `wp-orphan.py`，干净库）：
      //
      //    | source.parent_id | target.parent_id | 结果 |
      //    | --- | --- | --- |
      //    | `NULL` | `NULL` | `true` |
      //    | `0` | `0` | `true` |
      //    | `0` | `NULL`（任一方向） | `400 拖拽排序仅支持同级节点` |
      //    | `199`（悬挂） | `199`（悬挂） | `true` |
      //    | `199`（悬挂） | `NULL` / `0` / `198` | `400 拖拽排序仅支持同级节点` |
      //
      //    原因在 Kotlin 的取数方式：`DEPARTMENT_TREE_FETCHER` 用
      //    `FetcherImpl.add("parent")`，那是**只取 id 的引用**（不 join、不验存在），
      //    于是 `parent?.id` 就是原始外键值，悬挂父级拿到的仍是 `199` 而不是 `null`。
      //    「悬挂 199 与悬挂 199 同层、与 NULL 不同层」这一对最能区分两种模型 ——
      //    按关联解析两行都会是 `null`（会判成同层），实测是不同层。
      const sourceRow = requireNode(rows, sourceId)
      const targetRow = requireNode(rows, targetId)
      if (sourceRow.parentId !== targetRow.parentId) {
        throw platformError('validation', '拖拽排序仅支持同级节点')
      }
      // ⑥ 同级 → 重排。
      //
      //    这一支**没有**单独的自指判定：`source == target` 时上面同级一定成立，
      //    然后 `reorderDeptSiblings` 把 source 剔出兄弟集合，`indexOf(target)` 落空
      //    → `目标节点不在当前层级`。实测 `{"sourceId":105,"targetId":105}` 在
      //    `before` / `after` 下都是这一句（`inner` 才是 `不能设置自己为父节点`）。
      //    早先按「先拦自指」写会让这两条文案分叉 —— 这是被 `wp-selfref.py` 抓到的。
      // ⑦ 重排：整层压实成 1..n，逐行 UPDATE。
      //
      //    逐行而不是一条 `CASE`：不同行的 `sort` 各不相同，拼 `CASE` 会让参数
      //    个数与顺序变成手算的（每层最多几十行，往返成本可以接受）。
      const repo = repoOf(session.manager(), DEPT_ENTITY)
      for (const [id, sort] of reorderDeptSiblings(rows, sourceId, targetId, dropType as 'before' | 'after')) {
        await repo.update(
          { id: bindId(id) ?? id },
          { sort, updateTime: currentTimestamp() },
        )
      }
      return true
    })
  }

  /** 写 `parent_id`：`0` / `null` 一律落 SQL `NULL`（实测 N3/N5 之后 `get` 回 `parentId: null`）。 */
  private async writeParent(
    session: MenuCatalogDbSession,
    nodeId: string,
    parentId: string | null,
    tenant: number | null,
  ): Promise<void> {
    // 租户条件必须带上：`visit-tenant-id: 2001` 打 2002 的行在 JVM 上是
    // `树节点不存在`（校验阶段就查不到），但这里的 UPDATE 也不该跨租户改行。
    //
    // `parent_id` 是**可空**列，所以「归根」写的是 `null`（→ SQL NULL），
    // 「挂到 0」也是 `null`（`ROOT_PARENT_ID` 是低代码侧「没有上级」的约定值）。
    const patch: Record<string, unknown> = {
      parentId: parentId === null || parentId === ROOT_PARENT_ID ? null : parentId,
      updateTime: currentTimestamp(),
    }
    await repoOf(session.manager(), DEPT_ENTITY).update(
      {
        id: bindId(nodeId) ?? nodeId,
        ...(tenant === null ? {} : { tenantId: String(tenant) }),
      },
      patch,
    )
  }

  /**
   * `findAllBlocking()`：同一租户的整棵树，`sort ASC, id ASC`。
   *
   * **不按 `parent_id` 过滤** —— 成环校验要能沿父链爬到任意祖先。
   */
  private async treeRows(
    session: MenuCatalogDbSession,
    tenant: number | null,
  ): Promise<readonly DeptHierarchyRow[]> {
    const rows = await readRows<Record<string, unknown>>({
      // 事务里的 manager：池上的 manager 等于另开一条连接，看不到未提交的写。
      manager: session.manager(),
      entity: DEPT_ENTITY,
      alias: DEPT_ALIAS,
      columns: TREE_COLUMNS,
      where: (qb) => andCondition(qb, tenant === null
        ? { clause: '', params: {}, isEmpty: true }
        : { clause: `${DEPT_ALIAS}.tenantId = :deptTenantId`, params: { deptTenantId: String(tenant) }, isEmpty: false }),
      order: TREE_ORDER_BY,
    })
    return rows.map((row) => ({
      id: String(row.id),
      name: row.name === null || row.name === undefined ? null : String(row.name),
      parentId: row.parent_id === null || row.parent_id === undefined
        ? null
        : String(row.parent_id),
    }))
  }
}

/** 查节点；查不到就是 `树节点不存在: <id>`（Kotlin 同文案、全角冒号）。 */
function requireNode(rows: readonly DeptHierarchyRow[], id: string): DeptHierarchyRow {
  const row = rows.find((candidate) => candidate.id === id)
  if (row === undefined) {
    throw platformError('validation', `树节点不存在: ${id}`)
  }
  return row
}

/**
 * 当前时间，`YYYY-MM-DD HH:MM:SS`（不带毫秒、不带时区）。
 *
 * 与 `role-write.ts` 同一个理由：列是 `timestamp without time zone`，JVM 用
 * `LocalDateTime.now()` 写本地时间；带毫秒或 `T` 分隔符会存进去但读侧截断，
 * 排查时很难看出「库里不同、响应相同」。
 */
function currentTimestamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} `
    + `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}
