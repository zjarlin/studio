/**
 * `system/message` 的**读侧**：四个基址、三十个路径里所有读端点。
 *
 * | 基址 | 读端点 | 走哪条路 |
 * | --- | --- | --- |
 * | `/system/user-message` | `simple-list` 族 + `POST list-by-condition` | 通用 CRUD 的实体投影 |
 * | `/system/user-message` | `page` / `get` / `get-unread-list` | `MessageServiceImpl` 手写 DTO |
 * | `/system/notify-message` | 同 `user-message`（别名，同一张表） | 同上 |
 * | `/system/notice` | `simple-list` 族 / `page` / `get` / `list-by-condition` | 通用 CRUD + 三组关联 |
 * | `/system/notify-template` | 同上四类 | 通用 CRUD |
 *
 * ## 为什么同一个模型有两套完全不同的响应
 *
 * `UserMessage` 的契约里 `enabledOperations` 是
 * `CREATE,DELETE,DELETE_LIST,LIST_BY_CONDITION,SIMPLE_LIST,UPDATE,UPSERT`
 * —— **没有 `GET` 也没有 `PAGE`**。那两个端点是 `UserMessageController` 里
 * `installUserMessageEndpoints` 手写装上去的，所以它们的形状与通用 CRUD 不同：
 *
 * ```
 * GET /system/user-message/page   → 17 键，可空键给 null，一个 *_dictText 都没有
 * GET /system/user-message/list   → 可空键整键缺失，三个 *_dictText 有（查得到时）
 * ```
 *
 * 理由在 JVM：`/page` 回 `UserMessagePageOutput`（外层 DTO 没有 `@Dict` 属性），
 * KSP 只为「自己带 `@Dict` 属性」的类型生成 translator，而泛型容器属性不算可遍历，
 * 于是整棵树一个翻译都不加 —— 连嵌套的 `user.sex_dictText` 也没有。
 * 把两套合成一份视图，必然让一端多出或少掉键。
 *
 * ## 越权边界（这一条比形状更重要）
 *
 * `/page` `/get` `/unread-*` 四条的 `userId` 与 `tenantId` **一律来自登录主体**，
 * 请求参数里的同名键被完全忽略。让它可被覆盖就等于「传个 userId 就能读别人的站内信」。
 *
 * 通用 CRUD 那几条只叠 `tenantId`（`system_notice` / `system_user_message` /
 * `system_notify_template` 三张表的读都不按用户筛）。
 *
 * ## 排序（实测，不要「看起来整齐」地统一）
 *
 * | 端点 | ORDER BY |
 * | --- | --- |
 * | `simple-list` 一族（四基址） | **无**（数据库物理序） |
 * | `POST list-by-condition`（四基址） | `id DESC` |
 * | `GET /page`（notice / notify-template） | `id DESC` |
 * | `GET /page`（user-message，手写） | `createTime DESC, id DESC` |
 *
 * ## 分页四支（三模型同批实测，逐条一致）
 *
 * ```
 * 1. pageSize ∈ {-1, 0, 2147483647} → 全量，total = 真实行数（pageNo 任意）
 * 2. pageNo < 1                     → {list: [], total: '0'}   ← 在 pageSize < -1 之前判
 * 3. pageSize < -1                  → 400（JVM 文案 `offset is too big`，TS 用 `分页范围非法`）
 * 4. 其余                           → 越界页 {list: [], total: 真实}
 * ```
 *
 * 第 2 支在第 3 支之前是实测出来的：`pageSize=-2&pageNo=0` 是 200 空页，
 * 而 `pageSize=-2` 单独是 400。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import {
  containsPattern,
  dsl,
  GRM_DB,
  type Db,
  type FieldFilter,
  type QueryPort,
  type QueryPredicateBuilder,
} from '@zjarlin/tgm-ext/backend'
import { javaHashSetOrder, longSetOf } from '@zjarlin/entity-model/backend'
// `dsl` 只在 `where` 构造器里用到：`FieldFilter` 表达不了 `is null` 与跨列的 `or`。
// 必须从 `@zjarlin/grm-db/backend` 取，与表谓词共用同一份 core 实例，否则 AND/OR 静默失效。
import {
  boolOf,
  dateTimeText,
  entityFilters,
  type EntityFilterSpec,
  optional,
  optionalInt,
  optionalText,
  parameterFilters,
  parameterValues,
  type ParameterConditions,
  type QueryFilterSpec,
} from '@zjarlin/system-api/backend'
import {
  ALL_MESSAGE_TYPE,
  DEFAULT_UNREAD_LIST_SIZE,
  INSPECTION_MESSAGE_TYPE,
  type MessageTabView,
  type MessageUserPageView,
  type MessageUserView,
  type DeptPageRefView,
  type DeptRefView,
  type NoticePage,
  type NoticeView,
  type NotifyTemplatePage,
  type NotifyTemplateView,
  type RoleRefView,
  type UserMessageDetailView,
  type UserMessageEntityView,
  type UserMessagePage,
  type UserMessagePageQuery,
  type UserMessagePageRowView,
  type UserRefView,
} from '../model/message-model.ts'
import {
  COMMON_STATUS_DICT,
  configuredMessageTypesOf,
  dictionaryLabels,
  dictionaryPortOf,
  MESSAGE_TYPE_DICT,
  NOTICE_LEVEL_DICT,
  NOTICE_PUBLISH_STATUS_DICT,
  NOTICE_TYPE_DICT,
  READ_STATUS_DICT,
  USER_SEX_DICT,
} from '../model/message-dictionary.ts'
import { inject, Single } from '@zjarlin/cordis-ext/backend'

/**
 * 本服务需要的连接表面（收窄成 `Pick`，名单是枚举的）。
 *
 * | 成员 | 用来做什么 |
 * | --- | --- |
 * | `queries` | 池上谓词读：四个基址的全部读端点 |
 * | `selects` | 按**描述符**读：`system_user_dept` / `system_user_role` /
 *   `system_notice_scope` 三张建不出模型的表（复合主键 / 序列主键） |
 * | `query` | 角色接收对象要把 `jsonb` 原文取回；`data_scope_dept_ids` 的 19 位
 *   元素不能交给驱动先解析成 JS number。 |
 *
 * 写侧的成员列在这里是为了**一个类型覆盖两侧**：`MessageWriteService` 复用同一个
 * `Pick`，于是「读侧拿着事务开写」在类型上就不成立。
 */
export type MessageDbConnection = Pick<
  Db,
  | 'queries'
  | 'queriesIn'
  | 'selects'
  | 'selectsIn'
  | 'updatesIn'
  | 'insertsIn'
  | 'deletesIn'
  | 'modelNamed'
  | 'connection'
  | 'transaction'
  | 'query'
>

/** 模型名（`tgm-ext` 的 `modelNamed()` 口径，不是表名）。 */
const USER_MESSAGE_MODEL = 'UserMessage'
const NOTIFY_TEMPLATE_MODEL = 'NotifyTemplate'
const NOTICE_MODEL = 'Notice'
const NOTICE_SCOPE_MODEL = 'NoticeScope'
const USER_MODEL = 'SystemUser'
const DEPT_MODEL = 'SystemDept'
const USER_DEPT_MODEL = 'SystemUserDept'
const USER_ROLE_MODEL = 'SystemUserRole'
const DICT_DATA_MODEL = 'DictData'

/** 公告接收范围的三个 `scope_type` 取值（`system_notice_scope.scope_type`）。 */
const NOTICE_USER_SCOPE = 'notice_user'
const NOTICE_DEPT_SCOPE = 'notice_dept'
const NOTICE_ROLE_SCOPE = 'notice_role'

/**
 * `UserMessage` 的投影属性。
 *
 * 不含任何派生列 —— 那些在 Kotlin 上是 `@get:Dict` / 手写 DTO 字段，由本服务追加。
 * `params` 是 `Map<String, String>`（`@Serialized`），`jsonb` 列。
 */
const USER_MESSAGE_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'updater', 'creator', 'tenantId', 'userId',
  'type', 'sourceId', 'urgentStatus', 'title', 'content', 'params', 'readTime', 'readStatus',
]

/** `NotifyTemplate` 的投影属性（通用 CRUD 的标量面）。 */
const NOTIFY_TEMPLATE_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'code', 'content', 'name', 'remark', 'status', 'params',
]

/**
 * `Notice` 的投影属性。
 *
 * **不选 `updater` / `creator`**：契约 `MODEL:notice` 的 `fetchPaths` 里没有它们，
 * Jimmer 的 `allScalarFields()` 不含关联，实测响应里这两个键从不出现。
 */
const NOTICE_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'content', 'endTime', 'level', 'messageType',
  'publishStatus', 'publishedTime', 'publisherDept', 'startTime', 'tenantId', 'title',
]

/** `system_notice_scope` 的投影（边表，按描述符读）。 */
const NOTICE_SCOPE_PROPERTIES: readonly string[] = ['id', 'noticeId', 'scopeType', 'scopeId']

/**
 * 嵌套 `user` 的投影属性：`SystemUser` 全部标量 − `password`。
 *
 * 契约 `fetchPaths` 是 `user.*` + `user.currentAreaId` + `user.deptIds` +
 * `user.depts.name`，`excludePaths: ["user.password"]`。二十三个标量**一个都不能少**：
 * 少投影一列不会报错，只会让某个真实用户填过的字段静默消失。
 */
const USER_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'avatar', 'detailAddress', 'email', 'entryDate',
  'idCard', 'loginDate', 'loginIp', 'mobile', 'nation', 'nativePlace', 'nickname',
  'realname', 'remark', 'sex', 'status', 'tenantId', 'userType', 'username', 'workNo',
  'currentAreaId',
]

const USER_DEPT_PROPERTIES: readonly string[] = ['userId', 'deptId']

/** 嵌套 `depts[]`（`SystemDept` 全标量，关联列 `parent` / `leaderUser` 不在）。 */
const DEPT_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'email', 'leafFlag', 'name', 'phone', 'sort', 'status', 'tenantId',
]

