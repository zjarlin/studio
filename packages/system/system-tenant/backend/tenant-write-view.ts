/**
 * `/system/tenant` 与 `/system/tenant-package` **写侧响应**的组装：
 * Jimmer `saveResult.modifiedEntity` 的形状。
 *
 * 这个文件只做一件事：把「哪些属性被加载了」翻译成一个 JSON 对象。它**不是**
 * 读侧那套 `tenantViewOf` / `packageViewOf`（`tenant-read.ts`）—— 两条路径的键集
 * 与键序都不同，而且差别不是「顺手统一」得掉的那种。
 *
 * ## 一、响应是 `modifiedEntity`，不是回读整行
 *
 * | 键 | `create` / `upsert`（`modifiedEntity`） | `get`（`ResponseFetcher`） |
 * | --- | --- | --- |
 * | `updater` / `creator` | **有**（裸 id 字符串） | 没有 |
 * | `updaterId` / `creatorId` | **有** | 没有 |
 * | `contactUser` / `tenantPackage` | 只在**提交过**该关联时有；只给 id 时是裸字符串 | 有值就恒在（内联对象） |
 * | `contactUserId` / `tenantPackageId` | 提交过关联时才有 | **恒在**（值可为 `null`） |
 * | 未被提交的列 | **键缺失** | 有值才在 |
 *
 * 最后一行是最容易写错的一条。182 实测（探针 `p45`）：
 * `upsert {"id":2124496610221621248,"name":"P45-new2","status":0}` 的响应里
 * **没有** `accountCount` / `websites` / `contactUser`（那行库里明明有值）。
 * `modifiedEntity` 是「草稿 ∪ 拦截器补的属性」，Jimmer 只为
 * `BaseCreateTimeDraftInterceptor` 额外预取 `id` / `createTime`。回读整行会多给一堆键。
 *
 * ## 二、键序 = 实体属性声明序（182 逐字实测）
 *
 * `create` 的租户响应：
 *
 * ```
 * id, createTime, updateTime, updater, creator,
 * <提交过的可空标量，按字母序：accountCount, contactMobile, contactName, expireTime>,
 * name, status, <提交过的 websites>,
 * <提交过的关联，按字母序：contactUser, tenantPackage>,
 * updaterId, creatorId, contactUserId, tenantPackageId,
 * status_dictText
 * ```
 *
 * 注意 `name` / `status` 在字母序的**中间**而不是末尾 —— 这是「`BaseEntity` 的
 * `id/createTime/updateTime` → `BaseAudit` 的 `updater/creator` → `Tenant` 自己的
 * 属性按声明序（`accountCount` / `contactMobile` / `contactName` / `expireTime` /
 * `name` / `status` / `websites` / `contactUser` / `tenantPackage`）→
 * `AssociationIdPropertyWriter` 追加的 `<name>Id` → 字典翻译」这条链的自然结果。
 * `Tenant.kt` 里的声明序恰好就是这五组，所以按声明序写即可。
 *
 * 套餐的响应：
 *
 * ```
 * id, createTime, updateTime, updater, creator,
 * <提交过的：name, remark>, name, status, <提交过的 menuIds>,
 * updaterId, creatorId, status_dictText
 * ```
 *
 * `menuIds` 排在 `status` **之后**（`@Serialized` 属性在 Jimmer 里排在普通标量之后），
 * 与读侧同一处坑。
 *
 * ## 三、`upsert` 的 `creator` 是**例外**
 *
 * `create` 走 `withWriteContext(includeCreator = true)`，`creator` 恒被上下文覆盖
 * （所以提交 `creatorId: 42` 在 `create` 上无效，实测 `p46`）；
 * `upsert` 走 `includeCreator = false`，`creator` 只在**提交过**时出现，
 * 且提交 `creator:{id:2,nickname:"X"}` 会**连带改写 `system_users`**（实测 `p53`）。
 *
 * ## 四、「加载过」是唯一判据
 *
 * 一个键出现与否只取决于两件事：属性**加载过**、值**非 `null`**（`NON_NULL` 序列化）。
 * 例外只有关联的 id 视图：`contactUserId` / `tenantPackageId` 在值为 `null` 时
 * 键仍在（它们是关联的 id 视图，不是可空标量）。
 */
