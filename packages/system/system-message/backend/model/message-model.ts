/**
 * `system/message` 的**模型层**：行形状、DTO 与写入形状。
 *
 * 与 Kotlin `generated/entity` + `generated/dto` 同一位置、同一职责 —— 只描述
 * 「数据长什么样」，没有业务判断、没有库访问。读侧与写侧都从这里取类型。
 *
 * ## 三组基址，**五套**形状
 *
 * | 基址 | Kotlin | 形状来源 | null 怎么处理 |
 * | --- | --- | --- | --- |
 * | `/system/user-message` 手写端点 | `MessageServiceImpl` → `UserMessageOutput` | 手写 DTO | **每个可空键都在，值为 `null`** |
 * | `/system/user-message` 通用 CRUD | `CrudController<UserMessage>` → `UserMessage` 实体 | Jimmer 实体序列化 | 可空键**整键缺失** |
 * | `/system/notify-template` | `CrudController<NotifyTemplate>` | 同上 | 整键缺失 |
 * | `/system/notice` | `CrudController<Notice>` | 同上 | 整键缺失 |
 * | `/system/notice/publish` | `NoticePublishingServiceImpl` → `Notice` + 三组关联 | 实体 + `fetchPaths` | 整键缺失 |
 *
 * 前两行是**同一张表、两个完全不同的响应**，这不是笔误：
 *
 * ```
 * GET /system/user-message/page   → 17 个键，可空键给 null，一个 *_dictText 都没有
 * GET /system/user-message/list   → 15 个键，可空键整键缺失，三个 *_dictText 有（查得到时）
 * ```
 *
 * 原因在 JVM 上：`/page` 回的是 `UserMessagePageOutput`（一个**没有** `@Dict`
 * 属性的 DTO 包着一个 `List<UserMessageOutput>`），KSP 只为「自己带 `@Dict` 属性」
 * 的类型生成 `DictionaryObjectTranslator`，而**泛型容器属性不算可遍历**
 * （`DictionaryTranslatorSourceGenerator` 的 `traversable` 判据）。于是
 * `UserMessagePageOutput` 没有 translator、整棵树一个翻译都不加。
 * `GET /system/user-message/get` 回的是 `UserMessageOutput` 本身 —— 它有
 * `@Dict`，于是它**和它里面嵌套的** `user.sex` / `user.status` / `depts.status`
 * 全都翻译。
 *
 * 把两套合成一个类型，必然要么让 `/page` 多出 `type_dictText`，要么让 `/get`
 * 少一个 —— 两种偏差都只在逐字节对拍里看得见。
 */

/** 消息类型筛选值：`all` 表示不筛（`MessageConstants.ALL_MESSAGE_TYPE`）。 */
export const ALL_MESSAGE_TYPE = 'all'

/** 平台超级管理员角色编码（`MessageConstants.SUPER_ADMIN_ROLE_CODE`）。 */
export const SUPER_ADMIN_ROLE_CODE = 'super_admin'

/** 通用业务错误码（`MessageConstants.COMMON_BUSINESS_ERROR_CODE` = 1002000999）。 */
export const COMMON_BUSINESS_ERROR_CODE = 1002000999

/** 公告发布不了时的错误码（`MessageConstants.NOTICE_NOT_FOUND_ERROR_CODE`，同值）。 */
export const NOTICE_NOT_FOUND_ERROR_CODE = 1002000999

/** 公告消息类型兜底（`MessageConstants.ANNOUNCEMENT_TYPE`）。 */
export const ANNOUNCEMENT_TYPE = 'announcement'

/** 巡检业务消息类型（`MessageConstants.INSPECTION_MESSAGE_TYPE`，`/tabs` 里被排除）。 */
export const INSPECTION_MESSAGE_TYPE = 'inspection'

/** 已发布状态（`system_notice_publish_status` 字典的 `'1'`）。 */
export const PUBLISHED_STATUS = '1'

/** 默认分页大小（`UserMessageController` 的 `DEFAULT_PAGE_SIZE`）。 */
export const DEFAULT_PAGE_SIZE = 10

/** 默认未读列表大小（`UserMessageController` 的 `DEFAULT_UNREAD_LIST_SIZE`）。 */
export const DEFAULT_UNREAD_LIST_SIZE = 10