/**
 * `userMessage` 的 `queryFields`（契约逐字，7 条）。
 *
 * `title` 是 **`LIKE`**（其余文本是 `EQ`），`readStatus` 是 **布尔** —— 于是
 * `?readStatus=TRUE` / `?readStatus=1` / `?readStatus=abc` 都是
 * `400 请求参数 readStatus 格式错误`（`convertToStrictBoolean` 只认小写 `true`/`false`）。
 *
 * ⚠️ 这与手写 `GET /page` 上的 `readStatus` **不是同一条判据**：那边是
 * `toBooleanStrict().getOrDefault(false)`，所以 `TRUE`/`1`/`abc` 都当 `false`
 * 而且永不 400。两处不能合并（见 {@link MessageReadService.page}）。
 */
const USER_MESSAGE_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'content', property: 'content', kind: 'text', errorName: 'content' },
  { parameter: 'readStatus', property: 'readStatus', kind: 'boolean', errorName: 'readStatus' },
  { parameter: 'readTime', property: 'readTime', kind: 'datetime', errorName: 'readTime' },
  { parameter: 'sourceId', property: 'sourceId', kind: 'long', errorName: 'sourceId' },
  { parameter: 'title', property: 'title', kind: 'like', errorName: 'title' },
  { parameter: 'type', property: 'type', kind: 'text', errorName: 'type' },
  { parameter: 'urgentStatus', property: 'urgentStatus', kind: 'text', errorName: 'urgentStatus' },
]

/**
 * `notifyTemplate` 的 `queryFields`（契约逐字，5 条，**全部 `EQ`**）。
 *
 * 契约里 `code` 的 `operator` 是 `EQ`（不是 `LIKE`）—— 与 `system-post` 的 `code`
 * 相反。照抄岗位那份会让 `?code=not` 命中 `notice`，而 JVM 只命中精确的 `not`。
 */
const NOTIFY_TEMPLATE_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'code', property: 'code', kind: 'text', errorName: 'code' },
  { parameter: 'content', property: 'content', kind: 'text', errorName: 'content' },
  { parameter: 'name', property: 'name', kind: 'text', errorName: 'name' },
  { parameter: 'remark', property: 'remark', kind: 'text', errorName: 'remark' },
  { parameter: 'status', property: 'status', kind: 'int', errorName: 'status' },
]

/**
 * `notice` 的 `queryFields`，**顺序即报错序**（契约逐字，9 条）。
 *
 * `publishStatus` 不是普通条件：契约给的 `operator` 是 `STATE_SWITCH`，
 * `stateCases` = `[{0, IS_NULL}, {1, IS_NOT_NULL}]`，绑的列是 **`publishedTime`**
 * （不是 `publishStatus` 自己）。所以它在 {@link noticeConditions} 里单独一支，
 * 但**位置**必须留在 `messageType` 与 `publishedTime` 之间 —— 两个参数都非法时，
 * 先报靠前的那个。
 */
const NOTICE_QUERY_ORDER: readonly (
  | { readonly kind: 'filter'; readonly spec: QueryFilterSpec }
  | { readonly kind: 'stateSwitch' }
)[] = [
  { kind: 'filter', spec: { parameter: 'content', property: 'content', kind: 'text', errorName: 'content' } },
  { kind: 'filter', spec: { parameter: 'endTime', property: 'endTime', kind: 'datetime', errorName: 'endTime' } },
  { kind: 'filter', spec: { parameter: 'level', property: 'level', kind: 'text', errorName: 'level' } },
  { kind: 'filter', spec: { parameter: 'messageType', property: 'messageType', kind: 'text', errorName: 'messageType' } },
  { kind: 'stateSwitch' },
  { kind: 'filter', spec: { parameter: 'publishedTime', property: 'publishedTime', kind: 'datetime', errorName: 'publishedTime' } },
  { kind: 'filter', spec: { parameter: 'publisherDept', property: 'publisherDept', kind: 'text', errorName: 'publisherDept' } },
  { kind: 'filter', spec: { parameter: 'startTime', property: 'startTime', kind: 'datetime', errorName: 'startTime' } },
  { kind: 'filter', spec: { parameter: 'title', property: 'title', kind: 'like', errorName: 'title' } },
]

/**
 * `userMessage` 的 `POST list-by-condition` 判据（Jimmer `buildCondition`）。
 *
 * 文本标量全是 **`contains`**（不 trim）：实测 `{"title":"NAME"}` 命中 1 行、
 * `{"urgentStatus":"norm"}` 命中 2 行。
 *
 * `userId` 登记 `ignored: 'long'`：它是 `@IdView`，`supportsEntityCondition()` 跳过它
 * —— 实测 `{"userId":1}` / `{"userId":[1]}` / `{"userId":null}` 结果完全相同（8 行，
 * 完全不影响），但 `{"userId":[1]}` 的形状在 `assertIgnoredShape` 里仍是 400。
 *
 * `params` **不登记**（既不 scalars 也不 ignored）：它走内存过滤
 * （`Map<String,String>` 的整表相等，见 {@link messageParamsEquals}）。
 * 登记成 ignored 会让 `{"params":"x"}` 静默通过，而 JVM 是 400。
 */
const USER_MESSAGE_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    readTime: { property: 'readTime', kind: 'datetime' },
    sourceId: { property: 'sourceId', kind: 'long' },
    content: { property: 'content', kind: 'text' },
    title: { property: 'title', kind: 'text' },
    type: { property: 'type', kind: 'text' },
    urgentStatus: { property: 'urgentStatus', kind: 'text' },
    readStatus: { property: 'readStatus', kind: 'boolean' },
    tenantId: { property: 'tenantId', kind: 'long' },
  },
  ignored: {
    // 四条关联 / id 视图：形状错了仍要 400，所以必须登记。
    user: 'association',
    updater: 'association',
    creator: 'association',
    userId: 'long',
    // `updaterId` / `creatorId` 是 Jimmer 为两个关联生成的 `@IdView` 属性 ——
    // 它们不在契约 JSON 的 `properties` 里（契约里只有 `updater` / `creator`），
    // 但真实模型上有，实测 `{"updaterId":"abc"}` 是 400。
    updaterId: 'long',
    creatorId: 'long',
  },
}

/** `notifyTemplate` 的 `POST list-by-condition` 判据。 */
const NOTIFY_TEMPLATE_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    code: { property: 'code', kind: 'text' },
    content: { property: 'content', kind: 'text' },
    name: { property: 'name', kind: 'text' },
    remark: { property: 'remark', kind: 'text' },
    status: { property: 'status', kind: 'int' },
    // `params` 是 `List<String>`（**字符串数组**，与 `UserMessage.params` 的
    // `Map<String,String>` 同名不同型）：`{"params":["name"]}` 命中 1 行、
    // `{"params":[]}` 命中 0 行。有序等值的方言渲染在 `tgm-ext` 的 `jsonArray`。
    params: { property: 'params', kind: 'jsonArray', element: 'string' },
  },
  ignored: {
    updater: 'association',
    creator: 'association',
  },
}

/**
 * `notice` 的 `POST list-by-condition` 判据。
 *
 * 文本标量全是 `contains`（实测 `{"title":"pub"}` 与 `{"title":"PUB"}` 都命中 1 行）。
 * `publishStatus` 在这里是**普通 `EQ`**（`{"publishStatus":"9"}` 回 0 行，不报错）——
 * 与 `queryFields` 里的 `STATE_SWITCH` 不是同一条判据。
 *
 * 六个关联集合（`users` / `userIds` / `depts` / `deptIds` / `roles` / `roleIds`）
 * 全部登记 `ignored`：`{"userIds":[1]}` / `{"deptIds":[100]}` / `{"roles":[{"id":2}]}`
 * 都回**全量**（5 行，完全不参与过滤），但形状错仍是 400。
 */
const NOTICE_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    content: { property: 'content', kind: 'text' },
    endTime: { property: 'endTime', kind: 'datetime' },
    level: { property: 'level', kind: 'text' },
    messageType: { property: 'messageType', kind: 'text' },
    publishStatus: { property: 'publishStatus', kind: 'text' },
    publishedTime: { property: 'publishedTime', kind: 'datetime' },
    publisherDept: { property: 'publisherDept', kind: 'text' },
    startTime: { property: 'startTime', kind: 'datetime' },
    tenantId: { property: 'tenantId', kind: 'long' },
    title: { property: 'title', kind: 'text' },
  },
  ignored: {
    updater: 'association',
    creator: 'association',
    users: 'associationlist',
    depts: 'associationlist',
    roles: 'associationlist',
    userIds: 'longlist',
    deptIds: 'longlist',
    roleIds: 'longlist',
  },
}

/** 通用 CRUD 的排序：`id DESC`（`defaultOrders` 为空时的平台兜底）。 */
const CRUD_ORDERS: readonly { readonly property: string; readonly direction: 'asc' | 'desc' }[] = [
  { property: 'id', direction: 'desc' },
]

/** 手写 `/page` 的排序：`createTime DESC, id DESC`（`MessageServiceImpl.findPage`）。 */
const MESSAGE_ORDERS: readonly { readonly property: string; readonly direction: 'asc' | 'desc' }[] = [
  { property: 'createTime', direction: 'desc' },
  { property: 'id', direction: 'desc' },
]

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」。 */
const NO_LIMIT = 2147483647

/** `pageSize` 的三个「不限」取值（`-1` 是平台约定，另两个是 Jimmer `limit <= 0` 的判据）。 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

/** 一行 `system_user_message`（`db.queries()` 的返回形状）。 */
interface UserMessageRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly updater: unknown
  readonly creator: unknown
  readonly tenantId: unknown
  readonly userId: unknown
  readonly type: unknown
  readonly sourceId: unknown
  readonly urgentStatus: unknown
  readonly title: unknown
  readonly content: unknown
  readonly params: unknown
  readonly readTime: unknown
  readonly readStatus: unknown
}

/** 一行 `system_notify_template`。 */
interface NotifyTemplateRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly code: unknown
  readonly content: unknown
  readonly name: unknown
  readonly remark: unknown
  readonly status: unknown
  readonly params: unknown
}

