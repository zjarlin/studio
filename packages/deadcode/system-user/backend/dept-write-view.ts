/**
 * `/system/dept` **写侧响应**的组装：Jimmer `modifiedEntity` 的形状。
 *
 * 这个文件只做一件事：把「哪些属性被加载了」翻译成一个 JSON 对象。它**不是**
 * 读侧那个 `deptViewOf`（`dept-read.ts`）—— 两条路径的键集不同，而且差别不是
 * 可以「顺手统一」的那种。
 *
 * ## 一、与 `get` 的键集差异（182 逐条实测）
 *
 * | 键 | `create` / `upsert`（`modifiedEntity`） | `get`（`ResponseFetcher`） |
 * | --- | --- | --- |
 * | `updater` / `creator` | **有**（裸 id 字符串） | 没有 |
 * | `updaterId` / `creatorId` | **有** | 没有 |
 * | `parent` / `personInCharge` | 只在**提交过**该关联时有；只给 id 时是裸字符串 | 有值就恒在（内联对象） |
 * | `children` / `childrenIds` | 只在**提交过** `children`/`childrenIds` 时有 | 从不 |
 * | `status_dictText` | 有；字典查不到时**整个键缺失** | 有；查不到时是 `""` |
 * | 未被提交的列 | **键缺失** | 有值才在 |
 *
 * 最后一行是最容易写错的一条：`upsert` 命中已有行时，`modifiedEntity` 不是
 * 「回读整行」，而是「草稿 ∪ 拦截器补的属性」。Jimmer 为了让
 * `BaseCreateTimeDraftInterceptor` 读到 `original.createTime` 只额外**预取**
 * `id` / `createTime` 两个属性，于是 182 实测
 * `upsert {"id":105,"status":1,"leafFlag":true}` 的响应里没有 `name`
 * （库里明明是「测试部门」）。
 *
 * 回读整行会多给 4 个键（`parent` / `personInCharge` / 全部可空列），
 * 按 `get` 拼会少给 `updaterId` —— 两条都有测试钉着。
 *
 * ## 二、键序 = 实体属性声明序，不是提交流程序
 *
 * 顺序由 Jimmer 的对象写出器按 `ImmutableType.props` 走，与请求体的键序无关。
 * 182 实测 h7（请求体里按 `children` → `personInCharge` → `parent` 的顺序提交）
 * 的响应仍是 `parent` → `children` → `personInCharge`。
 *
 * ```
 * id, createTime, updateTime, updater, creator, email, leafFlag, name, phone, sort,
 * status, tenantId, parent, children, personInCharge,
 * updaterId, creatorId, parentId, childrenIds, personInChargeId, status_dictText
 * ```
 *
 * 前 15 个来自实体声明（`BaseEntity.id`、`BaseDateTime` 的两个时间、
 * `BaseAudit` 的两个审计人，然后是 `SystemDept` 自己的 13 个属性）；
 * 后 5 个来自 `AssociationJsonCompatibility.AssociationIdPropertyWriter`
 * （按关联声明序追加 `<name>Id`）；`status_dictText` 最后，由字典翻译追加。
 *
 * `JSON.stringify` 保序、对拍按字节比，所以下面每个函数的对象字面量顺序都是契约。
 *
 * ## 三、「加载过」是唯一判据
 *
 * 一个键出现与否只取决于两件事：属性**加载过**、值**非 null**（`NON_NULL`
 * 序列化）。例外只有关联的 id 视图：`parentId` / `childrenIds` /
 * `personInChargeId` 在值为 `null` 时键仍在，`children: []` 也算「在」
 * —— 它们是关联的 id 视图，不是可空标量。
 */

/** 部门行的标量序（`SystemDept` 的 13 个属性去掉 `id` 与两个时间）。 */
export const DEPT_WRITE_SCALARS = [
  'email', 'leafFlag', 'name', 'phone', 'sort', 'status', 'tenantId',
] as const