/**
 * 租户行的标量序 —— `Tenant.kt` 的属性声明序，去掉 `id` / 两个时间 / 两个审计人。
 *
 * 顺序是**契约**（`JSON.stringify` 保序、对拍按字节比）。`name` / `status` 夹在
 * `expireTime` 与 `websites` 之间不是笔误，见文件头第二节。
 */
export const TENANT_WRITE_SCALARS = [
  'accountCount', 'contactMobile', 'contactName', 'expireTime', 'name', 'status', 'websites',
] as const

/** 套餐行的标量序 —— `TenantPackage.kt` 的声明序。`menuIds` 在 `status` 之后。 */
export const PACKAGE_WRITE_SCALARS = ['name', 'remark', 'status', 'menuIds'] as const

/**
 * 联系人用户行的标量序 —— `SystemUser.kt` 的属性声明序，去掉 `id` / 两个时间 /
 * 两个审计人 / 四个关联（`depts` / `currentArea` / `roles` / `posts`）与 `deptName`。
 *
 * `password` 在表里：它是在**关联内**提交时可写的（实测 `p60` 提交
 * `contactUser:{id:2,password:"PW60"}` 真的落库），与部门侧「关联内 `password`
 * 被 Jimmer 拦掉」的结论**相反**。两处都是实测，不要统一。
 */
export const USER_WRITE_SCALARS = [
  'avatar', 'detailAddress', 'email', 'entryDate', 'idCard', 'loginDate', 'loginIp',
  'mobile', 'nation', 'nativePlace', 'nickname', 'password', 'realname', 'remark',
  'sex', 'status', 'tenantId', 'userType', 'username', 'workNo',
] as const

/**
 * 一个已加载的关联。
 *
 * 三态，与 Jimmer 的三种「加载状态」逐一对应：
 *
 * | 状态 | `id` | `node` | 响应 |
 * | --- | --- | --- | --- |
 * | 加载了、目标是 `null` | `null` | 无 | 键**缺失**（`NON_NULL`），但 `<name>Id` 写 `null` |
 * | 只加载了主键 | 字符串 | 无 | **裸 id 字符串** |
 * | 加载了整对象 | 字符串 | 有 | 内联对象 |
 *
 * 第二行就是 `IdOnlySerializerModifier` 的效果（实测 `p42`：
 * `contactUser:{id:2}` → `"contactUser":"2"`）。
 */
export interface TenantWriteRefView {
  readonly id: string | null
  readonly node?: Readonly<Record<string, unknown>>
}

/** `writeView` 的入参：一次写之后「哪些属性被加载了」。 */
export interface TenantWriteViewInput {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  /** `create` / `upsert` / `update` 都被上下文覆盖成当前用户；没有登录上下文时是 `null`。 */
  readonly updater?: TenantWriteRefView | undefined
  /** `create` 恒有；`upsert` 只在提交过 `creator`/`creatorId` 时才有。 */
  readonly creator?: TenantWriteRefView | undefined
  /** 提交过的标量（键是属性名，值已经是响应里的形状）。 */
  readonly scalars: ReadonlyMap<string, unknown>
  readonly contactUser?: TenantWriteRefView | undefined
  readonly tenantPackage?: TenantWriteRefView | undefined
  /** `common_status` 的翻译；查不到时**不传**（键缺失，不是空串）。 */
  readonly statusDictText?: string | undefined
}

/**
 * 租户行 → `modifiedEntity` 的 JSON 对象。键序见文件头第二节。
 *
 * 返回值用 `Record<string, unknown>` 而不是 `TenantView`：写响应的键集是**动态**的
 * （提交了才有），声明成接口会逼着每个键都写成 `| undefined`，而「键在不在」
 * 正是这里要断言的东西 —— 那在类型上是同一件事，在测试里是两件事。
 */