/** 一行 `system_notice`。 */
interface NoticeRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly content: unknown
  readonly endTime: unknown
  readonly level: unknown
  readonly messageType: unknown
  readonly publishStatus: unknown
  readonly publishedTime: unknown
  readonly publisherDept: unknown
  readonly startTime: unknown
  readonly tenantId: unknown
  readonly title: unknown
}

/** 一行 `system_notice_scope`。 */
interface NoticeScopeRow {
  readonly id: unknown
  readonly noticeId: unknown
  readonly scopeType: unknown
  readonly scopeId: unknown
}

/** 一行 `system_users`（嵌套 `user`）。 */
export interface MessageUserRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly avatar: unknown
  readonly detailAddress: unknown
  readonly email: unknown
  readonly entryDate: unknown
  readonly idCard: unknown
  readonly loginDate: unknown
  readonly loginIp: unknown
  readonly mobile: unknown
  readonly nation: unknown
  readonly nativePlace: unknown
  readonly nickname: unknown
  readonly realname: unknown
  readonly remark: unknown
  readonly sex: unknown
  readonly status: unknown
  readonly tenantId: unknown
  readonly userType: unknown
  readonly username: unknown
  readonly workNo: unknown
  readonly currentAreaId: unknown
}

/** 一行 `system_dept`（嵌套 `depts[]`）。 */
interface DeptRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly email: unknown
  readonly leafFlag: unknown
  readonly name: unknown
  readonly phone: unknown
  readonly sort: unknown
  readonly status: unknown
  readonly tenantId: unknown
}

/** 一行 `system_role`（嵌套 `roles[]`）。 */
interface RoleRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly code: unknown
  readonly dataScope: unknown
  readonly name: unknown
  readonly remark: unknown
  readonly dataScopeDeptIds: unknown
  readonly sort: unknown
  readonly status: unknown
  readonly tenantId: unknown
  readonly type: unknown
}

/** `system-api` 的解析输入形状（`Record<string, string[]>`）。 */
export type MessageParameterConditions = ParameterConditions

/** 一份字典的 `value → label`。 */
type Labels = ReadonlyMap<string, string>

@Single()
export class MessageReadService {
  constructor(@inject(GRM_DB) private readonly db: MessageDbConnection) {}

  // ── /system/user-message ────────────────────────────────────────────────

  /**
   * 六个 `SIMPLE_LIST` 别名：同一份实现、同一形状、**没有 ORDER BY**。
   *
   * 判据是契约的 7 个 `queryFields`，外加租户隔离（`tenantId = visitTenantId`）。
   * 不给 `orders` 是实测口径：加 `ORDER BY` 会让「与 JVM 逐字节相同」在别的库上
   * 立刻不成立（那六条走的是 `operations.simpleList`，没有排序）。
   */
  async findSimpleList(
    conditions: MessageParameterConditions = {},
    tenantId: string | null = null,
  ): Promise<readonly UserMessageEntityView[]> {
    const rows = await this.messages().list({
      filters: withTenant(parameterFilters(conditions, USER_MESSAGE_QUERY_FIELDS), tenantId),
    })
    return await this.entityViewsOf(rows)
  }

  /**
   * 手写 `GET /page`（`MessageServiceImpl.findPage`）。
   *
   * ## 分页四支
   *
   * 与 `system-post` 那份同一条判据，**但第 2 支的位置不同**：这里 `pageNo < 1`
   * 要排在 `pageSize < -1` **之前**（实测 `pageSize=-2&pageNo=0` 是 200 空页）。
   *
   * ## `readStatus` 与通用 CRUD 不同源
   *
   * 查询对象里的 `readStatus` 早已由 Controller 折成「`raw === 'true'` / 没传」，
   * 所以这里只可能拿到 `true` / `false` / `null`，**永远不会 400**。
   *
   * 语义也不是 `readStatus = ?` 而是 `read_time is (not) null`：
   *
   * ```kotlin
   * query.readStatus?.let { read -> where(if (read) readTime.isNotNull() else readTime.isNull()) }
   * ```
   */
  async page(query: UserMessagePageQuery): Promise<UserMessagePage> {
    const page = await this.pageRows(query)
    return { list: await this.pageViewsOf(page.rows), total: page.total }
  }

  /**
   * `GET /get?id=&type=` —— 按 `source_id = id OR id = id` 命中。
   *
   * 那层 `or` 是站内信独有的语义：点通知里的业务单据编号（`sourceId`）也能打开
   * 对应的站内信。只写 `id = ?` 会让「从公告跳到消息」这条路 404。
   *
   * 不存在时回 `null`（Controller 再折成 `data: null`），**不是** 404。
   */
  async findMessage(
    id: string,
    userId: string,
    tenantId: string | null,
    types: readonly string[] | null,
  ): Promise<UserMessageDetailView | null> {
    const rows = await this.messages().list({
      filters: withTenant(ownFilters(userId, types), tenantId),
      // `FieldFilter` 之间恒为 AND，表达不了「两列任一命中」；`anyContains` 是
      // 字符串包含，也不对。所以这一条只能走谓词构造器。
      where: (table) => orSourceOrId(table as unknown as MessageTableLike, id) as never,
      orders: MESSAGE_ORDERS,
    })
    const [view] = await this.detailViewsOf(rows)
    return view ?? null
  }

  /**
   * `GET /tabs` —— 每个类型一条未读数，`all` 那条排在最前且是**各类型之和**。
   *
   * `buildMessageTabs()` 的三条判据都在这里：
   *
   * | 条件 | 结果 |
   * | --- | --- |
   * | `superAdmin` | 回**全部已配置类型**（字典里的每一行），即使该用户一条都没有 |
   * | 非超管 | 只回**该用户实际有消息**的类型 |
   * | `all` / `inspection` | 从「已配置」里**剔掉**（`filterNot`） |
   *
   * 真库 `system_dict_data` 里 `system_user_message_type` **一行都没有** ⇒ 已配置
   * 列表为空 ⇒ 超管的页签只有 `all` 一条（182 实测）。**不要顺着静态目录补上
   * 那几个类型** —— 补了会让超管多出七个点不开的空页签。
   *
   * `type_dictText` 反而**要**用「静态 + 库」合成的那份：`all` 的「全部」只存在于
   * 静态目录（`DictionaryCatalog.kt`），纯库查询翻不出来。
   *
   * 未读判据是 `read_time IS NULL`，不是 `read_status = false`（见 {@link countUnread}）。
   */
  async findTabs(
    userId: string,
    tenantId: string | null,
    superAdmin: boolean,
  ): Promise<readonly MessageTabView[]> {
    const [configured, own, labels] = await Promise.all([
      configuredMessageTypesOf(
        this.db.queries<{ readonly value: unknown; readonly sort: unknown }>(DICT_DATA_MODEL, ['value', 'sort']),
      ),
      this.messages().list({ filters: withTenant(ownFilters(userId, null), tenantId) }),
      dictionaryLabels(dictionaryPortOf(this.db), MESSAGE_TYPE_DICT),
    ])
    const visibleTypes = configured.filter(
      (type) => type !== ALL_MESSAGE_TYPE && type !== INSPECTION_MESSAGE_TYPE,
    )
    const existingTypes = new Set<string>()
    const unreadByType = new Map<string, number>()
    for (const row of own) {
      const type = optionalText(row.type)
      if (type === undefined) continue
      existingTypes.add(type)
      if (optionalText(row.readTime) === undefined) {
        unreadByType.set(type, (unreadByType.get(type) ?? 0) + 1)
      }
    }
    const visible = superAdmin ? visibleTypes : visibleTypes.filter((type) => existingTypes.has(type))
    const totalUnread = [...unreadByType.values()].reduce((sum, count) => sum + count, 0)
    return [
      {
        type: ALL_MESSAGE_TYPE,
        unreadCount: String(totalUnread),
        ...optional('type_dictText', labels.get(ALL_MESSAGE_TYPE)),
      },
      ...visible.map((type) => ({
        type,
        unreadCount: String(unreadByType.get(type) ?? 0),
        ...optional('type_dictText', labels.get(type)),
      })),
    ]
  }

  /**
   * `GET /unread-count` 与 `GET /get-unread-count`（后者不带 `type`）。
   *
   * 判据是 `read_time IS NULL` —— **不是** `read_status = false`：两者在正常数据上
   * 等价，但 `read_status` 是 2026-12-06 才补回来的列（`V20261206_100000__…`），
   * 历史行可能被回填成 `false` 而 `read_time` 有值。Kotlin 用的是 `readTime`。
   */
  async countUnread(
    userId: string,
    tenantId: string | null,
    types: readonly string[] | null,
  ): Promise<number> {
    return await this.messages().count({
      filters: withTenant(ownFilters(userId, types), tenantId),
      where: (table) => (table as unknown as MessageTableLike).readTime.isNull() as never,
    })
  }

  /**
   * `GET /get-unread-list?size=` —— 未读列表，`size` 缺省 10。
   *
   * 与 `page` 的区别不只是「筛未读」：这里 `types` 恒 `null`、`keyword` 恒 `null`、
   * `pageNo` 恒 1，`size` 直接当 `pageSize`。形状也不是 `/page` 的行，而是
   * **手写 DTO 且有 dict**（`UserMessageOutput` 自己带 `@Dict`），所以它和 `/get`
   * 同一份视图、和 `/page` 不同。
   */
  async findUnreadList(
    userId: string,
    tenantId: string | null,
    size: number | null,
  ): Promise<readonly UserMessageDetailView[]> {
    const page = await this.pageRows({
      userId,
      tenantId,
      types: null,
      keyword: null,
      readStatus: false,
      createTimeStart: null,
      createTimeEnd: null,
      pageNo: 1,
      pageSize: size ?? DEFAULT_UNREAD_LIST_SIZE,
    })
    return await this.detailViewsOf(page.rows)
  }