/**
 * 用户行的标量序（`SystemUser` 的 20 个属性去掉 `id` 与两个时间）。
 *
 * `password` 也在表里：它不是「写不进去」，而是 `MODEL:systemDept` 的
 * `excludePaths` 里只有 `personInCharge.password` —— 那条管的是**读侧**的
 * `ResponseFetcher`。写侧响应走的是 `modifiedEntity`，`password` 只要被提交过
 * 就会被序列化出来。182 实测（探针 j8）`personInCharge:{id:1,password:"X"}`
 * 之后响应里**没有** `password` 键：Jimmer 对密码列另有可写性拦截，
 * 而 `loginDate` / `username` / `tenantId` 这类普通列**真的被改写**（实测 i-系列）。
 * 所以本文件照「提交了就出现」处理，`password` 由写库层跳过（见 `dept-write.ts`
 * 的 `USER_WRITABLE`），于是它永远不会进这个函数。
 */
export const USER_WRITE_SCALARS = [
  'avatar', 'detailAddress', 'email', 'entryDate', 'idCard', 'loginDate', 'loginIp',
  'mobile', 'nation', 'nativePlace', 'nickname', 'realname', 'remark', 'sex',
  'status', 'tenantId', 'userType', 'username', 'workNo',
] as const

/**
 * 一个已加载的关联。
 *
 * 三态，与 Jimmer 的三种「加载状态」逐一对应：
 *
 * | 状态 | `id` | `node` | 响应 |
 * | --- | --- | --- | --- |
 * | 加载了、目标是 null | `null` | 无 | 键**缺失**（`NON_NULL` 序列化），但 `<name>Id` 写 `null` |
 * | 只加载了主键 | 字符串 | 无 | **裸 id 字符串** |
 * | 加载了整对象 | 字符串 | 有 | 内联对象 |
 *
 * 第二行就是 `IdOnlySerializerModifier` 的效果；第三行的键集是「加载过的」而不是
 * 「有值的」，见 {@link userWriteViewOf}。
 */
export interface DeptWriteRefView {
  readonly id: string | null
  readonly node?: DeptWriteViewInput
}

/**
 * 一个已加载的实体。
 *
 * 刻意不用「实体类」建模：这一层的输入来自三处（请求体、SQL 回读、上一层的
 * 关联），它们的共同点只有「一堆可能加载过、可能没加载过的属性」。用一个结构化
 * 的形状描述它，比对每种来源各写一个转换器更不容易漏字段。
 */
export interface DeptWriteViewInput {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  /** 提交过 `updater` / `creator` 才有；`null` 的 id 表示显式清空。 */
  readonly updater?: DeptWriteRefView
  readonly creator?: DeptWriteRefView
  /** 已解析的标量（属性名 → 值，值域与响应一致：`leafFlag` 是 boolean）。 */
  readonly scalars: ReadonlyMap<string, unknown>
  /** `common_status` 的翻译；查不到时**不传**（键缺失，不是空串）。 */
  readonly statusDictText?: string
  /**
   * `system_user_sex` 的翻译（只有用户行有这一列）。
   *
   * 键序在 `status_dictText` **之前**：字典翻译是在序列化完成之后往对象末尾
   * `put` 的，而生成器按实体属性声明序遍历（`SystemUser` 里 `sex` 在 `status`
   * 前面）。两份字典都命中时就是 `…, sex_dictText, status_dictText`。
   */
  readonly sexDictText?: string
  readonly parent?: DeptWriteRefView
  readonly children?: readonly DeptWriteViewInput[]
  readonly personInCharge?: DeptWriteRefView
}

/**
 * 部门行 → `modifiedEntity` 的 JSON 对象。
 *
 * 键序见文件头第二节。`children` 的元素也是部门行，递归调用；`personInCharge`
 * 的内联对象是用户行，走 {@link userWriteViewOf}。
 */