/**
 * 把 `type` 查询参数折成 `types` 列表。
 *
 * Kotlin 的 `resolveMessageTypes`：
 *
 * ```kotlin
 * type.trim().takeIf { it.isNotEmpty() && it != ALL_MESSAGE_TYPE }?.let(::listOf)
 * ```
 *
 * 三条都要照抄，且**顺序**是可见行为：
 * 1. 先 `trim()` —— `"?type=%20"` 等价于没传（回 `null` 不筛），不是 `valueIn ['']`；
 * 2. 空串回 `null`；
 * 3. `all` 回 `null`。
 *
 * 只写 `type === 'all' ? null : [type]` 会让 `?type=`（空串）变成 `valueIn ['']` ——
 * 结果从「全量」变成「空集」，而两者在页面上一个是「全部消息」、一个是「没有消息」。
 */
export function resolveMessageTypes(type: string | null | undefined): string[] | null {
  if (type === null || type === undefined) return null
  const trimmed = type.trim()
  if (trimmed.length === 0 || trimmed === ALL_MESSAGE_TYPE) return null
  return [trimmed]
}

// ── 嵌套对象（`user` / `depts` / `roles` / `posts`）─────────────────────────

/**
 * 一条公告的接收用户（`SystemUser` 全标量 − `password`）。
 *
 * JVM 侧形状由契约的 `fetchPaths` 给：`users.*` = `allScalarFields()`，
 * `excludePaths: ["password"]` 减掉密码。二十一个标量**一个都不能少**：
 * 少投影一列不会报错，只会让某个真实用户填过的字段静默消失。
 *
 * `status_dictText` / `sex_dictText` 是 `@get:Dict`，查不到就缺键。
 */
export interface UserRefView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly avatar?: string
  readonly detailAddress?: string
  readonly email?: string
  readonly entryDate?: string
  readonly idCard?: string
  readonly loginDate?: string
  readonly loginIp?: string
  readonly mobile?: string
  readonly nation?: string
  readonly nativePlace?: string
  readonly nickname?: string
  readonly realname?: string
  readonly remark?: string
  readonly sex?: string
  readonly status: number
  readonly tenantId?: string
  readonly userType: number
  readonly username: string
  readonly workNo?: string
  readonly sex_dictText?: string
  readonly status_dictText?: string
}

/**
 * 消息 DTO 里嵌套的 `user`（`fetchPaths: user.*, user.currentAreaId, user.deptIds,
 * user.depts.name`）。
 *
 * 与 {@link UserRefView} **不同**：多 `depts` / `deptIds` / `currentAreaId`，
 * 少 `roles` / `posts` / `roleIds` / `postIds` / `deptName`。混用会让公告的
 * `users[]` 凭空多出 `depts` 数组（罚站式差异，只在对拍里看得见）。
 */
export interface MessageUserView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly avatar?: string
  readonly detailAddress?: string
  readonly email?: string
  readonly entryDate?: string
  readonly idCard?: string
  readonly loginDate?: string
  readonly loginIp?: string
  readonly mobile?: string
  readonly nation?: string
  readonly nativePlace?: string
  readonly nickname?: string
  readonly realname?: string
  readonly remark?: string
  readonly sex?: string
  readonly status: number
  readonly tenantId?: string
  readonly userType: number
  readonly username: string
  readonly workNo?: string
  readonly depts: readonly DeptRefView[]
  readonly deptIds: readonly string[]
  /** 当前地区：`fetchPaths` 里只有 `user.currentAreaId`，所以这里恒为 `null`。 */
  readonly currentAreaId: null
  readonly sex_dictText?: string
  readonly status_dictText?: string
}

/** 一条公告/消息里嵌套的部门（`SystemDept` 全标量，关联列 `parent`/`leaderUser` 不在）。 */
export interface DeptRefView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly email?: string
  readonly leafFlag: boolean
  readonly name?: string
  readonly phone?: string
  readonly sort?: number
  readonly status: number
  readonly tenantId?: string
  readonly status_dictText?: string
}

/** 一条公告里嵌套的角色（`SystemRole` 全标量）。 */
export interface RoleRefView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly code: string
  /** JVM 的 `NON_NULL` 序列化：数据库为 NULL 时整键缺席，显式 0 / 空串仍保留。 */
  readonly dataScope?: number
  readonly name?: string
  readonly remark?: string
  /** `@Serialized Set<Long>`；NULL 时缺键，空数组仍出现。元素可能是 `null`。 */
  readonly dataScopeDeptIds?: readonly (string | null)[]
  readonly sort?: number
  readonly status: number
  readonly tenantId?: string
  readonly type?: number
  readonly status_dictText?: string
}

/**
 * `UserMessage.params` 读出来的对象（`@Serialized Map<String, String>`）。
 *
 * 值是 `String` 或字面量 `null` —— **不是** `string`。库里 `jsonb` 那一格可能是
 * 真正的 JSON `null`（`{"a":null}`），而 `{"a":null}` 与 `{"a":""}` 在
 * 「按 `params` 过滤」这条路径上结果不同（前者与任何提交值都不等）。折成 `''`
 * 会让两条路分叉，所以值类型保留 `null`。
 */