export function tenantWriteViewOf(input: TenantWriteViewInput): Record<string, unknown> {
  const view: Record<string, unknown> = {
    id: input.id,
    createTime: input.createTime,
    updateTime: input.updateTime,
  }
  appendRef(view, 'updater', input.updater)
  appendRef(view, 'creator', input.creator)
  appendScalars(view, input.scalars, TENANT_WRITE_SCALARS)
  appendRef(view, 'contactUser', input.contactUser)
  appendRef(view, 'tenantPackage', input.tenantPackage)
  // 关联的 id 视图段：按 `Tenant.kt` 的关联声明序（`contactUser` 在 `tenantPackage` 前，
  // `updater` / `creator` 来自 `BaseAudit`、排在最前）。
  appendRefId(view, 'updater', input.updater)
  appendRefId(view, 'creator', input.creator)
  appendRefId(view, 'contactUser', input.contactUser)
  appendRefId(view, 'tenantPackage', input.tenantPackage)
  if (input.statusDictText !== undefined) {
    view.status_dictText = input.statusDictText
  }
  return view
}

/** 套餐行 → `modifiedEntity`。`menuIds` 在 `status` 之后（见文件头第二节末）。 */
export function packageWriteViewOf(input: TenantWriteViewInput): Record<string, unknown> {
  const view: Record<string, unknown> = {
    id: input.id,
    createTime: input.createTime,
    updateTime: input.updateTime,
  }
  appendRef(view, 'updater', input.updater)
  appendRef(view, 'creator', input.creator)
  appendScalars(view, input.scalars, PACKAGE_WRITE_SCALARS)
  appendRefId(view, 'updater', input.updater)
  appendRefId(view, 'creator', input.creator)
  if (input.statusDictText !== undefined) {
    view.status_dictText = input.statusDictText
  }
  return view
}

/**
 * 联系人用户行 → 内联对象。
 *
 * 形状来自「`SystemUser` 的声明序、只保留提交过的键」。182 实测（`p83`，一次提交
 * 全部 20 个标量 + 四个关联）的键序逐字是：
 *
 * ```
 * id, createTime, updateTime, updater, creator, avatar, detailAddress, email,
 * entryDate, idCard, loginDate, loginIp, mobile, nation, nativePlace, nickname,
 * password, realname, remark, sex, status, tenantId, userType, username, workNo,
 * depts, currentArea, roles, posts,
 * updaterId, creatorId, deptIds, currentAreaId, roleIds, postIds,
 * sex_dictText, status_dictText
 * ```
 *
 * 两处只有实测才知道：
 *
 * 1. **四个关联的 id 视图按关联声明序排**：`updaterId` / `creatorId`（`BaseAudit`）
 *    → `deptIds` → `currentAreaId` → `roleIds` → `postIds`。`deptIds` 排在
 *    `currentAreaId` 之前不是字母序，是 `SystemUser.kt` 里 `depts` 声明在
 *    `currentArea` 之前。
 * 2. **`..._dictText` 双字典次序固定 `sex_dictText` 在前**：生成器按属性声明序遍历，
 *    `SystemUser.kt` 里 `sex` 在 `status` 之前。
 *
 * `password` 会出现在这里：关联内提交 `password` **真的落库**（实测 `p60`），
 * 与部门侧「`personInCharge.password` 被 Jimmer 拦掉」的结论相反。两处都是实测。
 */