  /** `POST /list-by-condition`（站内信）。 */
  async findListByCondition(
    condition: Readonly<Record<string, unknown>>,
    tenantId: string | null = null,
  ): Promise<readonly UserMessageEntityView[]> {
    // `params` 先摘出来：它是 `Map<String,String>` 的整表相等，`FieldFilter` 里
    // 没有对象等值这一种，只能查回行再在内存里比（与 `system-sms` 的
    // `templateParams` 同一处置）。
    const params = messageParamsOf(condition)
    const rest = params === undefined ? condition : withoutKey(condition, 'params')
    const rows = await this.messages().list({
      filters: withTenant(entityFilters(rest, USER_MESSAGE_ENTITY_SPEC), tenantId),
      orders: CRUD_ORDERS,
    })
    const matched = params === undefined
      ? rows
      : rows.filter((row) => messageParamsEquals(row.params, params))
    return await this.entityViewsOf(matched)
  }

  // ── /system/notify-template ─────────────────────────────────────────────

  /**
   * 六个别名：同一份实现、同一形状、**没有 ORDER BY**。
   *
   * ⚠️ `tenantId` 形参**刻意不用**：`system_notify_template` 连 `tenant_id` 列都没有
   * （Kotlin `NotifyTemplate` 只 extends `BaseEntity, BaseAudit`，`UserMessage` 才有
   * `tenantId`）。套上 `withTenant` 会让 `tgm-ext` 在渲染时抛
   * `模型没有属性 "tenantId"` —— 而且那是个**英文 500**，与 JVM 的
   * `403 您无权访问该租户的数据` 差得远。
   *
   * 租户边界不在这里：它在鉴权层（`buildHttpContextFromTenant` 已按
   * `visit-tenant-id` 与主体的 `tenantId` 比对）。走到这里说明已经放行。
   */
  async findTemplateSimpleList(
    conditions: MessageParameterConditions = {},
    tenantId: string | null = null,
  ): Promise<readonly NotifyTemplateView[]> {
    void tenantId
    const rows = await this.templates().list({
      filters: parameterFilters(conditions, NOTIFY_TEMPLATE_QUERY_FIELDS),
    })
    return await this.templateViewsOf(rows)
  }