export function deptWriteViewOf(input: DeptWriteViewInput): Record<string, unknown> {
  const view: Record<string, unknown> = {
    id: input.id,
    createTime: input.createTime,
    updateTime: input.updateTime,
  }
  appendRef(view, 'updater', input.updater, () => undefined)
  appendRef(view, 'creator', input.creator, () => undefined)
  appendScalars(view, input.scalars, DEPT_WRITE_SCALARS)
  appendRef(view, 'parent', input.parent, (node) => deptWriteViewOf(node))
  if (input.children !== undefined) {
    view.children = input.children.map((child) => deptWriteViewOf(child))
  }
  appendRef(view, 'personInCharge', input.personInCharge, (node) => userWriteViewOf(node))
  // 关联的 id 视图段：按关联声明序（updater, creator, parent, children, personInCharge）。
  appendRefId(view, 'updater', input.updater)
  appendRefId(view, 'creator', input.creator)
  appendRefId(view, 'parent', input.parent)
  if (input.children !== undefined) {
    view.childrenIds = input.children.map((child) => child.id)
  }
  appendRefId(view, 'personInCharge', input.personInCharge)
  if (input.statusDictText !== undefined) {
    view.status_dictText = input.statusDictText
  }
  return view
}

/**
 * 用户行 → 内联对象（`personInCharge` 或 `children[].personInCharge`）。
 *
 * 形状来自 `dept-read.ts` 的 `personInChargeOf`，但键集是「加载过才有」，不是
 * 「有值才有」—— 两者对 `null` 的处理相同，对「没加载」不同。182 实测
 * `personInCharge:{id:1,nickname:"N2"}` 的内联对象只有
 * `id / createTime / updateTime / nickname`（+ 提交过 `status` 时的
 * `status` 与 `status_dictText`），不是那 22 个键的全集。
 */
export function userWriteViewOf(input: DeptWriteViewInput): Record<string, unknown> {
  const view: Record<string, unknown> = {
    id: input.id,
    createTime: input.createTime,
    updateTime: input.updateTime,
  }
  appendScalars(view, input.scalars, USER_WRITE_SCALARS)
  if (input.sexDictText !== undefined) {
    view.sex_dictText = input.sexDictText
  }
  if (input.statusDictText !== undefined) {
    view.status_dictText = input.statusDictText
  }
  return view
}

function appendScalars(
  view: Record<string, unknown>,
  scalars: ReadonlyMap<string, unknown>,
  order: readonly string[],
): void {
  for (const property of order) {
    if (!scalars.has(property)) {
      continue
    }
    const value = scalars.get(property)
    // `NON_NULL` 序列化：`null` 与「没加载」在响应里是同一个结果。
    if (value === null || value === undefined) {
      continue
    }
    view[property] = value
  }
}

/**
 * 单值关联：只加载主键时写成**裸 id**，否则写成内联对象。
 *
 * 这条来自 `IdOnlySerializerModifier`：`ImmutableObjects.isIdOnly(value)` 为真就
 * `writeValue(id)`。182 实测 `create {parent:{id:101}}` 的响应里
 * `"parent": "101"`（字符串），而 `create {parent:{id:101,name:"P2"}}` 是对象。
 */
function appendRef(
  view: Record<string, unknown>,
  name: string,
  ref: DeptWriteRefView | undefined,
  nested: (node: DeptWriteViewInput) => Record<string, unknown> | undefined,
): void {
  if (ref === undefined) {
    return
  }
  if (ref.node === undefined) {
    // 主键为空 = 关联被显式清空。Jimmer 的 `NON_NULL` 序列化把它写成「键缺失」，
    // 只有 `<name>Id`（由 `appendRefId` 补）会真的出现 `null`。
    // 182 实测 `upsert {"id":105,"parent":null}` 的响应是 `…,"updaterId":"1","parentId":null,…`，
    // 没有 `parent` 键。
    if (ref.id !== null) {
      view[name] = ref.id
    }
    return
  }
  const value = nested(ref.node)
  if (value !== undefined) {
    view[name] = value
  }
}

/** 关联的 id 视图（`<name>Id`）：只要关联被加载过就写，值为 `null` 时也写。 */
function appendRefId(
  view: Record<string, unknown>,
  name: string,
  ref: DeptWriteRefView | undefined,
): void {
  if (ref === undefined) {
    return
  }
  view[`${name}Id`] = ref.id
}