export function tenantUserWriteViewOf(input: {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  /** 提交过的标量，外加两个审计关联（键是 `updater` / `creator`）。 */
  readonly scalars: ReadonlyMap<string, unknown>
  /** 提交过的关联，按 `SystemUser.kt` 的声明序：`depts` → `currentArea` → `roles` → `posts`。 */
  readonly associations: readonly TenantUserAssociationView[]
  readonly sexDictText?: string | undefined
  readonly statusDictText?: string | undefined
}): Record<string, unknown> {
  const view: Record<string, unknown> = {
    id: input.id,
    createTime: input.createTime,
    updateTime: input.updateTime,
  }
  const updater = input.scalars.get('updater') as TenantWriteRefView | undefined
  const creator = input.scalars.get('creator') as TenantWriteRefView | undefined
  appendRef(view, 'updater', updater)
  appendRef(view, 'creator', creator)
  appendScalars(view, input.scalars, USER_WRITE_SCALARS)
  for (const association of input.associations) {
    appendUserAssociation(view, association)
  }
  // 关联的 id 视图段：两个审计人来自 `BaseAudit`，四个业务关联按声明序。
  appendRefId(view, 'updater', updater)
  appendRefId(view, 'creator', creator)
  for (const association of input.associations) {
    view[association.idName] = association.id
  }
  if (input.sexDictText !== undefined) {
    view.sex_dictText = input.sexDictText
  }
  if (input.statusDictText !== undefined) {
    view.status_dictText = input.statusDictText
  }
  return view
}

/**
 * 一个用户关联在响应里的两格：值（`depts`）与 id 视图（`deptIds`）。
 *
 * 六个关联的写法**互不相同**，全是实测（`p97` / `p93`）：
 *
 * | 提交 | 值那一格 | id 视图那一格 |
 * | --- | --- | --- |
 * | `roles: [{"id":2}]` | `["2"]`（裸 id 数组） | `roleIds: ["2"]` |
 * | `roles: [{"id":2,"name":"R"}]` | `[{"id":"2","createTime":…,"updateTime":…,"name":"R"}]` | `roleIds: ["2"]` |
 * | `currentArea: {"id":5}` | `"5"`（裸 id 字符串） | `currentAreaId: "5"` |
 * | `roleIds: []` | `roles: []` | `roleIds: []` |
 * | 没提交 | 两格都**缺失** | 两格都**缺失** |
 */
export interface TenantUserAssociationView {
  /** 值那一格的键：`depts` / `currentArea` / `roles` / `posts`。 */
  readonly name: string
  /** id 视图那一格的键：`deptIds` / `currentAreaId` / `roleIds` / `postIds`。 */
  readonly idName: string
  /** id 视图的值；单值关联是字符串，集合关联是去重后的 id 列表，空集合是 `[]`。 */
  readonly id: string | readonly string[]
  /** 集合关联的值列表（元素可能是内联对象）；单值关联不填。 */
  readonly values?: readonly (string | Readonly<Record<string, unknown>>)[] | undefined
  /** 单值关联的值（裸 id 或内联对象）；集合关联不填。 */
  readonly node?: TenantWriteRefView | undefined
}

function appendUserAssociation(
  view: Record<string, unknown>,
  association: TenantUserAssociationView,
): void {
  if (association.values !== undefined) {
    view[association.name] = association.values
    return
  }
  if (association.node !== undefined) {
    appendRef(view, association.name, association.node)
  }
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
 * 来自 `IdOnlySerializerModifier`：`ImmutableObjects.isIdOnly(value)` 为真就写 id。
 * 182 实测 `create {contactUser:{id:2}}` 的响应是 `"contactUser":"2"`，
 * 而 `create {contactUser:{id:2,nickname:"X"}}` 是对象。
 */
function appendRef(
  view: Record<string, unknown>,
  name: string,
  ref: TenantWriteRefView | undefined,
): void {
  if (ref === undefined) {
    return
  }
  if (ref.node === undefined) {
    // 主键为空 = 关联被显式清空：`NON_NULL` 序列化写成「键缺失」，
    // 只有 `<name>Id`（由 `appendRefId` 补）会真的出现 `null`。
    if (ref.id !== null) {
      view[name] = ref.id
    }
    return
  }
  view[name] = ref.node
}

/** 关联的 id 视图（`<name>Id`）：只要关联被加载过就写，值为 `null` 时也写。 */
function appendRefId(
  view: Record<string, unknown>,
  name: string,
  ref: TenantWriteRefView | undefined,
): void {
  if (ref === undefined) {
    return
  }
  view[`${name}Id`] = ref.id
}