  /** `page`：通用 `PersistentCrudOperations.page`，条件同上，排序 `id DESC`。 */
  async findTemplatePage(
    pageNo: number,
    pageSize: number,
    conditions: MessageParameterConditions = {},
    tenantId: string | null = null,
  ): Promise<NotifyTemplatePage> {
    void tenantId
    const filters = parameterFilters(conditions, NOTIFY_TEMPLATE_QUERY_FIELDS)
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.templates().list({ filters, orders: CRUD_ORDERS })
      return { list: await this.templateViewsOf(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const total = await this.templates().count({ filters })
    const offset = (pageNo - 1) * pageSize
    if (!Number.isSafeInteger(offset) || offset >= total) {
      // 越界页仍要给出真实 `total`：前端拿它算总页数。
      return { list: [], total: String(total) }
    }
    const rows = await this.templates().range({ filters, orders: CRUD_ORDERS, limit: pageSize, offset })
    return { list: await this.templateViewsOf(rows), total: String(total) }
  }

  /** `POST list-by-condition`（模板）。 */
  async findTemplateListByCondition(
    condition: Readonly<Record<string, unknown>>,
    tenantId: string | null = null,
  ): Promise<readonly NotifyTemplateView[]> {
    void tenantId
    const rows = await this.templates().list({
      filters: entityFilters(condition, NOTIFY_TEMPLATE_ENTITY_SPEC),
      orders: CRUD_ORDERS,
    })
    return await this.templateViewsOf(rows)
  }

  /** `get?id=`（模板）；不存在回 `null`（不是 404）。 */
  async findTemplate(id: string, tenantId: string | null = null): Promise<NotifyTemplateView | null> {
    void tenantId
    const rows = await this.templates().list({
      filters: [{ kind: 'equals', property: 'id', value: id }],
    })
    const [view] = await this.templateViewsOf(rows)
    return view ?? null
  }

  /**
   * 按 `code` 找一条模板 —— `sendNotify` 与公告发布的第一步。
   *
   * **不加租户条件**：`NotifyTemplate` 是平台级模板（`system_notify_template`
   * 连 `tenant_id` 列都没有），Kotlin 那条查询也没有租户过滤。
   */
  async findTemplateByCode(code: string): Promise<NotifyTemplateRow | null> {
    const rows = await this.templates().list({
      filters: [{ kind: 'equals', property: 'code', value: code }],
    })
    return rows[0] ?? null
  }

  // ── /system/notice ──────────────────────────────────────────────────────

  /** 六个别名（公告）：无 ORDER BY。 */
  async findNoticeSimpleList(
    conditions: MessageParameterConditions = {},
    tenantId: string | null = null,
  ): Promise<readonly NoticeView[]> {
    const { filters, where } = noticeConditions(conditions)
    const rows = await this.notices().list({
      filters: withTenant(filters, tenantId),
      ...(where === undefined ? {} : { where }),
    })
    return await this.noticeViewsOf(rows)
  }

  /** `page`（公告）：`id DESC`。 */
  async findNoticePage(
    pageNo: number,
    pageSize: number,
    conditions: MessageParameterConditions = {},
    tenantId: string | null = null,
  ): Promise<NoticePage> {
    const { filters: base, where } = noticeConditions(conditions)
    const filters = withTenant(base, tenantId)
    const options = { filters, ...(where === undefined ? {} : { where }) }
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.notices().list({ ...options, orders: CRUD_ORDERS })
      return { list: await this.noticeViewsOf(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const total = await this.notices().count(options)
    const offset = (pageNo - 1) * pageSize
    if (!Number.isSafeInteger(offset) || offset >= total) {
      return { list: [], total: String(total) }
    }
    const rows = await this.notices().range({ ...options, orders: CRUD_ORDERS, limit: pageSize, offset })
    return { list: await this.noticeViewsOf(rows), total: String(total) }
  }

  /** `POST list-by-condition`（公告）。 */
  async findNoticeListByCondition(
    condition: Readonly<Record<string, unknown>>,
    tenantId: string | null = null,
  ): Promise<readonly NoticeView[]> {
    // 三个 `*Ids` 给字面量 `null` 在 JVM 上是**请求体解析**层的 400
    // （`请求体格式错误`），不是判据层的 `请求参数 userIds 格式错误`：
    // Jackson 对 `List<Long>` 的位置给 `null` 抛的异常 `message` 是 null，
    // 落到 `receiveCrudJson` 的兜底句。`entityFilters` 的 `longlist` 分支文案是后者，
    // 所以先把这三条拦下来。
    for (const name of ['userIds', 'deptIds', 'roleIds'] as const) {
      if (Object.hasOwn(condition, name) && condition[name] === null) {
        throw platformError('validation', '请求体格式错误')
      }
    }
    const rows = await this.notices().list({
      filters: withTenant(entityFilters(condition, NOTICE_ENTITY_SPEC), tenantId),
      orders: CRUD_ORDERS,
    })
    return await this.noticeViewsOf(rows)
  }

  /** `get?id=`（公告）。 */
  async findNotice(id: string, tenantId: string | null = null): Promise<NoticeView | null> {
    const rows = await this.notices().list({
      filters: withTenant([{ kind: 'equals', property: 'id', value: id }], tenantId),
    })
    const [view] = await this.noticeViewsOf(rows)
    return view ?? null
  }

  // ── 行 → 视图 ──────────────────────────────────────────────────────────

  /**
   * 手写 `page` 与 `get-unread-list` 的**行**那一半（分页四支 + 条件）。
   *
   * 拆出来是因为两条端点的**查询完全相同、视图不同**：`/page` 回不带 dict 的
   * 17 键，`get-unread-list` 回带 dict 的同一批键。复制一遍四支分页只会在
   * 「改了 `-2` 的文案」时漏掉一处。
   */
  private async pageRows(query: UserMessagePageQuery): Promise<{
    readonly rows: readonly UserMessageRow[]
    readonly total: string
  }> {
    const { filters, where } = messageFilters(query)
    const only = { filters, ...(where === undefined ? {} : { where }) }
    if (UNLIMITED_PAGE_SIZES.has(query.pageSize)) {
      const rows = await this.messages().list({ ...only, orders: MESSAGE_ORDERS })
      return { rows, total: String(rows.length) }
    }
    if (query.pageNo < 1) {
      return { rows: [], total: '0' }
    }
    if (query.pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const total = await this.messages().count(only)
    const offset = (query.pageNo - 1) * query.pageSize
    if (!Number.isSafeInteger(offset) || offset >= total) {
      return { rows: [], total: String(total) }
    }
    const rows = await this.messages().range({
      ...only,
      orders: MESSAGE_ORDERS,
      limit: query.pageSize,
      offset,
    })
    return { rows, total: String(total) }
  }

  /**
   * `GET /page` 的行：**17 键、可空键给 `null`、一个 `*_dictText` 都没有**。
   *
   * `user` 是「不翻译」的那一份（缺 `sex_dictText` / `status_dictText`，
   * `depts[]` 也缺 `status_dictText`），理由见文件头。
   */
  private async pageViewsOf(rows: readonly UserMessageRow[]): Promise<readonly UserMessagePageRowView[]> {
    if (rows.length === 0) {
      return []
    }
    const users = await this.usersOf(rows, { dicts: false })
    const publisherDeptNames = await this.deptNamesOf(
      distinctIds(rows.map((row) => row.creator)),
    )
    const recipientDeptNames = await this.deptNamesOf(
      distinctIds(rows.map((row) => row.userId)),
    )
    return rows.map((row) => {
      // 两个审计人各读**自己的列**：真库里存在 `updater = 1` 而 `creator IS NULL` 的行
      // （`995000000000000002`），把 `updater` 也填成 `creator` 会让响应里多出一个 `1`。
      // 来源部门按 `creator` 展开（Jimmer 的 `publisher` 关联走的是创建人）。
      const creator = optionalAuditIdOf(row.creator)
      const recipient = optionalText(row.userId)
      return {
        id: idTextOf(row.id),
        createTime: dateTimeText(row.createTime) ?? '',
        updateTime: dateTimeText(row.updateTime) ?? null,
        updater: optionalAuditIdOf(row.updater) ?? null,
        creator: creator ?? null,
        tenantId: optionalText(row.tenantId) ?? null,
        user: recipient === undefined ? null : (users.page.get(recipient) ?? null),
        type: optionalText(row.type) ?? '',
        sourceId: optionalText(row.sourceId) ?? null,
        urgentStatus: optionalText(row.urgentStatus) ?? null,
        title: optionalText(row.title) ?? null,
        content: optionalText(row.content) ?? null,
        params: row.params === null || row.params === undefined ? null : textMapOf(row.params) ?? null,
        readTime: dateTimeText(row.readTime) ?? null,
        publisherDeptNames: creator === undefined ? [] : (publisherDeptNames.get(creator) ?? []),
        recipientDeptNames: recipient === undefined ? [] : (recipientDeptNames.get(recipient) ?? []),
        // `readStatus` 读**列**，不从 `readTime` 推：库里存在
        // `read_status = false` 而 `read_time` 非空的行（真库 10 行全是这样）。
        readStatus: boolOf(row.readStatus),
      }
    })
  }

  /**
   * `GET /get` 与 `GET /get-unread-list` 的行：与 {@link pageViewsOf} 同一批键，
   * **外加三个 `*_dictText`**（顺序 = `@Dict` 声明序：type → urgentStatus → readStatus，
   * 查不到的键跳过），嵌套 `user` 也带两个 dict。
   */
  private async detailViewsOf(rows: readonly UserMessageRow[]): Promise<readonly UserMessageDetailView[]> {
    if (rows.length === 0) {
      return []
    }
    const [users, publisherDeptNames, recipientDeptNames, typeLabels, levelLabels, readLabels] = await Promise.all([
      this.usersOf(rows, { dicts: true }),
      this.deptNamesOf(distinctIds(rows.map((row) => row.creator))),
      this.deptNamesOf(distinctIds(rows.map((row) => row.userId))),
      dictionaryLabels(dictionaryPortOf(this.db), MESSAGE_TYPE_DICT),
      dictionaryLabels(dictionaryPortOf(this.db), NOTICE_LEVEL_DICT),
      dictionaryLabels(dictionaryPortOf(this.db), READ_STATUS_DICT),
    ])
    return rows.map((row) => {
      // 与 `pageViewsOf` 同一条判据：两个审计人各读自己的列（见那里的注释）。
      const creator = optionalAuditIdOf(row.creator)
      const recipient = optionalText(row.userId)
      const type = optionalText(row.type) ?? ''
      const urgent = optionalText(row.urgentStatus)
      const readStatus = boolOf(row.readStatus)
      return {
        id: idTextOf(row.id),
        createTime: dateTimeText(row.createTime) ?? '',
        updateTime: dateTimeText(row.updateTime) ?? null,
        updater: optionalAuditIdOf(row.updater) ?? null,
        creator: creator ?? null,
        tenantId: optionalText(row.tenantId) ?? null,
        user: recipient === undefined ? null : (users.detail.get(recipient) ?? null),
        type,
        sourceId: optionalText(row.sourceId) ?? null,
        urgentStatus: urgent ?? null,
        title: optionalText(row.title) ?? null,
        content: optionalText(row.content) ?? null,
        params: row.params === null || row.params === undefined ? null : textMapOf(row.params) ?? null,
        readTime: dateTimeText(row.readTime) ?? null,
        publisherDeptNames: creator === undefined ? [] : (publisherDeptNames.get(creator) ?? []),
        recipientDeptNames: recipient === undefined ? [] : (recipientDeptNames.get(recipient) ?? []),
        readStatus,
        ...optional('type_dictText', typeLabels.get(type)),
        ...optional('urgentStatus_dictText', urgent === undefined ? undefined : levelLabels.get(urgent)),
        ...optional('readStatus_dictText', readLabels.get(String(readStatus))),
      }
    })
  }

  /**
   * 通用 CRUD 的行（`list` 一族 + `POST list-by-condition`）。
   *
   * 与手写 DTO 的三处差别都是实测的：可空标量**整键缺失**、`userId` **恒出现**
   * （`@IdView`，关联为空时给 `null`）、`updater` / `creator` **从不出现**
   * （契约 `fetchPaths` 里没有它们）。
   */
  private async entityViewsOf(rows: readonly UserMessageRow[]): Promise<readonly UserMessageEntityView[]> {
    if (rows.length === 0) {
      return []
    }
    const [users, typeLabels, levelLabels, readLabels] = await Promise.all([
      this.usersOf(rows, { dicts: true }),
      dictionaryLabels(dictionaryPortOf(this.db), MESSAGE_TYPE_DICT),
      dictionaryLabels(dictionaryPortOf(this.db), NOTICE_LEVEL_DICT),
      dictionaryLabels(dictionaryPortOf(this.db), READ_STATUS_DICT),
    ])
    return rows.map((row) => {
      // 这里必须是 `optionalText`：`@IdView` 在关联为空时给 **`null`**，不是空串。
      // `idTextOf` 是给**主键**用的（主键恒有值，读不出来才算 500 级异常），
      // 套到外键上会把 `user_id IS NULL` 渲染成 `""`（真库 `995000000000000001` 实测是 `null`）。
      const recipient = optionalText(row.userId)
      const type = optionalText(row.type) ?? ''
      const urgent = optionalText(row.urgentStatus)
      const readStatus = boolOf(row.readStatus)
      return {
        id: idTextOf(row.id),
        createTime: dateTimeText(row.createTime) ?? '',
        ...optional('updateTime', dateTimeText(row.updateTime) ?? undefined),
        ...optional('content', optionalText(row.content)),
        readStatus,
        ...optional('readTime', dateTimeText(row.readTime) ?? undefined),
        ...optional('sourceId', optionalText(row.sourceId)),
        ...optional('tenantId', optionalText(row.tenantId)),
        ...optional('title', optionalText(row.title)),
        type,
        ...optional('urgentStatus', urgent),
        ...optional('params', row.params === null || row.params === undefined
          ? undefined
          : textMapOf(row.params) ?? undefined),
        ...optional('user', recipient === undefined ? undefined : users.detail.get(recipient)),
        userId: recipient ?? null,
        ...optional('readStatus_dictText', readLabels.get(String(readStatus))),
        ...optional('type_dictText', typeLabels.get(type)),
        ...optional('urgentStatus_dictText', urgent === undefined ? undefined : levelLabels.get(urgent)),
      }
    })
  }

  /** `NotifyTemplate` 行 → 视图（`code_dictText` 查 `system_user_message_type`）。 */
  private async templateViewsOf(rows: readonly NotifyTemplateRow[]): Promise<readonly NotifyTemplateView[]> {
    if (rows.length === 0) {
      return []
    }
    const [codeLabels, statusLabels] = await Promise.all([
      dictionaryLabels(dictionaryPortOf(this.db), MESSAGE_TYPE_DICT),
      dictionaryLabels(dictionaryPortOf(this.db), COMMON_STATUS_DICT),
    ])
    return rows.map((row) => {
      const code = optionalText(row.code) ?? ''
      const status = optionalInt(row.status) ?? 0
      return {
        id: idTextOf(row.id),
        createTime: dateTimeText(row.createTime) ?? '',
        ...optional('updateTime', dateTimeText(row.updateTime) ?? undefined),
        code,
        content: optionalText(row.content) ?? '',
        ...optional('name', optionalText(row.name)),
        ...optional('remark', optionalText(row.remark)),
        status,
        ...optional('params', row.params === null || row.params === undefined
          ? undefined
          : stringListOf(row.params)),
        ...optional('code_dictText', codeLabels.get(code)),
        ...optional('status_dictText', statusLabels.get(String(status))),
      }
    })
  }

  /**
   * `Notice` 行 → 视图（含 `users` / `depts` / `roles` 与三份 `*Ids`）。
   *
   * 三组关联在 Kotlin 上是 `@ManyToMany` + `@JoinTable(system_notice_scope)`，
   * 边表的 `scope_type ∈ {notice_user, notice_dept, notice_role}`。本服务不复制
   * Jimmer 的联表，而是「批一次边表 + 批一次目标表」再在内存里拼。
   *
   * `*Ids` 的**顺序**是边表 `id` 升序（`system_notice_scope.id` 是 `nextval`，
   * 于是它就是插入序 = `dept → role → user`）。JVM 那边是 Jimmer 的物理返回序，
   * 本仓不复刻那个不可控顺序，取确定的那一条。
   */
  private async noticeViewsOf(rows: readonly NoticeRow[]): Promise<readonly NoticeView[]> {
    if (rows.length === 0) {
      return []
    }
    const noticeIds = [...new Set(rows.map((row) => idTextOf(row.id)))]
    const [edges, levelLabels, typeLabels, publishLabels] = await Promise.all([
      this.noticeScopeEdgesOf(noticeIds),
      dictionaryLabels(dictionaryPortOf(this.db), NOTICE_LEVEL_DICT),
      dictionaryLabels(dictionaryPortOf(this.db), NOTICE_TYPE_DICT),
      dictionaryLabels(dictionaryPortOf(this.db), NOTICE_PUBLISH_STATUS_DICT),
    ])
    const userIds = distinctIds([...edges.values()].flatMap((edge) => edge.users))
    const deptIds = distinctIds([...edges.values()].flatMap((edge) => edge.depts))
    const roleIds = distinctIds([...edges.values()].flatMap((edge) => edge.roles))
    const [users, depts, roles] = await Promise.all([
      this.userRefsOf(userIds),
      this.deptRefsOf(deptIds),
      this.roleRefsOf(roleIds),
    ])
    return rows.map((row) => {
      const id = idTextOf(row.id)
      const edge = edges.get(id) ?? { users: [], depts: [], roles: [] }
      const level = optionalText(row.level)
      const messageType = optionalText(row.messageType) ?? ''
      const publishStatus = optionalText(row.publishStatus) ?? ''
      return {
        id,
        createTime: dateTimeText(row.createTime) ?? '',
        ...optional('updateTime', dateTimeText(row.updateTime) ?? undefined),
        ...optional('content', optionalText(row.content)),
        ...optional('endTime', dateTimeText(row.endTime) ?? undefined),
        ...optional('level', level),
        messageType,
        publishStatus,
        ...optional('publishedTime', dateTimeText(row.publishedTime) ?? undefined),
        ...optional('publisherDept', optionalText(row.publisherDept)),
        ...optional('startTime', dateTimeText(row.startTime) ?? undefined),
        ...optional('tenantId', optionalText(row.tenantId)),
        title: optionalText(row.title) ?? '',
        users: edge.users.map((scopeId) => users.get(scopeId)).filter(isDefined),
        depts: edge.depts.map((scopeId) => depts.get(scopeId)).filter(isDefined),
        roles: edge.roles.map((scopeId) => roles.get(scopeId)).filter(isDefined),
        // Jimmer 的关联只装载目标行仍存在的边；脏边可以留在边表，但不能进入 id 视图。
        userIds: edge.users.filter((scopeId) => users.has(scopeId)),
        deptIds: edge.depts.filter((scopeId) => depts.has(scopeId)),
        roleIds: edge.roles.filter((scopeId) => roles.has(scopeId)),
        ...optional('level_dictText', level === undefined ? undefined : levelLabels.get(level)),
        ...optional('messageType_dictText', typeLabels.get(messageType)),
        ...optional('publishStatus_dictText', publishLabels.get(publishStatus)),
      }
    })
  }

  /**
   * 一批公告的接收范围（边表读，`system_notice_scope` 建不出模型）。
   *
   * 返回 `noticeId → { users, depts, roles }`，三个数组都保持边表 `id` 升序。
   */
  private async noticeScopeEdgesOf(noticeIds: readonly string[]): Promise<
    ReadonlyMap<string, { readonly users: readonly string[]; readonly depts: readonly string[]; readonly roles: readonly string[] }>
  > {
    const out = new Map<string, { users: string[]; depts: string[]; roles: string[] }>()
    if (noticeIds.length === 0) {
      return out
    }
    const rows = await this.db
      .selects<NoticeScopeRow>(NOTICE_SCOPE_MODEL, NOTICE_SCOPE_PROPERTIES)
      .list({ kind: 'in', property: 'noticeId', values: noticeIds }, {
        orders: [{ property: 'id', direction: 'asc' }],
      })
    for (const row of rows) {
      const noticeId = optionalText(row.noticeId)
      const scopeId = optionalText(row.scopeId)
      const scopeType = optionalText(row.scopeType)
      if (noticeId === undefined || scopeId === undefined || scopeType === undefined) {
        continue
      }
      const bucket = out.get(noticeId) ?? { users: [], depts: [], roles: [] }
      if (scopeType === NOTICE_USER_SCOPE) bucket.users.push(scopeId)
      if (scopeType === NOTICE_DEPT_SCOPE) bucket.depts.push(scopeId)
      if (scopeType === NOTICE_ROLE_SCOPE) bucket.roles.push(scopeId)
      out.set(noticeId, bucket)
    }
    return out
  }

  /** 一批编号 → `system_users` 行（一条 `IN`，**不带 ORDER BY**）。 */
  private async userRowsOf(userIds: readonly string[]): Promise<ReadonlyMap<string, MessageUserRow>> {
    if (userIds.length === 0) {
      return new Map()
    }
    const rows = await this.db
      .queries<MessageUserRow>(USER_MODEL, USER_PROPERTIES)
      .list({ filters: [{ kind: 'oneOf', property: 'id', value: [...userIds] }] })
    return new Map(rows.map((row) => [idTextOf(row.id), row]))
  }

  /**
   * 消息行的嵌套 `user`：两批（`dicts` 有无）各一份。
   *
   * `depts` 走 `system_user_dept` 边表 + `system_dept` 目标行，**不加 `ORDER BY`**：
   * 顺序照抄 `system-user/backend/service/user-read.ts` 的 `viewsOf`（JVM 那边也是
   * `SELECT … WHERE id = any($1)` 的返回序）。
   */
  private async usersOf(
    rows: readonly UserMessageRow[],
    options: { readonly dicts: boolean },
  ): Promise<{
    readonly page: ReadonlyMap<string, MessageUserPageView>
    readonly detail: ReadonlyMap<string, MessageUserView>
  }> {
    const userIds = distinctIds(rows.map((row) => row.userId))
    const page = new Map<string, MessageUserPageView>()
    const detail = new Map<string, MessageUserView>()
    if (userIds.length === 0) {
      return { page, detail }
    }
    const userRows = await this.userRowsOf(userIds)
    if (userRows.size === 0) {
      return { page, detail }
    }
    const edges = await this.db
      .selects<{ readonly userId: unknown; readonly deptId: unknown }>(USER_DEPT_MODEL, USER_DEPT_PROPERTIES)
      .whereIn('userId', [...userRows.keys()])
    const deptIds = distinctIds(edges.map((edge) => edge.deptId))
    const [deptRows, statusLabels, sexLabels] = await Promise.all([
      this.deptRowsOf(deptIds),
      dictionaryLabels(dictionaryPortOf(this.db), COMMON_STATUS_DICT),
      dictionaryLabels(dictionaryPortOf(this.db), USER_SEX_DICT),
    ])
    const deptsById = new Map(deptRows.map((row) => [idTextOf(row.id), row]))
    for (const userId of userRows.keys()) {
      const row = userRows.get(userId)
      if (row === undefined) continue
      const ownEdges = edges.filter((edge) => idTextOf(edge.userId) === userId)
      const ownDepts = ownEdges
        .map((edge) => deptsById.get(idTextOf(edge.deptId)))
        .filter(isDefined)
      // `deptIds` = 边表 `deptId` 数组：**不去重、不排序**（JVM 的 `List<Long>` 与边表同序）。
      const ownDeptIds = ownEdges.map((edge) => idTextOf(edge.deptId)).filter(isDefined)
      if (options.dicts) {
        detail.set(userId, {
          ...messageUserScalarsOf(row),
          depts: ownDepts.map((dept) => deptRefOf(dept, statusLabels)),
          deptIds: ownDeptIds,
          currentAreaId: null,
          ...optional('sex_dictText', optionalText(row.sex) === undefined
            ? undefined
            : sexLabels.get(optionalText(row.sex) ?? '')),
          ...optional('status_dictText', statusLabels.get(String(optionalInt(row.status) ?? ''))),
        })
      } else {
        page.set(userId, {
          ...messageUserScalarsOf(row),
          depts: ownDepts.map((dept) => deptPageRefOf(dept)),
          deptIds: ownDeptIds,
          currentAreaId: null,
        })
      }
    }
    return { page, detail }
  }

  /** 一批部门编号 → `system_dept` 行。 */
  private async deptRowsOf(deptIds: readonly string[]): Promise<readonly DeptRow[]> {
    if (deptIds.length === 0) {
      return []
    }
    return await this.db
      .queries<DeptRow>(DEPT_MODEL, DEPT_PROPERTIES)
      .list({ filters: [{ kind: 'oneOf', property: 'id', value: [...deptIds] }] })
  }

  /** 公告 `users[]`：`SystemUser` 全标量 − `password`，两个 `*_dictText` 查得到才在。 */
  private async userRefsOf(userIds: readonly string[]): Promise<ReadonlyMap<string, UserRefView>> {
    const out = new Map<string, UserRefView>()
    if (userIds.length === 0) {
      return out
    }
    const [rows, statusLabels, sexLabels] = await Promise.all([
      this.userRowsOf(userIds),
      dictionaryLabels(dictionaryPortOf(this.db), COMMON_STATUS_DICT),
      dictionaryLabels(dictionaryPortOf(this.db), USER_SEX_DICT),
    ])
    for (const [id, row] of rows) {
      out.set(id, {
        ...messageUserRefScalarsOf(row),
        ...optional('sex_dictText', optionalText(row.sex) === undefined
          ? undefined
          : sexLabels.get(optionalText(row.sex) ?? '')),
        ...optional('status_dictText', statusLabels.get(String(optionalInt(row.status) ?? ''))),
      })
    }
    return out
  }

  /** 公告 `depts[]`：`SystemDept` 全标量 + `status_dictText`。 */
  private async deptRefsOf(deptIds: readonly string[]): Promise<ReadonlyMap<string, DeptRefView>> {
    const out = new Map<string, DeptRefView>()
    if (deptIds.length === 0) {
      return out
    }
    const [rows, statusLabels] = await Promise.all([
      this.deptRowsOf(deptIds),
      dictionaryLabels(dictionaryPortOf(this.db), COMMON_STATUS_DICT),
    ])
    for (const row of rows) {
      out.set(idTextOf(row.id), deptRefOf(row, statusLabels))
    }
    return out
  }

  /** 公告 `roles[]`：`SystemRole` 全标量 + `status_dictText`。 */
  private async roleRefsOf(roleIds: readonly string[]): Promise<ReadonlyMap<string, RoleRefView>> {
    const out = new Map<string, RoleRefView>()
    if (roleIds.length === 0) {
      return out
    }
    const [rows, statusLabels] = await Promise.all([
      this.roleRowsOf(roleIds),
      dictionaryLabels(dictionaryPortOf(this.db), COMMON_STATUS_DICT),
    ])
    for (const row of rows) {
      const dataScopeDeptIds = longSetOf(row.dataScopeDeptIds)
      out.set(idTextOf(row.id), {
        id: idTextOf(row.id),
        createTime: dateTimeText(row.createTime) ?? '',
        ...optional('updateTime', dateTimeText(row.updateTime) ?? undefined),
        code: optionalText(row.code) ?? '',
        ...optional('dataScope', optionalInt(row.dataScope)),
        ...optional('name', optionalText(row.name)),
        ...optional('remark', optionalText(row.remark)),
        ...optional('dataScopeDeptIds', dataScopeDeptIds === null
          ? undefined
          : javaHashSetOrder(dataScopeDeptIds)),
        ...optional('sort', optionalInt(row.sort)),
        status: optionalInt(row.status) ?? 0,
        ...optional('tenantId', optionalText(row.tenantId)),
        ...optional('type', optionalInt(row.type)),
        ...optional('status_dictText', statusLabels.get(String(optionalInt(row.status) ?? ''))),
      })
    }
    return out
  }

  /**
   * 角色接收对象：编号与 JSONB 都先投影成文本原文。
   *
   * `data_scope_dept_ids` 是 `Set<Long>`。若让 PG 先按 `jsonb` 解析，超过 2^53 的
   * 19 位元素已经被舍入，之后转回字符串也无法恢复。SQLite 原本是 TEXT，两边都
   * `CAST(... AS TEXT)` 后交给 {@link longSetOf} 的文本分支解析。
   */
  private async roleRowsOf(roleIds: readonly string[]): Promise<readonly RoleRow[]> {
    if (roleIds.length === 0) return []
    const placeholders = roleIds.map(() => '?').join(', ')
    const result = await this.db.query<RoleRow>(
      `SELECT
         CAST(id AS TEXT) AS id,
         create_time AS "createTime",
         update_time AS "updateTime",
         code,
         data_scope AS "dataScope",
         name,
         remark,
         CAST(data_scope_dept_ids AS TEXT) AS "dataScopeDeptIds",
         sort,
         status,
         tenant_id AS "tenantId",
         type
       FROM system_role
       WHERE id IN (${placeholders})`,
      roleIds,
    )
    return result.rows
  }

  /**
   * 一批用户 → 他们的部门名（`system_users` ↔ `system_user_dept` ↔ `system_dept`）。
   *
   * 不复刻 Jimmer 的多对多 JOIN，而是两次单表读再在内存里拼：跨表 JOIN 在两种方言
   * 上的列名大小写与 `cast` 行为都要各写一遍，而这里的数据量是「一页 10 行的集合」。
   *
   * 取的是 `message.user.depts` / `message.creator.depts`，即**多对多**关联
   * （`system_user_dept` 边表）；不能用 `system_users.dept_id`：那一列只是「主部门」。
   */
  private async deptNamesOf(userIds: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>> {
    const out = new Map<string, string[]>()
    if (userIds.length === 0) {
      return out
    }
    const edges = await this.db
      .selects<{ readonly userId: unknown; readonly deptId: unknown }>(USER_DEPT_MODEL, USER_DEPT_PROPERTIES)
      .whereIn('userId', [...userIds])
    const deptIds = distinctIds(edges.map((edge) => edge.deptId))
    if (deptIds.length === 0) {
      return out
    }
    const names = await this.db
      .queries<{ readonly id: unknown; readonly name: unknown }>('SystemDept', ['id', 'name'])
      .list({ filters: [{ kind: 'oneOf', property: 'id', value: deptIds }] })
    const nameById = new Map(names.map((row) => [idTextOf(row.id), optionalText(row.name) ?? '']))
    for (const edge of edges) {
      const userId = idTextOf(edge.userId)
      if (userId === undefined) continue
      const name = nameById.get(idTextOf(edge.deptId))
      if (name === undefined || name.length === 0) continue
      const list = out.get(userId) ?? []
      if (!list.includes(name)) list.push(name)
      out.set(userId, list)
    }
    return out
  }

  private messages(): QueryPort<UserMessageRow> {
    return this.db.queries<UserMessageRow>(USER_MESSAGE_MODEL, USER_MESSAGE_PROPERTIES)
  }

  private templates(): QueryPort<NotifyTemplateRow> {
    return this.db.queries<NotifyTemplateRow>(NOTIFY_TEMPLATE_MODEL, NOTIFY_TEMPLATE_PROPERTIES)
  }

  private notices(): QueryPort<NoticeRow> {
    return this.db.queries<NoticeRow>(NOTICE_MODEL, NOTICE_PROPERTIES)
  }
}

/** 嵌套 `user` 的标量部分（`MessageUserView` 与 `MessageUserPageView` 共用）。 */
function messageUserScalarsOf(row: MessageUserRow): Omit<
  MessageUserView,
  'depts' | 'deptIds' | 'currentAreaId' | 'sex_dictText' | 'status_dictText'
> {
  return {
    id: idTextOf(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime) ?? undefined),
    ...optional('avatar', optionalText(row.avatar)),
    ...optional('detailAddress', optionalText(row.detailAddress)),
    ...optional('email', optionalText(row.email)),
    ...optional('entryDate', optionalText(row.entryDate)),
    ...optional('idCard', optionalText(row.idCard)),
    ...optional('loginDate', dateTimeText(row.loginDate) ?? undefined),
    ...optional('loginIp', optionalText(row.loginIp)),
    ...optional('mobile', optionalText(row.mobile)),
    ...optional('nation', optionalText(row.nation)),
    ...optional('nativePlace', optionalText(row.nativePlace)),
    ...optional('nickname', optionalText(row.nickname)),
    ...optional('realname', optionalText(row.realname)),
    ...optional('remark', optionalText(row.remark)),
    ...optional('sex', optionalText(row.sex)),
    status: optionalInt(row.status) ?? 0,
    ...optional('tenantId', optionalText(row.tenantId)),
    userType: optionalInt(row.userType) ?? 0,
    username: optionalText(row.username) ?? '',
    ...optional('workNo', optionalText(row.workNo)),
  }
}

/**
 * 公告 `users[]` 的标量部分。
 *
 * 与 {@link messageUserScalarsOf} **不同**：没有 `depts` / `deptIds` / `currentAreaId`
 * 三个，因为 `MODEL:notice` 的 `fetchPaths` 只有 `users.*`（`allScalarFields()`）。
 * 混用会让公告的 `users[]` 凭空多出 `depts` 数组。
 */
function messageUserRefScalarsOf(row: MessageUserRow): Omit<UserRefView, 'sex_dictText' | 'status_dictText'> {
  return {
    id: idTextOf(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime) ?? undefined),
    ...optional('avatar', optionalText(row.avatar)),
    ...optional('detailAddress', optionalText(row.detailAddress)),
    ...optional('email', optionalText(row.email)),
    ...optional('entryDate', optionalText(row.entryDate)),
    ...optional('idCard', optionalText(row.idCard)),
    ...optional('loginDate', dateTimeText(row.loginDate) ?? undefined),
    ...optional('loginIp', optionalText(row.loginIp)),
    ...optional('mobile', optionalText(row.mobile)),
    ...optional('nation', optionalText(row.nation)),
    ...optional('nativePlace', optionalText(row.nativePlace)),
    ...optional('nickname', optionalText(row.nickname)),
    ...optional('realname', optionalText(row.realname)),
    ...optional('remark', optionalText(row.remark)),
    ...optional('sex', optionalText(row.sex)),
    status: optionalInt(row.status) ?? 0,
    ...optional('tenantId', optionalText(row.tenantId)),
    userType: optionalInt(row.userType) ?? 0,
    username: optionalText(row.username) ?? '',
    ...optional('workNo', optionalText(row.workNo)),
  }
}

/** 部门行 → 带 `status_dictText` 的引用（`/get`、`/list`、公告 `depts[]`）。 */
function deptRefOf(row: DeptRow, labels: Labels): DeptRefView {
  return {
    id: idTextOf(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime) ?? undefined),
    ...optional('email', optionalText(row.email)),
    leafFlag: boolOf(row.leafFlag),
    ...optional('name', optionalText(row.name)),
    ...optional('phone', optionalText(row.phone)),
    ...optional('sort', optionalInt(row.sort)),
    status: optionalInt(row.status) ?? 0,
    ...optional('tenantId', optionalText(row.tenantId)),
    ...optional('status_dictText', labels.get(String(optionalInt(row.status) ?? ''))),
  }
}

/** 部门行 → **不翻译**的引用（`GET /page` 的 `depts[]`，10 键）。 */
function deptPageRefOf(row: DeptRow): DeptPageRefView {
  return {
    id: idTextOf(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime) ?? undefined),
    ...optional('email', optionalText(row.email)),
    leafFlag: boolOf(row.leafFlag),
    ...optional('name', optionalText(row.name)),
    ...optional('phone', optionalText(row.phone)),
    ...optional('sort', optionalInt(row.sort)),
    status: optionalInt(row.status) ?? 0,
    ...optional('tenantId', optionalText(row.tenantId)),
  }
}

/**
 * 手写 `page` 的条件集：一段 `FieldFilter` 加一段只在 `where` 里能表达的谓词。
 *
 * 两段而不是一段，是因为 `readTime` 的两条（`is null` / `is not null`）与
 * `keyword` 的三列 `or` 都**没有**对应的 `FieldFilter` 成员：
 *
 * - `FieldFilter` 之间恒为 AND，`anyContains` 是字符串包含（不是跨列的 or 等值）；
 * - 判空只有 `oneOf` 的空数组分支（恒假），不是「这一列为 NULL」。
 *
 * 硬塞成 `equals` + `null` 会走 `col.eq(null)` —— 那是**一条恒不命中的语句**
 * （SQL 里 `= NULL` 永假），症状是「筛未读回空列表」，不报错。
 *
 * 顺序照抄 `findPage`：`types` → `keyword` → `readStatus` → `createTime` 区间。
 * 这里只有 `readStatus` 与 `createTime` 会报错，而 `readStatus` 的解析在 Controller。
 */
function messageFilters(query: UserMessagePageQuery): {
  readonly filters: readonly FieldFilter[]
  readonly where?: QueryPredicateBuilder
} {
  const filters: FieldFilter[] = [...ownFilters(query.userId, query.types)]
  const createTimeStart = query.createTimeStart?.trim() ?? ''
  if (createTimeStart.length > 0) {
    filters.push({ kind: 'gte', property: 'createTime', value: createTimeStart })
  }
  const createTimeEnd = query.createTimeEnd?.trim() ?? ''
  if (createTimeEnd.length > 0) {
    filters.push({ kind: 'lte', property: 'createTime', value: createTimeEnd })
  }
  if (query.tenantId !== null) {
    filters.push({ kind: 'equals', property: 'tenantId', value: query.tenantId })
  }

  const keyword = query.keyword?.trim() ?? ''
  const readStatus = query.readStatus
  if (keyword.length === 0 && readStatus === null) {
    return { filters }
  }
  return {
    filters,
    where: (table) => {
      const typed = table as unknown as MessageTableLike
      const parts: unknown[] = []
      if (keyword.length > 0) {
        // Kotlin 是 `or(type ilike, title ilike, content ilike)`，三列同一份关键词。
        parts.push(dsl.or(
          typed.type.ilike(containsPattern(keyword), 'EXACT') as never,
          typed.title.ilike(containsPattern(keyword), 'EXACT') as never,
          typed.content.ilike(containsPattern(keyword), 'EXACT') as never,
        ) as never)
      }
      if (readStatus === true) parts.push(typed.readTime.isNotNull() as never)
      if (readStatus === false) parts.push(typed.readTime.isNull() as never)
      return (parts.length === 1 ? parts[0] : dsl.and(...(parts as never[]))) as never
    },
  }
}

/** `userId` + 可选的 `type in (…)`：`/page` `/get` `/unread-*` 共用的两条。 */
function ownFilters(userId: string, types: readonly string[] | null): readonly FieldFilter[] {
  const filters: FieldFilter[] = [{ kind: 'equals', property: 'userId', value: userId }]
  if (types !== null && types.length > 0) {
    filters.push({ kind: 'oneOf', property: 'type', value: [...types] })
  }
  return filters
}

/**
 * 公告的读条件（`queryFields` 9 条，顺序即报错序）。
 *
 * `publishStatus` 是 `STATE_SWITCH`：绑的是 **`publishedTime` 列**（不是它自己），
 * `'0'` → `IS NULL`、`'1'` → `IS NOT NULL`、别的非空值 → `400 请求参数 publishStatus 取值无效`、
 * 空串忽略。形状照抄 `system-logger/backend/service/logger-read.ts` 的
 * `stateSwitchFilters()`，判据取自契约的 `stateCases`。
 *
 * 判空只能走 `where` 构造器（`FieldFilter` 没有 `isNull`），于是这个函数返回两段。
 * 遍历到状态字段时就校验其取值，以契约字段顺序决定先报告哪个错误。
 */
function noticeConditions(conditions: MessageParameterConditions): {
  readonly filters: readonly FieldFilter[]
  readonly where?: QueryPredicateBuilder
} {
  const filters: FieldFilter[] = []
  let publishStatus: string | undefined
  for (const entry of NOTICE_QUERY_ORDER) {
    if (entry.kind === 'filter') {
      filters.push(...parameterFilters(conditions, [entry.spec]))
      continue
    }
    // `parameterValues` 会先按逗号切、trim、丢空段 —— 于是 `?publishStatus=` 与
    // `?publishStatus=%20` 都等价于「没传」。
    publishStatus = parameterValues(conditions, 'publishStatus')[0]
    if (publishStatus !== undefined && publishStatus !== '0' && publishStatus !== '1') {
      throw platformError('validation', '请求参数 publishStatus 取值无效')
    }
  }
  if (publishStatus === undefined) {
    return { filters }
  }
  return {
    filters,
    where: (table) => {
      const typed = table as unknown as NoticeTableLike
      return (publishStatus === '0' ? typed.publishedTime.isNull() : typed.publishedTime.isNotNull()) as never
    },
  }
}

/**
 * 本服务在 `where` 构造器里用到的列（站内信）。
 *
 * 结构化收窄，不 import `@ts-grm/core` 的类型：功能包一旦直接依赖上游 DSL 的类型，
 * 「怎么拼谓词」就漏到了业务层，而本仓把它收在 `tgm-ext` 一处。
 */
interface MessageTableLike {
  readonly type: { ilike(value: string, mode: 'EXACT'): unknown }
  readonly title: { ilike(value: string, mode: 'EXACT'): unknown }
  readonly content: { ilike(value: string, mode: 'EXACT'): unknown }
  readonly readTime: { isNull(): unknown; isNotNull(): unknown }
  readonly sourceId: { eq(value: unknown): unknown }
  readonly id: { eq(value: unknown): unknown }
}

/** 本服务在 `where` 构造器里用到的列（公告）。 */
interface NoticeTableLike {
  readonly publishedTime: { isNull(): unknown; isNotNull(): unknown }
}

/** `source_id = ? or id = ?`（站内信可以从业务单据编号跳进来）。 */
function orSourceOrId(table: MessageTableLike, id: string): unknown {
  return dsl.or(table.sourceId.eq(id) as never, table.id.eq(id) as never) as never
}

/** `tenantId` 非空时才加租户隔离（Kotlin 的 `applyTenantScope`）。 */
function withTenant(filters: readonly FieldFilter[], tenantId: string | null): readonly FieldFilter[] {
  return tenantId === null
    ? filters
    : [...filters, { kind: 'equals', property: 'tenantId', value: tenantId }]
}

/**
 * `id` 一律按字符串交回（19 位编号过 `Number` 会丢精度）。
 *
 * 读不出来时回**空串**而不是 `undefined`：主键恒有值，让每个调用点都去处理
 * 「主键缺失」这种不可达分支，会把真正需要判空的 `sourceId` / `tenantId`
 * （那些确实可空）与它混成同一种写法。
 *
 * ⚠️ 只给**主键**用。外键 / `@IdView` / 审计人这类**确实可空**的列要用
 * {@link optionalAuditIdOf} 或 `optionalText` —— 否则 `NULL` 会被渲染成空串。
 */
function idTextOf(value: unknown): string {
  const text = optionalText(value)
  if (text !== undefined) return text
  return typeof value === 'number' ? String(value) : ''
}

/**
 * 审计人（`updater` / `creator`）→ 十进制字符串，`NULL` 仍是 `undefined`。
 *
 * 这三处必须区分「可空外键」与「主键」：
 *
 * | 列 | 空值对应 | 182 实测 |
 * | --- | --- | --- |
 * | `updater` / `creator`（`/page` `/get`） | JSON `null` | `creator IS NULL` 的行回 `null` |
 * | `user_id`（六个别名，`@IdView`） | JSON `null` | `995000000000000001` 回 `userId: null` |
 * | `id`（主键） | 不可达 | —— |
 *
 * 用 `idTextOf` 处理前两者会把 `null` 变成 `""`，那是**可观测**的差别
 * （前端 `v-if` 判的是 `null`）。
 */
function optionalAuditIdOf(value: unknown): string | undefined {
  return optionalText(value)
}

/** 一组外键 → 去重后的十进制字符串（丢掉 `null` / `undefined`）。 */
function distinctIds(values: readonly unknown[]): string[] {
  const out: string[] = []
  for (const value of values) {
    const text = optionalText(value)
    if (text === undefined || out.includes(text)) continue
    out.push(text)
  }
  return out
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined
}

/**
 * `Map<String,String>` 的一列 → 读侧对象（值与键都按 `String` 归一）。
 *
 * `pg` 给对象、`sql.js` 给 JSON 文本 —— 两条路都收。值与 `null` 分开保留：
 * 库里那一格可能是真正的 JSON `null`，折成 `''` 会让
 * `{"params":{"a":null}}` 与 `{"params":{"a":""}}` 变得无法区分。
 */
function textMapOf(value: unknown): Record<string, string | null> | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  const record = typeof value === 'string' ? safeJson(value) : value
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return undefined
  }
  const normalized: Record<string, string | null> = {}
  for (const [key, element] of Object.entries(record as Record<string, unknown>)) {
    normalized[key] = element === null ? null : String(element)
  }
  return normalized
}