export type MessageParams = Readonly<Record<string, string | null>>

// ── /system/user-message 手写端点（DTO 形状）───────────────────────────────

/**
 * `UserMessageOutput` 的**标量骨架**（手写 DTO，`null` 恒出现）。
 *
 * 键序逐字（182 实测，`GET /system/user-message/get?id=<全字段行>`）：
 * `id, createTime, updateTime, updater, creator, tenantId, user, type, sourceId,
 * urgentStatus, title, content, params, readTime, publisherDeptNames,
 * recipientDeptNames, readStatus`，之后才是 `type_dictText` / `urgentStatus_dictText` /
 * `readStatus_dictText`（只在查得到标签时出现，顺序 = `@Dict` 声明序）。
 */
export interface UserMessageDetailView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string | null
  readonly updater: string | null
  readonly creator: string | null
  readonly tenantId: string | null
  readonly user: MessageUserView | null
  readonly type: string
  readonly sourceId: string | null
  readonly urgentStatus: string | null
  readonly title: string | null
  readonly content: string | null
  readonly params: MessageParams | null
  readonly readTime: string | null
  readonly publisherDeptNames: readonly string[]
  readonly recipientDeptNames: readonly string[]
  readonly readStatus: boolean
  readonly type_dictText?: string
  readonly urgentStatus_dictText?: string
  readonly readStatus_dictText?: string
}

/**
 * `GET /system/user-message/page` 的行：与 {@link UserMessageDetailView} **同一批键**
 * 但**一个 `*_dictText` 都没有**。
 *
 * 理由见文件头：`UserMessagePageOutput` 没有 KSP translator，所以整棵树不翻译。
 * 这包括嵌套的 `user.sex_dictText` / `user.status_dictText` 与
 * `user.depts[].status_dictText` —— 它们在 `/page` 上**全都不存在**，
 * 而在 `/get` 与 `/get-unread-list` 上都存在。
 */
export interface UserMessagePageRowView extends Omit<UserMessageDetailView, 'type_dictText' | 'urgentStatus_dictText' | 'readStatus_dictText'> {
  /** `/page` 的 `user` 是**不翻译**的那一份（`sex_dictText`/`status_dictText` 缺键）。 */
  readonly user: MessageUserPageView | null
}

/** `/page` 里的 `user`：与 {@link MessageUserView} 同形，但没有两个 `*_dictText`。 */
export type MessageUserPageView = Omit<MessageUserView, 'sex_dictText' | 'status_dictText'>
  & { readonly depts: readonly DeptPageRefView[] }

/** `/page` 里的 `depts[]`：没有 `status_dictText`。 */
export type DeptPageRefView = Omit<DeptRefView, 'status_dictText'>

/**
 * 分页结果（`UserMessagePageOutput`）。
 *
 * `total` 是**字符串**：Kotlin 上 `@get:JsonSerialize(using = ToStringSerializer::class)`。
 * 写成 `number` 会让 19 位计数在 JS 里丢精度，而前端 `total` 是直接渲染的。
 */
export interface UserMessagePage {
  readonly list: readonly UserMessagePageRowView[]
  readonly total: string
}

/** 一个消息页签（`MessageTabOutput`）。`type === 'all'` 那一条的 `unreadCount` 是各类型之和。 */
export interface MessageTabView {
  readonly type: string
  readonly unreadCount: string
  readonly type_dictText?: string
}

/**
 * 分页查询条件（`UserMessagePageInput`）。
 *
 * `userId` / `tenantId` 由 Controller 从登录主体取，**不接受客户端传** ——
 * 这是越权边界：让请求参数能指定 `userId` 就等于允许读别人的站内信。
 */
export interface UserMessagePageQuery {
  readonly userId: string
  readonly tenantId: string | null
  readonly types: readonly string[] | null
  readonly keyword: string | null
  readonly readStatus: boolean | null
  readonly createTimeStart: string | null
  readonly createTimeEnd: string | null
  readonly pageNo: number
  readonly pageSize: number
}

/** 模板通知发送输入（`NotifyTemplateSendInput`）。 */
export interface NotifyTemplateSendInput {
  readonly userId?: string | null
  readonly templateCode?: string | null
  readonly templateParams?: Readonly<Record<string, unknown>>
}

// ── /system/user-message 通用 CRUD（实体形状：可空键整键缺失）───────────────