/**
 * `NotifyTemplate.params` 是 `List<String>`（与 `UserMessage.params` 同名不同型）。
 *
 * `null` 元素保持 `null`（与 `system-sms` 的 `textListOf` 同一处置）。
 */
function stringListOf(value: unknown): readonly (string | null)[] {
  const parsed = typeof value === 'string' ? safeJson(value) : value
  if (!Array.isArray(parsed)) {
    return []
  }
  return parsed.map((item) => (item === null ? null : String(item)))
}

/**
 * `list-by-condition` 提交的 `params` → 归一后的对象；`undefined` = 不参与过滤。
 *
 * 归一规则 = Kotlin 侧 `Map<String,String>` 的 Jackson 反序列化：值按 `String` 强转
 * （`{"params":{"code":1}}` ≡ `{"params":{"code":"1"}}`），`null` 值保留。
 * 形状错是 **400**（JVM 上是 Jackson 的英文栈，TS 归一成中文 400，台账已记账）。
 *
 * `{"params":null}` 等于「没提交」（实测回全量 8 行）。
 */
function messageParamsOf(
  condition: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string | null>> | undefined {
  if (!Object.hasOwn(condition, 'params')) {
    return undefined
  }
  const raw = condition.params
  if (raw === null || raw === undefined) {
    return undefined
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw platformError('validation', '请求参数 params 格式错误')
  }
  const normalized: Record<string, string | null> = {}
  for (const [key, element] of Object.entries(raw as Record<string, unknown>)) {
    if (element === null) {
      normalized[key] = null
    } else if (typeof element === 'string') {
      normalized[key] = element
    } else if (typeof element === 'number' || typeof element === 'boolean') {
      normalized[key] = String(element)
    } else {
      throw platformError('validation', '请求参数 params 格式错误')
    }
  }
  return normalized
}

/**
 * 库里那一列与提交值的**对象相等**判据（Kotlin `LinkedHashMap.equals`）。
 *
 * 键序无关、值按 `String` 归一后逐个相等；库里是 `NULL` 时与任何提交值都不等
 * （`{"params":{}}` 不该命中 `params IS NULL` 的行）。这条是「为什么不能把 `params`
 * 塞进 `FieldFilter`」的直接理由：`FieldFilter` 的 ORM 侧只有值等值，没有对象等值。
 */
function messageParamsEquals(
  stored: unknown,
  expected: Readonly<Record<string, string | null>>,
): boolean {
  const actual = textMapOf(stored)
  if (actual === undefined) {
    return false
  }
  const expectedKeys = Object.keys(expected)
  if (expectedKeys.length !== Object.keys(actual).length) {
    return false
  }
  for (const key of expectedKeys) {
    if (!Object.hasOwn(actual, key)) {
      return false
    }
    if (actual[key] !== expected[key]) {
      return false
    }
  }
  return true
}

/** 去掉一个键的浅拷贝（键序保持）。 */
function withoutKey(
  condition: Readonly<Record<string, unknown>>,
  key: string,
): Readonly<Record<string, unknown>> {
  const rest: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(condition)) {
    if (name !== key) {
      rest[name] = value
    }
  }
  return rest
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