/**
 * `GET /system/user-message/list` 一类（六个别名）的行。
 *
 * 键序逐字（182 实测）：
 * `id, createTime, updateTime, content, readStatus, readTime, sourceId, tenantId,
 * title, type, urgentStatus, params, user, userId, readStatus_dictText,
 * type_dictText, urgentStatus_dictText` —— 可空标量整键缺失，`userId` 是
 * **`@IdView`**，无论有没有关联都会出现（关联为空时给 `null`）。
 */
export interface UserMessageEntityView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly updater?: string
  readonly creator?: string
  readonly content?: string
  readonly readStatus: boolean
  readonly readTime?: string
  readonly sourceId?: string
  readonly tenantId?: string
  readonly title?: string
  readonly type: string
  readonly urgentStatus?: string
  readonly params?: MessageParams
  readonly user?: MessageUserView
  readonly userId: string | null
  readonly readStatus_dictText?: string
  readonly type_dictText?: string
  readonly urgentStatus_dictText?: string
}

// ── /system/notify-template ────────────────────────────────────────────────

/**
 * 通知模板行（`NotifyTemplate` 实体 + 通用 CRUD 的投影）。
 *
 * 注意 `params` 是 `(string | null)[]`（`@Serialized val params: List<String>?`，
 * 元素可以是 `null`），
 * 不是 `UserMessage.params` 那个 `Map<String, String>` —— 两个同名不同型的属性
 * 在同一个模块里，照抄另一个会得到一个能编译但语义错的实现。
 *
 * `code_dictText` 查的是 `system_user_message_type`（`@get:Dict`），
 * 而真库里这个字典**一行都没有** → 只有静态目录能翻 —— `notice` 翻得出「通知」、
 * `zzProbeCode` 翻不出（整键缺失）。
 */
export interface NotifyTemplateView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly updater?: string
  readonly creator?: string
  readonly code: string
  readonly content: string
  readonly name?: string
  readonly remark?: string
  readonly status: number
  readonly params?: readonly (string | null)[]
  readonly code_dictText?: string
  readonly status_dictText?: string
}

/** 通知模板分页结果（通用 CRUD 形状：`list` + 字符串 `total`）。 */
export interface NotifyTemplatePage {
  readonly list: readonly NotifyTemplateView[]
  readonly total: string
}

// ── /system/notice ────────────────────────────────────────────────────────

/**
 * 公公告行（`Notice` 实体 + 通用 CRUD 的投影）。
 *
 * 键序逐字（182 实测）：
 * `id, createTime, updateTime, content, endTime, level, messageType, publishStatus,
 * publishedTime, publisherDept, startTime, tenantId, title, users, depts, roles,
 * userIds, deptIds, roleIds, level_dictText, messageType_dictText, publishStatus_dictText`。
 *
 * `users` / `depts` / `roles` 是**完整对象数组**，`userIds` / `deptIds` / `roleIds`
 * 是平铺 id 字符串数组 —— 两组都在，且 `*Ids` 恒出现（空数组也不缺）。
 */
export interface NoticeView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly updater?: string
  readonly creator?: string
  readonly content?: string
  readonly endTime?: string
  readonly level?: string
  readonly messageType: string
  readonly publishStatus: string
  readonly publishedTime?: string
  readonly publisherDept?: string
  readonly startTime?: string
  readonly tenantId?: string
  readonly title: string
  readonly users: readonly UserRefView[]
  readonly depts: readonly DeptRefView[]
  readonly roles: readonly RoleRefView[]
  readonly userIds: readonly string[]
  readonly deptIds: readonly string[]
  readonly roleIds: readonly string[]
  readonly level_dictText?: string
  readonly messageType_dictText?: string
  readonly publishStatus_dictText?: string
}

/** 公告分页结果（通用 CRUD 形状）。 */
export interface NoticePage {
  readonly list: readonly NoticeView[]
  readonly total: string
}

/**
 * `POST /system/notice/publish` 的响应 —— **与 {@link NoticeView} 不是同一份**。
 *
 * 三点差别都是 182 实跑出来的：
 *
 * 1. **没有** `updater` / `creator` / `updaterId` / `creatorId` 四个键
 *    （读侧与写侧都有它们，`publish` 回的是 `findNotice(id)` 重新取的那份视图不带审计人）；
 * 2. 六个 `users` / `userIds` / `depts` / `deptIds` / `roles` / `roleIds` **值恒相同**，
 *    都是「`system_notice_scope` 里这条公告的 `scope_id` 按 `id` 升序」——
 *    于是它按 `dept → role → user` 的插入序排列、**不去重**，而且是**字符串数组**
 *    （不是对象数组）。这不是笔误：Jimmer 的 `modifiedEntity` 把三组关联都当成
 *    「id 集合」序列化，取的是同一个边表查询结果。
 * 3. 三个 `*_dictText` 仍然在（与读侧同序）。
 */
export interface NoticePublishView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly content?: string
  readonly endTime?: string
  readonly level?: string
  readonly messageType: string
  readonly publishStatus: string
  readonly publishedTime?: string
  readonly publisherDept?: string
  readonly startTime?: string
  readonly tenantId?: string
  readonly title: string
  readonly users: readonly string[]
  readonly depts: readonly string[]
  readonly roles: readonly string[]
  readonly userIds: readonly string[]
  readonly deptIds: readonly string[]
  readonly roleIds: readonly string[]
  readonly level_dictText?: string
  readonly messageType_dictText?: string
  readonly publishStatus_dictText?: string
}

// ── 写侧形状 ──────────────────────────────────────────────────────────────

/** 提交给写端点的条件集合：参数名 → 原始字符串值（与 `system-post` 同形）。 */
export type MessageConditions = Readonly<Record<string, readonly string[]>>

/**
 * `modifiedEntity` 的写响应（`POST /system/notify-template/create` 等）。
 *
 * 与 `system-post` 的 `PostWriteView` 同一形状：头部五键 → 契约序标量 →
 * `updaterId` / `creatorId` → `*_dictText`。**不是** {@link NotifyTemplateView} ——
 * 后者是读侧投影，两者对应 JVM 上两条不同的序列化路径。
 *
 * ## `params` 在这里是**原文**
 *
 * 读侧投影把 `jsonb` 解析成 `string[]`、写响应回的是提交的那份草稿。提交什么回什么，
 * 不解析、不重整 —— 于是它在这里的类型是 `unknown`。
 */
export interface NotifyTemplateWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly updater?: string
  readonly creator?: string
  readonly code?: string
  readonly content?: string
  readonly name?: string | null
  readonly remark?: string | null
  readonly status?: number
  readonly params?: unknown
  readonly updaterId?: string
  readonly creatorId?: string | null
  readonly code_dictText?: string
  readonly status_dictText?: string
}

/**
 * 公告的写响应（`POST /system/notice/create` 等）。
 *
 * 比模板多三组关联：`users`/`userIds`、`depts`/`deptIds`、`roles`/`roleIds`。
 * 182 实测带 `users:[{id:1}]` 的 create 回
 * `…,"title":"T","users":["1"],"updaterId":"1","creatorId":"1","userIds":["1"],…`
 * —— 注意 **`userIds` 排在 `creatorId` 之后**，而 `users` 排在业务标量之后。
 * 这个不对称是 Jimmer `modifiedEntity` 的属性序，不是笔误。
 */
export interface NoticeWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly updater?: string
  readonly creator?: string
  readonly content?: string | null
  readonly endTime?: string | null
  readonly level?: string | null
  readonly messageType?: string
  readonly publishStatus?: string
  readonly publishedTime?: string | null
  readonly publisherDept?: string | null
  readonly startTime?: string | null
  readonly tenantId?: string
  readonly title?: string
  readonly users?: readonly string[]
  readonly depts?: readonly string[]
  readonly roles?: readonly string[]
  readonly updaterId?: string
  readonly creatorId?: string | null
  readonly userIds?: readonly string[]
  readonly deptIds?: readonly string[]
  readonly roleIds?: readonly string[]
  readonly level_dictText?: string
  readonly messageType_dictText?: string
  readonly publishStatus_dictText?: string
}

/**
 * `user-message` 的写响应。
 *
 * 这个模块的 `create` / `upsert` 在 JVM 上**永远 400**（`userId` 是 `@IdView`，
 * 契约却把它标成 `required && createWritable` —— 没有任何可提交形态能满足），
 * 所以这个类型只服务 `update` 之后可能的回读；保留它是因为**校验失败**的路径
 * 必须能表达「本该回什么」，否则「永远 400」这件事在类型上无处安放。
 */
export interface UserMessageWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly updater?: string
  readonly creator?: string
  readonly content?: string | null
  readonly readStatus?: boolean
  readonly readTime?: string | null
  readonly sourceId?: string | null
  readonly tenantId?: string | null
  readonly title?: string | null
  readonly type?: string
  readonly urgentStatus?: string | null
  readonly params?: unknown
  readonly user?: MessageUserView
  readonly updaterId?: string
  readonly creatorId?: string | null
  readonly userId?: string | null
  readonly readStatus_dictText?: string
  readonly type_dictText?: string
  readonly urgentStatus_dictText?: string
}
