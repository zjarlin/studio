/**
 * `/system/user` 读侧：四个读端点（`page` / `get` / `simple-list` 家族 / `POST list-by-condition`）。
 *
 * 对应 Kotlin 的两段实现：
 * - `UserServiceImpl.findPage` / `findSimpleList` —— **手写**的两条，不是通用
 *   `PersistentCrudOperations`（用户模块的 service 被生成器覆盖过）；
 * - 通用 CRUD 的 `findById` / `listByCondition` + 契约 `MODEL:systemUser` 的
 *   `fetchPaths` / `excludePaths` / `queryFields`。
 *
 * ## 与部门 / 角色 / 岗位的四处结构差异（照抄，不要「顺手统一」）
 *
 * | 差异 | 用户 | 部门 / 角色 / 岗位 |
 * | --- | --- | --- |
 * | 别名数量 | **两个**（`simple-list` / `list-all-simple`） | 六个 |
 * | `simple-list` 的过滤 | `status = 1` + 租户，`id ASC` | 无 ORDER BY、不过滤状态 |
 * | `page` 的条件 | **手写 6 组**（`UserServiceImpl.findPage`） | `queryFields`（岗位）/ 手写 4 组（角色） |
 * | 关联数组 | `depts` / `roles` / `posts` 三份 + id 视图 | 部门无关联、角色一套 `menus`、岗位无关联 |
 *
 * 别名只有两个这条最容易按「跟别人一样」写错：`/system/user/list`、`/list-all`、
 * `/list-simple`、GET 版 `/list-by-condition` 在 JVM 上是 **404**（182 实测匿名矩阵
 * 四格全 404）。凭空补上会让匿名探测从 404 变成 401，而那个差别在聚合探针里
 * 一眼就能看出「这个端点根本不存在」。
 *
 * ## 三个形状，键序是契约
 *
 * `JSON.stringify` 保序、对拍按字节比，所以：
 *
 * ```
 * UserView        id, createTime, updateTime, avatar, detailAddress, email, entryDate,
 *                 idCard, loginDate, loginIp, mobile, nation, nativePlace, nickname,
 *                 realname, remark, sex, status, tenantId, userType, username, workNo,
 *                 deptName, depts, [currentArea], roles, posts,
 *                 deptIds, currentAreaId, roleIds, postIds,
 *                 [sex_dictText], [status_dictText]
 * UserSimpleView  id, [nickname], [realname], depts, deptIds
 * UserAreaView    id, [createTime], [updateTime], [name], type
 * ```
 *
 * `currentAreaId` 是唯一的「值为 null 时键仍在」的可空列（它在 `fetchPaths` 里，
 * `AssociationIdPropertyWriter` 恒写）；`currentArea` 与两份字典翻译是
 * 「查得到才有」。其余可空列 `null` 即缺键（Jimmer 的 `NON_NULL` 序列化）。
 *
 * ## 关联数组的顺序**不是契约**，是 DB 的返回顺序
 *
 * `depts` / `roles` / `posts` 各是「一条不带 `ORDER BY` 的 `IN` 查询」的返回顺序
 * 与该用户边集合的交集。2026-11-24 在 `okm252`（JVM `:48095` / 库 `wt_user_probe`）
 * 逐行实测，两条路径的顺序**不同**且都无法用 TS 侧排序复刻：
 *
 * | 用户 | 边表 ctid 序 | `get` / `page` | `simple-list` |
 * | --- | --- | --- | --- |
 * | `2125187632598831104` | 101, 105, 103 | **105, 101, 103** | 101, 105, 103 |
 * | `2125191568940552192` | 104, 105 | **105, 104** | 104, 105 |
 *
 * 所以这里照抄「一条 `IN` + 按返回顺序过滤」，**不加 `ORDER BY`**；对拍脚本按
 * 行多重集比，不比顺序（`tests/user-read.test.ts` 的断言也是这样写的）。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type OrmSession,
  type QueryOrder,
  type QueryPort } from '@zjarlin/tgm-ext/backend'
import {
  // 业务码错误（JVM 的 `BusinessException` = HTTP 200 + `body.code`），与 400/500
  // 是两套语义，不在这里复制一份。
  businessError,
  dateTimeText,
  type EntityFilterSpec,
  type EntityFilterScalar,
  entityFilters,
  legacyDateText,
  optional,
  optionalInt,
  optionalText,
  parameterFilters,
  type ParameterConditions,
  type QueryFilterSpec,
} from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'

import type {
  UserAreaView,
  UserConditions,
  UserDeptView,
  UserPage,
  UserPostView,
  UserRoleView,
  UserSimpleDeptView,
  UserSimpleView,
  UserView,
} from '../model/user-model.ts'
import {
  commonStatusLabels,
  dictionaryPortIn,
  dictionaryPortOf,
  userSexLabels,
} from '../user-dictionary.ts'
import { ENABLED_STATUS } from '../model/user-model.ts'

/**
 * 用户读侧需要的连接面。
 *
 * 收窄到四项而不是收整个 `Db`：读侧不该有 `transaction` / `writes()` 这类刀。
 * 名单是**枚举**的，所以将来 `Db` 上多一个入口时这里不会自动获得它。
 *
 * | 成员 | 谁来 | 用来做什么 |
 * | --- | --- | --- |
 * | `queries` / `queriesIn` | 用户行 / 字典 / 关联目标行 | 池上读；`*In` 是写侧事务内回读（看不到未提交行会让 `create` 回 `用户不存在`） |
 * | `selects` / `selectsIn` | **三张边表** | 复合主键表建不出模型（`modelOfDescriptor()` 显式拒绝），事务内同形 |
 * | `connection` | `system_area` | 占位符风格与 `system_area` 小查询（那一列在两处 schema 不一致） |
 */
export type UserReadDbConnection = Pick<
  Db,
  'queries' | 'queriesIn' | 'selects' | 'selectsIn' | 'connection'
>

/** 模型名（`tgm-ext` 的 `modelNamed()` 口径，不是表名）。 */
const USER_MODEL = 'SystemUser'
const DEPT_MODEL = 'SystemDept'
const ROLE_MODEL = 'SystemRole'
const POST_MODEL = 'Post'

/** 三张边表：复合主键、无模型，只能走 `selects()`。 */
const USER_DEPT_MODEL = 'SystemUserDept'
const USER_ROLE_MODEL = 'SystemUserRole'
const USER_POST_MODEL = 'SystemUserPost'

/**
 * `system_users` 的投影：`allScalarFields()` 减去 `excludePaths` 里的 `password`。
 *
 * 22 个标量一列不能少 —— 少投影一列不会报错，只会让某个真实用户填过的字段在
 * 响应里静默消失。与 `dept-read.ts` 的 `USER_PROPERTIES` 逐字同一份（负责人内联
 * 对象用的是同一个实体），这边多一个 `currentAreaId` 属于**投影之外**的手写查询。
 */
const USER_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'avatar', 'detailAddress', 'email', 'entryDate',
  'idCard', 'loginDate', 'loginIp', 'mobile', 'nation', 'nativePlace', 'nickname',
  'realname', 'remark', 'sex', 'status', 'tenantId', 'userType', 'username', 'workNo',
  // `current_area_id` 是 `fetchPaths` 里显式列出的那一项（`currentArea` 的 id 视图），
  // 也是响应里唯一「值为 null 时键仍在」的可空列 —— 漏投影它会让 32 键里少一个。
  'currentAreaId',
]

/**
 * 内联部门：`fetchPaths` 里是 `depts.*`，即 `allScalarFields()` —— 比
 * `SIMPLE_USER_FETCHER` 的 `depts { name() }` 多七个标量。两条形状不能共用。
 */
const DEPT_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'email', 'leafFlag', 'name', 'phone', 'sort',
  'status', 'tenantId',
]

/** 内联角色：`allScalarFields()`，含 `dataScopeDeptIds`（PG 是 `jsonb`）。 */
const ROLE_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'code', 'dataScope', 'name', 'remark',
  'dataScopeDeptIds', 'sort', 'status', 'tenantId', 'type',
]

/** 内联岗位：`allScalarFields()`。 */
const POST_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'code', 'name', 'remark', 'sort', 'status',
]

/** 三张边表各取两列；两列都是 `bigint`，端口自动 `cast(… as text)`。 */
const USER_DEPT_PROPERTIES: readonly string[] = ['userId', 'deptId']
const USER_ROLE_PROPERTIES: readonly string[] = ['userId', 'roleId']
const USER_POST_PROPERTIES: readonly string[] = ['userId', 'postId']

/** `page` 与 `POST list-by-condition` 的排序：`id DESC`（`UserServiceImpl.findPage` 的唯一一句）。 */
const USER_ORDER_BY_ID_DESC: readonly QueryOrder[] = [{ property: 'id', direction: 'desc' }]

/**
 * `simple-list` 的排序：`id ASC`。
 *
 * 与别处**相反**而且有 ORDER BY 的那一条：`findSimpleList` 里写着
 * `orderBy(table.id.asc())`，实测 `['1','2125179612334608384',…]` 严格升序。
 * 六个 `SIMPLE_LIST` 别名在部门 / 角色 / 岗位上都不排序，只有用户这条排 ——
 * 因为用户的 `simple-list` 是**手写实现**，不是 `operations.simpleList()`。
 */
const USER_ORDER_BY_ID_ASC: readonly QueryOrder[] = [{ property: 'id', direction: 'asc' }]

/**
 * 契约 `MODEL:systemUser.queryFields` 的 19 项，顺序即**错误优先级**。
 *
 * 顺序不是「看起来整齐」：`buildParameterCondition` 按 `queryFields` 的顺序遍历，
 * 两个参数都非法时先出现的那个先报错。契约里的顺序是**字母序**
 * （`avatar` → `currentAreaId` → `detailAddress` → … → `workNo`），
 * 于是 `?username=1×&workNo=abc` 报的是 `userType`… 这类顺序只能照抄。
 *
 * 三处容易写错：
 *
 * - `currentAreaId` 的 `errorName` 是 **`id`** 不是 `currentAreaId`：
 *   实测 `?currentAreaId=abc` 回 `请求参数 id 格式错误` —— 它是 `@IdView` 属性，
 *   Jimmer 的 `convertTo` 报的是**目标主键名**；
 * - `entryDate` 是 `localdate`（只认纯日期 / ISO），`loginDate` 是 `datetime`
 *   （认 `yyyy-MM-dd HH:mm:ss` 与 ISO）。两者不能混：
 *   `?entryDate=2024-01-01 00:00:00` 在 JVM 上是 400；
 * - `detailAddress` / `idCard` / `mobile` / `nation` / `nativePlace` / `nickname` /
 *   `realname` / `username` / `workNo` 是 **`like`**；其余字符串是 `text`（EQ）。
 */
const USER_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'avatar', property: 'avatar', kind: 'text', errorName: 'avatar' },
  { parameter: 'currentAreaId', property: 'currentAreaId', kind: 'long', errorName: 'id' },
  { parameter: 'detailAddress', property: 'detailAddress', kind: 'like', errorName: 'detailAddress' },
  { parameter: 'email', property: 'email', kind: 'text', errorName: 'email' },
  { parameter: 'entryDate', property: 'entryDate', kind: 'localdate', errorName: 'entryDate' },
  { parameter: 'idCard', property: 'idCard', kind: 'like', errorName: 'idCard' },
  { parameter: 'loginDate', property: 'loginDate', kind: 'datetime', errorName: 'loginDate' },
  { parameter: 'loginIp', property: 'loginIp', kind: 'text', errorName: 'loginIp' },
  { parameter: 'mobile', property: 'mobile', kind: 'like', errorName: 'mobile' },
  { parameter: 'nation', property: 'nation', kind: 'like', errorName: 'nation' },
  { parameter: 'nativePlace', property: 'nativePlace', kind: 'like', errorName: 'nativePlace' },
  { parameter: 'nickname', property: 'nickname', kind: 'like', errorName: 'nickname' },
  { parameter: 'realname', property: 'realname', kind: 'like', errorName: 'realname' },
  { parameter: 'remark', property: 'remark', kind: 'text', errorName: 'remark' },
  { parameter: 'sex', property: 'sex', kind: 'text', errorName: 'sex' },
  { parameter: 'status', property: 'status', kind: 'int', errorName: 'status' },
  { parameter: 'userType', property: 'userType', kind: 'int', errorName: 'userType' },
  { parameter: 'username', property: 'username', kind: 'like', errorName: 'username' },
  { parameter: 'workNo', property: 'workNo', kind: 'like', errorName: 'workNo' },
]

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」。 */
const NO_LIMIT = 2147483647

/** 一行 `system_users`（`db.queries()` 的返回形状：属性名，不是列名）。 */
export interface UserRow {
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
  /**
   * `current_area_id`：**在 `USER_PROPERTIES` 之外**单独投影。
   *
   * 它必须参与投影（响应里 `currentAreaId` 恒在、`currentArea` 靠它查），但
   * `system_area` 的行不能走 `queries()`（两处 schema 不一致，见
   * `areaRowsOf()`），所以它只当「裸外键值」用，不做模型关联。
   */
  readonly currentAreaId: unknown
}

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

interface PostRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly code: unknown
  readonly name: unknown
  readonly remark: unknown
  readonly sort: unknown
  readonly status: unknown
}

/** 一行 `system_user_dept` / `system_user_role` / `system_user_post`。 */
interface EdgeRow {
  readonly userId: unknown
}

interface UserDeptEdge extends EdgeRow {
  readonly deptId: unknown
}

interface UserRoleEdge extends EdgeRow {
  readonly roleId: unknown
}

interface UserPostEdge extends EdgeRow {
  readonly postId: unknown
}


/**
 * 六个 `page` 条件参数，**顺序即错误优先级**，逐字照抄
 * `SystemUserController.toUserPageQuery()` 的委托顺序：
 *
 * ```
 * createTime → username → mobile → status → deptId → roleId → pageNo → pageSize
 * ```
 *
 * 182 实测（`p_upage*.py`，JVM `:48095`）：
 *
 * | 请求 | 报的是 |
 * | --- | --- |
 * | `createTime=bad&username=a&username=b` | `createTime`（最前） |
 * | `username=a&username=b&status=abc` | `username`（重复键先于取值） |
 * | `mobile=a&mobile=b&status=abc` | `mobile` |
 * | `mobile=a&username=b&username=c` | `username`（**username 先于 mobile**） |
 * | `status=abc&deptId=abc` | `status` |
 * | `deptId=abc&roleId=abc` | `deptId` |
 * | `pageNo=abc&pageSize=abc` | `pageNo` |
 * | `pageSize=2147483648` | `pageSize` |
 *
 * 与其它模块的**两处**不同：
 * - `username` / `mobile` 的运算符是 `ilike`（大小写不敏感、任意位置、**trim**），
 *   而 `status` 是 `Int?` 精确相等 —— 三者都在 `UserServiceImpl.findPage` 里手写；
 * - `status` 在这里走**委托**（`Int?` 的 `convertTo`）：`?status=` / `?status=%20`
 *   / `?status=0,1` 全是 **400**，而别处的 `values()` 会把它们当「没给」或只取
 *   逗号前的第一段。这条最容易被「顺手复用 parameterFilters」写反。
 */
export type UserPageQuery = {
  /** `createTime` 区间；元素数 0~2。实测 `createTime=` / `%20` → 200 不过滤。 */
  readonly createTimeRange: readonly string[]
  readonly username: string | null
  readonly mobile: string | null
  readonly status: number | null
  readonly deptId: string | null
  readonly roleId: string | null
}

/**
 * `list-by-condition` 会真正参与过滤的标量（`supportsEntityCondition()` 之后剩下的）。
 *
 * 23 个文字列**全部**参与 —— `password` 也在里面（实测 `{"password":"x"}` 命中 111 行、
 * `{"password":"1"}` 命中 145 行、`{"password":1}` 命中 145 行、`{"password":true}`
 * 命中 0 行）。这条看起来像漏洞，但它是 JVM 的行为：`buildCondition` 不看
 * `excludePaths`（那只管响应投影）。
 *
 * `entryDate` 走 `localdate` 判据而不是 `text`：它必须接受 epochDay 数字、`[y,m,d]`
 * 数组与 ISO 文本，空串 / 空数组 / `null` 等于没提交，`1.5` / `true` / `{}` 是 400。
 * 详见 `system-api` 的 `localDateOf()`。
 */
const USER_ENTITY_SCALARS: Readonly<Record<string, EntityFilterScalar>> = {
  id: { property: 'id', kind: 'long' },
  tenantId: { property: 'tenantId', kind: 'long' },
  createTime: { property: 'createTime', kind: 'datetime' },
  updateTime: { property: 'updateTime', kind: 'datetime' },
  loginDate: { property: 'loginDate', kind: 'datetime' },
  status: { property: 'status', kind: 'int' },
  userType: { property: 'userType', kind: 'int' },
  entryDate: { property: 'entryDate', kind: 'localdate' },
  remark: { property: 'remark', kind: 'text' },
  email: { property: 'email', kind: 'text' },
  username: { property: 'username', kind: 'text' },
  nickname: { property: 'nickname', kind: 'text' },
  mobile: { property: 'mobile', kind: 'text' },
  sex: { property: 'sex', kind: 'text' },
  avatar: { property: 'avatar', kind: 'text' },
  loginIp: { property: 'loginIp', kind: 'text' },
  detailAddress: { property: 'detailAddress', kind: 'text' },
  idCard: { property: 'idCard', kind: 'text' },
  nation: { property: 'nation', kind: 'text' },
  nativePlace: { property: 'nativePlace', kind: 'text' },
  realname: { property: 'realname', kind: 'text' },
  workNo: { property: 'workNo', kind: 'text' },
  password: { property: 'password', kind: 'text' },
}

/**
 * 提交了但不参与过滤、**形状错了仍然是 400** 的键。
 *
 * 全部实测过（`p_ulbc*.py`）：`{"deptId":{"x":1}}` / `{"zzz":1}` / `{"sort":1}` /
 * `{"id2":1}` 一律 **200 不参与**；而 `{"deptIds":null}` / `{"deptIds":[null]}` /
 * `{"depts":101}` / `{"currentArea":1}` / `{"currentAreaId":{}}` 是 400。
 */
const USER_ENTITY_SPEC: EntityFilterSpec = {
  scalars: USER_ENTITY_SCALARS,
  ignored: {
    // `@Serialized List<long>`：整体 `null` 与元素 `null` 都是 400（原始类型）。
    deptIds: 'longlist',
    roleIds: 'longlist',
    postIds: 'longlist',
    // `List<SystemDept>` / `List<SystemRole>` / `List<Post>`：元素必须是对象。
    depts: 'associationlist',
    roles: 'associationlist',
    posts: 'associationlist',
    // 单个实体关联：对象或 `null` 合法，裸标量是 400。
    currentArea: 'association',
    updater: 'association',
    creator: 'association',
    // `@IdView` 别名：读成 id-only 关联后被 `supportsEntityCondition()` 跳过，
    // 但形状仍按 `long` 校验（`{"currentAreaId":{}}` 是 400）。
    currentAreaId: 'long',
    updaterId: 'long',
    creatorId: 'long',
  },
}

/** `simple-list` / `list-all-simple` 用的极简投影：`SIMPLE_USER_FETCHER` + id。 */
const SIMPLE_USER_PROPERTIES: readonly string[] = ['id', 'nickname', 'realname']

/** `simple-list` 的内联部门只 fetch `name()`，所以只有两列。 */
const SIMPLE_DEPT_PROPERTIES: readonly string[] = ['id', 'name']

/**
 * 用户读侧。
 *
 * 所有查询都带租户过滤 `WHERE tenant_id = <visitTenantId>`：`UserServiceImpl` 的
 * 每一处都是 `context.visitTenantId?.let { … }`，`null`（匿名 / 无租户）时不加条件
 * —— 那种请求在鉴权层就已经 401 了。182 实测 `tenant-id: 2001` 打 `get?id=1` 回
 * `data: null`（用户 1 在 2002 下）。
 */
@Single()
export class UserReadService {
  constructor(@inject(GRM_DB) private readonly db: UserReadDbConnection) {}

  /**
   * `GET /system/user/page`（`UserServiceImpl.findPage`）。
   *
   * 逐条对齐 182 上的分页矩阵 —— **三个分支的顺序也是契约**：
   *
   * | 先判 | 输入 | JVM 结果 |
   * | --- | --- | --- |
   * | 1 | `pageSize ∈ {-1, 0, 2147483647}` | 全量、`id DESC`、`total` = 行数；**无视 `pageNo`** |
   * | 2 | 其余且 `pageNo < 1` | `{list: [], total: "0"}` |
   * | 3 | 其余且 `pageSize < -1` | 400（JVM 文案 `offset is too big`，见下） |
   * | 4 | `offset >= total` | `{list: [], total: <真实总数>}` |
   *
   * 顺序证据：`pageSize=0&pageNo=-5` 回全量（先命中 1）、`pageSize=-2&pageNo=0`
   * 回空页不报错（先命中 2）、`pageSize=-2&pageNo=1` 才是 400。
   *
   * **唯一有意偏离**：第 3 支 JVM 回的是 Jimmer 内部守卫的英文 `offset is too big`，
   * 这里回 400 `分页范围非法` —— 与 `system-foundation` / `system-runtime-crud` /
   * `dept-read` / `role-read` / `post-read` 的既有口径一致。六个模块各回一种文案比
   * 偏离本身更难排查。台账已按「有意偏离」记账。
   *
   * ## 条件的运算符与边界（全部实测）
   *
   * | 参数 | 运算符 | 实测 |
   * | --- | --- | --- |
   * | `username` | `ilike`（**trim**、不转义 `%`） | `?username=dz` 命 2 行、`%20dz%20` 同 |
   * | `mobile` | `ilike` | `?mobile=139` 命 2 行、`?mobile=00002222` 命 1 行（**不是**左锚定） |
   * | `status` | `Int?` EQ | `?status=9` 回 0 行不报错、`?status=01` 命 139 行 |
   * | `createTime` | 闭区间 | 只给起点 = `>=` 起点 |
   * | `deptId` | int64 + **整棵子树** | `101` 命 13 行、`100` 命 14 行、`999999` 命 0 行 |
   * | `roleId` | int64 | `?roleId=1` 命 4 行 |
   */
  async findPage(
    pageNo: number,
    pageSize: number,
    query: UserPageQuery,
    visitTenantId: string | null = null,
  ): Promise<UserPage> {
    const filters = await this.pageFilters(query, visitTenantId)
    if (pageSize === -1 || pageSize === 0 || pageSize === NO_LIMIT) {
      const rows = await this.userRows(filters, USER_ORDER_BY_ID_DESC)
      return { list: await this.viewsOf(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    const total = await this.userPort().count({ filters })
    if (!Number.isSafeInteger(offset) || offset >= total) {
      // 越界页仍要给出真实 `total`：前端拿它算总页数。
      return { list: [], total: String(total) }
    }
    const rows = await this.userRows(filters, USER_ORDER_BY_ID_DESC, {
      limit: pageSize,
      offset,
    })
    return { list: await this.viewsOf(rows), total: String(total) }
  }

  /**
   * `GET /system/user/simple-list` 与 `GET /system/user/list-all-simple`。
   *
   * 两个端点**同一份实现**（`installUserEndpoints` 里两次 `service.findSimpleList()`），
   * 而且**忽略所有 query 参数**：实测 `?status=0` / `?status=abc` / `?pageNo=99` /
   * `?pageSize=1` 都回同一份 139 行、不报错 —— 因为它读的是 `call.queryParameters`
   * 一个都不碰。
   *
   * 形状 5 个键：`{id, [nickname], [realname], depts, deptIds}`。`depts` 的元素只有
   * `{id, [name]}`（`SIMPLE_USER_FETCHER` 只 fetch `depts { name() }`）。
   *
   * **过滤 `status = 1`**：`findSimpleList` 里那句 `where(table.status eq ENABLED_STATUS)`
   * 是唯一实现。2026-11-24 复核证伪了旧记录里「停用用户仍在列表里」那条 ——
   * 把任一行的 `status` 改成 0 它立刻从列表里消失（实测 `wt10` / `tn03` / `qd01` /
   * `cu01` / `probeB` / `ups01` 这六个 `status != 1` 的用户都不在 139 行里）。
   */
  async findSimpleList(visitTenantId: string | null = null): Promise<readonly UserSimpleView[]> {
    const filters = withTenant(
      [{ kind: 'equals', property: 'status', value: ENABLED_STATUS }],
      visitTenantId,
    )
    const rows = await this.db
      .queries<UserRow>(USER_MODEL, SIMPLE_USER_PROPERTIES)
      .list({ filters, orders: USER_ORDER_BY_ID_ASC })
    if (rows.length === 0) {
      return []
    }
    const deptsByUser = await this.simpleDeptsOf(rows)
    return rows.map((row) => simpleViewOf(row, deptsByUser.get(String(row.id)) ?? []))
  }

  /**
   * `GET /system/user/get?id=`。
   *
   * 形状与 `page` 的行**逐字节相同**（实测 `create` 的响应与 `get` 的响应相等）；
   * 不存在时回 `null`（不是 404）—— 实测 `?id=888001`（另一个租户的用户）回
   * `{code:0, data:null}`。
   */
  async findOne(
    id: string,
    visitTenantId: string | null = null,
    session?: OrmSession,
  ): Promise<UserView | null> {
    // `id` 是 `long`：判据用 `equals` + **字符串**值（19 位编号过 `Number` 会丢精度）。
    const rows = await this.userRows(
      withTenant([{ kind: 'equals', property: 'id', value: id }], visitTenantId),
      [],
      { limit: 1 },
      session,
    )
    const [view] = await this.viewsOf(rows, session)
    return view ?? null
  }

  /**
   * `POST /system/user/list-by-condition`（`buildCondition` 路径）。
   *
   * 与 `page` **不是同一条路径**：这里的字符串一律 `ilike '%v%'`（不 trim、不转义）、
   * 非字符串 `eq`，而且 `id` / `createTime` / `updateTime` / `loginDate` / `password`
   * 全部参与过滤（不看 `queryFields`）。空体 / 空白体 / `null` / `{}` → 无条件、
   * `id DESC`（实测四种输入逐字节相同）。
   *
   * 租户条件**恒挂**（`tenantCondition()`），与 `buildCondition` 里的 `tenantId`
   * 是 AND：实测 `{"tenantId":2001}` 回 0 行、`{"username":"othertenant"}` 回 0 行
   * （那个用户在 2001 下）。
   */
  async findListByCondition(
    condition: Readonly<Record<string, unknown>>,
    visitTenantId: string | null = null,
  ): Promise<readonly UserView[]> {
    const rows = await this.userRows(
      withTenant(entityFilters(condition, USER_ENTITY_SPEC), visitTenantId),
      USER_ORDER_BY_ID_DESC,
    )
    return this.viewsOf(rows)
  }

  /**
   * `page` 的六个条件 → 判据。
   *
   * 写成一组显式 `if` 而不是复用一个 `queryFields` 表：运算符本身就不一样
   * （`username` / `mobile` 是 `contains`（= `ilike`），而 `status` / `deptId` /
   * `roleId` 是 `equals`），而且 `deptId` 要先展开成整棵子树。合成一张表就得给
   * `parameterFilters` 加三种新 kind，而那几个 kind 在别处并不成立。
   */
  private async pageFilters(
    query: UserPageQuery,
    visitTenantId: string | null,
  ): Promise<readonly FieldFilter[]> {
    const filters: FieldFilter[] = []
    // ① `createTime` 闭区间（`queryDateTimeRange` 已经把两段解析成 `yyyy-MM-dd HH:mm:ss`）。
    const [start, end] = query.createTimeRange
    if (start !== undefined) {
      filters.push({ kind: 'gte', property: 'createTime', value: start })
    }
    if (end !== undefined) {
      filters.push({ kind: 'lte', property: 'createTime', value: end })
    }
    // ② `username` / `mobile`：`optionalTrim()` 之后非空才参与，运算符是 `ilike`
    //    （`contains` 就是它，`%` 由渲染层补，字典里的 `%` / `_` **不转义**）。
    const username = trimmed(query.username)
    if (username !== null) {
      filters.push({ kind: 'contains', property: 'username', value: username })
    }
    const mobile = trimmed(query.mobile)
    if (mobile !== null) {
      filters.push({ kind: 'contains', property: 'mobile', value: mobile })
    }
    // ③ `status`：`Int?` 精确相等（`9` 是合法值，只是回 0 行）。
    if (query.status !== null) {
      filters.push({ kind: 'equals', property: 'status', value: query.status })
    }
    // ④ `deptId`：**整棵子树**。`findDepartmentTreeIds` 先查自身、再按 `parentId in
    //    (frontier)` 逐层展开，最后用 `oneOf` 一次判。空集合（部门不存在）渲染成
    //    恒假 —— 实测 `?deptId=999999` 回 0 行而不是全表。
    //
    //    **不能直接 `oneOf('deptId', …)`**：`SystemUser` 实体上根本没有 `deptId`
    //    这一列（关联在多对多的边表 `system_user_dept` 上），写属性名会当场报
    //    `模型没有属性 "deptId"`。JVM 侧那句是 `where(table.depts { id valueIn ids })`，
    //    在 SQL 里就是 `exists (select 1 from system_user_dept where user_id = u.id
    //    and dept_id in (…))`；这里用「先取边表的 user_id 集合、再 `id in`」等价复刻
    //    —— 两次往返而不是子查询，但判据形状仍是端口承认的两种之一。
    if (query.deptId !== null) {
      const deptIds = await this.findDepartmentTreeIds(query.deptId, visitTenantId)
      filters.push(await this.usersOfEdges(USER_DEPT_MODEL, USER_DEPT_PROPERTIES, 'deptId', [...deptIds]))
    }
    // ⑤ `roleId`：int64 精确相等，同样走边表（理由同 ④）。
    if (query.roleId !== null) {
      filters.push(await this.usersOfEdges(USER_ROLE_MODEL, USER_ROLE_PROPERTIES, 'roleId', [query.roleId]))
    }
    return withTenant(filters, visitTenantId)
  }

  /**
   * `findDepartmentTreeIds(rootId)`：根 + 递归的全部子部门。
   *
   * 逐层 `parentId in (frontier)` 直到 frontier 空（Kotlin 的 `while (frontier.isNotEmpty())`
   * + `filter(result::add)`）。`Set` 累积而不是 `List`：脏数据成环时 `Set` 天然去重，
   * `List` 会无限增长 —— JVM 那边用的也是 `linkedSetOf()`。
   *
   * 起始那一步**不判 `status`**、也不判成环：实测 `?deptId=112`（`status = 0`
   * 的部门）照样把它的子树带进来。
   */
  private async findDepartmentTreeIds(
    rootId: string,
    visitTenantId: string | null,
  ): Promise<ReadonlySet<string>> {
    const result = new Set<string>()
    const roots = await this.db
      .queries<{ readonly id: unknown }>(DEPT_MODEL, ['id'])
      .list({
        filters: withTenant([{ kind: 'equals', property: 'id', value: rootId }], visitTenantId),
      })
    for (const row of roots) {
      result.add(String(row.id))
    }
    let frontier = new Set(result)
    while (frontier.size > 0) {
      const children = await this.db
        .queries<{ readonly id: unknown }>(DEPT_MODEL, ['id'])
        .list({
          filters: withTenant(
            [{ kind: 'oneOf', property: 'parentId', value: [...frontier] }],
            visitTenantId,
          ),
        })
      const next = new Set<string>()
      for (const row of children) {
        const id = String(row.id)
        if (!result.has(id)) {
          result.add(id)
          next.add(id)
        }
      }
      frontier = next
    }
    return result
  }

  /**
   * 边表 `属性 in (…)` 命中的 `user_id` 集合 → 一条 `id oneOf` 判据。
   *
   * 三处关联条件（`deptId` / `roleId`，将来还有 `postId`）在 JVM 上都是
   * `where(table.<关联> { id <判据> })`，即一次 `exists` 子查询；用户实体上没有
   * 这几列，只能退到边表。**空集合**（部门 / 角色不存在）要渲染成恒假而不是
   * 「不过滤」—— 实测 `?deptId=999999` 回 0 行、`?roleId=999999` 回 0 行。
   */
  private async usersOfEdges(
    modelName: string,
    properties: readonly string[],
    property: 'deptId' | 'roleId' | 'postId',
    values: readonly unknown[],
  ): Promise<FieldFilter> {
    if (values.length === 0) {
      return { kind: 'oneOf', property: 'id', value: [] }
    }
    const edges = await this.db.selects<EdgeRow>(modelName, properties).whereIn(property, values)
    return {
      kind: 'oneOf',
      property: 'id',
      value: [...new Set(edges.map((edge) => String(edge.userId)))],
    }
  }

  /**
   * 用户行的唯一读入口（投影、条件、排序只有这一份）。
   *
   * 两个调用方（`page` / `get` / `list-by-condition` / 写侧回读）都从这里出，
   * 于是「`COUNT(*)` 与列表用了不同的 WHERE」这类缺陷在结构上不可能发生。
   * 写侧回读用的是同一个投影（`UserView` 是 32 键的全量形状），所以写侧也调它。
   */
  async userRows(
    filters: readonly FieldFilter[],
    orders: readonly QueryOrder[] = [],
    page?: { readonly limit: number; readonly offset?: number },
    session?: OrmSession,
  ): Promise<readonly UserRow[]> {
    const port = this.userPort(session)
    if (page === undefined) {
      return port.list({ filters, orders })
    }
    return port.range({ filters, orders, limit: page.limit, offset: page.offset ?? 0 })
  }

  /**
   * `GET /system/user/export-excel` 的行来源（通用 `page(1, -1, conditions)`）。
   *
   * ## 为什么不是 `findPage`
   *
   * Kotlin 的 `SystemUserExcelImpl.load` 第一句是
   * `query.page(1, -1, conditions).list` —— 那是
   * `PersistentCrudOperations.page`，判据来自契约 `queryFields`（19 项），
   * 而 {@link findPage} 是 `UserServiceImpl.findPage` 的翻译（四组手写条件 +
   * `username`/`mobile` 的 ilike + `deptId` 整棵子树 + `roleId`）。
   * 两条**不是同一条查询**，实测差异：
   *
   * | 参数 | 这个端点（契约 `queryFields`） | `/page`（`findPage`） |
   * | --- | --- | --- |
   * | `username` | `LIKE`（任意位置） | ilike + **trim** |
   * | `sex` / `remark` / `email` / `avatar` / `loginIp` | **EQ** | 不认 |
   * | `detailAddress` / `idCard` / `nation` / `nativePlace` / `nickname` / `realname` / `workNo` | `LIKE` | 不认 |
   * | `entryDate` / `loginDate` / `currentAreaId` / `userType` | 认 | 不认 |
   * | `createTime` | 不认 | **认**（区间） |
   * | `deptId` / `roleId` | 不认 | 认 |
   * | 排序 | `id DESC`（`defaultOrders` 空 → 兜底） | `id DESC` |
   *
   * 实测两端点：`?sex=9` 在导出上回 3 行（`zi001` / `zord01` / `zx13`）、
   * `?username=zm` 回 2 行（`zm002` / `zm001`）；`?deptId=101` 在导出上**回全表**
   * （不是过滤后 13 行）。
   *
   * 租户条件照挂（`withTenant`）：`PersistentCrudOperations.page` 里也有
   * `where(table.tenantCondition())`。
   */
  async findExportRows(
    conditions: Readonly<Record<string, readonly string[]>> = {},
    visitTenantId: string | null = null,
  ): Promise<readonly UserRow[]> {
    const filters = withTenant(parameterFilters(conditions, USER_QUERY_FIELDS), visitTenantId)
    return await this.userRows(filters, USER_ORDER_BY_ID_DESC)
  }

  /**
   * `findResponseRequired(id)`：写侧回读（`create` / `upsert` 收尾都调它）。
   *
   * 与 {@link findOne} 的差别只有失败语义：这里查不到要抛业务错误
   * `1002003003 用户不存在`，`findOne` 回 `null`。两条都是 Kotlin 的原文。
   */
  async findResponseRequired(
    id: string,
    visitTenantId: string | null,
    session?: OrmSession,
  ): Promise<UserView> {
    const view = await this.findOne(id, visitTenantId, session)
    if (view === null) {
      throw userNotExists()
    }
    return view
  }

  /** 用户行的唯一投影入口：属性清单只有这一份。 */
  userPort(session?: OrmSession): QueryPort<UserRow> {
    return session === undefined
      ? this.db.queries<UserRow>(USER_MODEL, USER_PROPERTIES)
      : this.db.queriesIn<UserRow>(session, USER_MODEL, USER_PROPERTIES)
  }

  /**
   * 原始行 → 全量行形状（补 `deptName` / 三个关联数组 / `currentArea` / 两份字典翻译）。
   *
   * 一次批处理、四条额外查询（三张边表 + 目标行），没有 N+1：用户页一次 10 行，
   * 逐行查会变成 40 条语句。
   */
  async viewsOf(
    rows: readonly UserRow[],
    session?: OrmSession,
  ): Promise<readonly UserView[]> {
    if (rows.length === 0) {
      return []
    }
    const userIds = rows.map((row) => String(row.id))
    // 三张边表各一条 `IN`；复合主键表没有模型，只能走 `selects()` / `selectsIn()`。
    // 事务内回读必须落在 `session` 上，否则 PostgreSQL 上看不到本事务刚写的边。
    const [deptEdges, roleEdges, postEdges] = await Promise.all([
      session === undefined
        ? this.db.selects<UserDeptEdge>(USER_DEPT_MODEL, USER_DEPT_PROPERTIES).whereIn('userId', userIds)
        : this.db.selectsIn<UserDeptEdge>(session, USER_DEPT_MODEL, USER_DEPT_PROPERTIES).whereIn('userId', userIds),
      session === undefined
        ? this.db.selects<UserRoleEdge>(USER_ROLE_MODEL, USER_ROLE_PROPERTIES).whereIn('userId', userIds)
        : this.db.selectsIn<UserRoleEdge>(session, USER_ROLE_MODEL, USER_ROLE_PROPERTIES).whereIn('userId', userIds),
      session === undefined
        ? this.db.selects<UserPostEdge>(USER_POST_MODEL, USER_POST_PROPERTIES).whereIn('userId', userIds)
        : this.db.selectsIn<UserPostEdge>(session, USER_POST_MODEL, USER_POST_PROPERTIES).whereIn('userId', userIds),
    ])
    const dictPort = session === undefined
      ? dictionaryPortOf(this.db)
      : dictionaryPortIn(this.db, session)
    const [depts, roles, posts, labels, sexLabels, areas] = await Promise.all([
      this.targetRows<DeptRow>(DEPT_MODEL, DEPT_PROPERTIES, deptEdges.map((edge) => edge.deptId), session),
      this.targetRows<RoleRow>(ROLE_MODEL, ROLE_PROPERTIES, roleEdges.map((edge) => edge.roleId), session),
      this.targetRows<PostRow>(POST_MODEL, POST_PROPERTIES, postEdges.map((edge) => edge.postId), session),
      commonStatusLabels(dictPort),
      userSexLabels(dictPort),
      this.areaRowsOf(rows, session),
    ])
    const deptsById = new Map(depts.map((row) => [String(row.id), row]))
    const rolesById = new Map(roles.map((row) => [String(row.id), row]))
    const postsById = new Map(posts.map((row) => [String(row.id), row]))
    return rows.map((row) => {
      const userId = String(row.id)
      const userDepts = deptEdges
        .filter((edge) => String(edge.userId) === userId)
        .map((edge) => deptsById.get(String(edge.deptId)))
        .filter((dept): dept is DeptRow => dept !== undefined)
      const userRoles = roleEdges
        .filter((edge) => String(edge.userId) === userId)
        .map((edge) => rolesById.get(String(edge.roleId)))
        .filter((role): role is RoleRow => role !== undefined)
      const userPosts = postEdges
        .filter((edge) => String(edge.userId) === userId)
        .map((edge) => postsById.get(String(edge.postId)))
        .filter((post): post is PostRow => post !== undefined)
      return userViewOf(row, {
        depts: userDepts,
        roles: userRoles,
        posts: userPosts,
        labels,
        sexLabels,
        // `currentAreaId` 为 `null` 或指向不存在的行 → 传 `undefined`，于是
        // `currentArea` 整键缺失（实测 `flat01` 的 `current_area_id = 99999` 是悬挂 id，
        // 响应里既没有 `currentArea` 也没有 `currentAreaId` 的字符串值 ——
        // `currentAreaId` 仍是 `null`）。
        area: row.currentAreaId === null || row.currentAreaId === undefined
          ? undefined
          : areas.get(String(row.currentAreaId)),
      })
    })
  }

  /**
   * 一批目标行（部门 / 角色 / 岗位）：一条 `IN`、**不带 `ORDER BY`**。
   *
   * 顺序就是这条 `IN` 的返回顺序 —— 与 JVM 侧 `SELECT … WHERE id = any($1)` 的
   * 返回顺序同源。加 `ORDER BY` 会让「与 JVM 逐字节相同」在别的库上立刻不成立，
   * 而排查时的第一反应会是「数据不同」（见文件头的顺序对照表）。
   *
   * 空 `IN` 由端口处理成「不发语句、回空」（`oneOf` 渲染成恒假）。
   */
  private targetRows<Row>(
    modelName: string,
    properties: readonly string[],
    ids: readonly unknown[],
    session?: OrmSession,
  ): Promise<readonly Row[]> {
    const values = [...new Set(ids.filter((id) => id !== null && id !== undefined).map(String))]
    if (values.length === 0) {
      return Promise.resolve([])
    }
    const port = session === undefined
      ? this.db.queries<Row>(modelName, properties)
      : this.db.queriesIn<Row>(session, modelName, properties)
    return port.list({
      filters: [{ kind: 'oneOf', property: 'id', value: values }],
    })
  }

  /**
   * `currentArea` 的行：**手写小查询**，因为 `system_area` 的 schema 在两个环境不同。
   *
   * 真库 真库 `system_area` 有 8 列（含 `create_time` / `update_time`）；
   * 而 `V1000.151668242__model_jimmer_generated.sql` 建的那份只有
   * `id / name / type / parent_id`。`entity-model` 的 `Area` 刻意只声明 4 列
   * （见那个实体的注释），所以这里不能走 `queries()` —— 投影里多两列就会在
   * 只有 4 列的库上撞 `no such column`。
   *
   * 于是「两个时间戳取到了就写、取不到就省略」：`try/catch` 逐条试探，
   * 失败则整批省略这两个键（响应里 `currentArea` 只剩 `{id, name, type}`）。
   * 不做 `to_char` 之类的方言分支：`dateTimeText()` 已经把 `Date` 与 TEXT 两种
   * 形状都归一了。
   *
   * 逐行而不是整批：`system_area` 有 3662 行（中国行政区划全量），
   * `where id = any($1)` 走主键索引，一次一批没有性能理由。
   */
  private async areaRowsOf(
    rows: readonly UserRow[],
    session?: OrmSession,
  ): Promise<ReadonlyMap<string, UserAreaView>> {
    const ids = [...new Set(
      rows.map((row) => row.currentAreaId).filter((id) => id !== null && id !== undefined).map(String),
    )]
    if (ids.length === 0) {
      return new Map()
    }
    const found = new Map<string, UserAreaView>()
    const connection = this.db.connection()
    const placeholder = (index: number): string =>
      connection.placeholder === 'numbered' ? `$${index}` : '?'
    const query = session === undefined
      ? <R extends object>(text: string, params?: readonly unknown[]) => connection.query<R>(text, params)
      : <R extends object>(text: string, params?: readonly unknown[]) => session.query<R>(text, params)
    for (const id of ids) {
      const area = await this.areaRowOf(query, placeholder(1), id)
      if (area !== null) {
        found.set(id, area)
      }
    }
    return found
  }

  /**
   * 单行 `system_area`。
   *
   * 两条语句依次试：先带两个时间戳，撞 `no such column` 就退回四列。用
   * `unknown` 收 `connection().query` 的返回形状（驱动之间略有差别），只取 `rows`。
   */
  private async areaRowOf(
    query: <R extends object>(text: string, params?: readonly unknown[]) => Promise<{ rows: R[] }>,
    placeholder: string,
    id: string,
  ): Promise<UserAreaView | null> {
    const base = 'select id, name, type from system_area where id = ' + placeholder
    try {
      const full = await query<{ id: unknown; name: unknown; type: unknown; create_time?: unknown; update_time?: unknown }>(
        'select id, name, type, create_time, update_time from system_area where id = ' + placeholder,
        [id],
      )
      const [row] = full.rows
      if (row === undefined) {
        return null
      }
      return {
        id: String(row.id),
        ...optional('createTime', dateTimeText(row.create_time)),
        ...optional('updateTime', dateTimeText(row.update_time)),
        ...optional('name', optionalText(row.name)),
        type: Number(row.type),
      }
    } catch {
      // 只有四列的库（sqlite 迁移基线 / 裁剪过的部署）：退回最小投影。
      const small = await query<{ id: unknown; name: unknown; type: unknown }>(base, [id])
      const [row] = small.rows
      if (row === undefined) {
        return null
      }
      return {
        id: String(row.id),
        ...optional('name', optionalText(row.name)),
        type: Number(row.type),
      }
    }
  }

  /**
   * `simple-list` 的部门：一条边表 `IN` + 一条 `IN` 取 `{id, name}`。
   *
   * 与全量路径的差别：这里的内联部门只有两列（`SIMPLE_USER_FETCHER` 的
   * `depts { name() }`），而且**顺序不同源** —— 实测 `2125187632598831104` 上是
   * `101, 105, 103`（= 边表 ctid 序），而 `get` 是 `105, 101, 103`。两条路径各自
   * 照抄自己的 SQL 形状即可，不要试图统一。
   */
  private async simpleDeptsOf(
    rows: readonly UserRow[],
  ): Promise<ReadonlyMap<string, readonly UserSimpleDeptView[]>> {
    const userIds = rows.map((row) => String(row.id))
    const edges = await this.db
      .selects<UserDeptEdge>(USER_DEPT_MODEL, USER_DEPT_PROPERTIES)
      .whereIn('userId', userIds)
    if (edges.length === 0) {
      return new Map()
    }
    const depts = await this.targetRows<{ readonly id: unknown; readonly name: unknown }>(
      DEPT_MODEL,
      SIMPLE_DEPT_PROPERTIES,
      edges.map((edge) => edge.deptId),
    )
    const byId = new Map(depts.map((dept) => [String(dept.id), dept]))
    const grouped = new Map<string, UserSimpleDeptView[]>()
    for (const edge of edges) {
      const userId = String(edge.userId)
      const dept = byId.get(String(edge.deptId))
      if (dept === undefined) {
        continue
      }
      const list = grouped.get(userId)
      const view: UserSimpleDeptView = {
        id: String(dept.id),
        ...optional('name', optionalText(dept.name)),
      }
      if (list === undefined) {
        grouped.set(userId, [view])
      } else {
        list.push(view)
      }
    }
    return grouped
  }
}

/**
 * 一行 `system_users` + 关联 → 全量响应对象。
 *
 * 键序见 `model/user-model.ts` 的 `UserView` 注释（`JSON.stringify` 保序，
 * 对拍按字节比）：
 *
 * ```
 * id, createTime, updateTime, avatar, detailAddress, email, entryDate, idCard,
 * loginDate, loginIp, mobile, nation, nativePlace, nickname, realname, remark,
 * sex, status, tenantId, userType, username, workNo,
 * deptName, depts, [currentArea], roles, posts,
 * deptIds, currentAreaId, roleIds, postIds, [sex_dictText], [status_dictText]
 * ```
 *
 * `deptName` = `depts.mapNotNull(name).joinToString()`，Kotlin 的 `joinToString()`
 * 默认分隔符是 `", "`（逗号 + 空格）。`depts` 为空时是**空串**（键在）——
 * 实测 `admin` 那行回 `"deptName": ""`。
 */
function userViewOf(
  row: UserRow,
  related: {
    readonly depts: readonly DeptRow[]
    readonly roles: readonly RoleRow[]
    readonly posts: readonly PostRow[]
    readonly labels: ReadonlyMap<string, string>
    readonly sexLabels: ReadonlyMap<string, string>
    readonly area: UserAreaView | undefined
  },
): UserView {
  const status = Number(row.status)
  const depts = related.depts.map((dept) => deptViewOf(dept, related.labels))
  const roles = related.roles.map((role) => roleViewOf(role, related.labels))
  const posts = related.posts.map((post) => postViewOf(post, related.labels))
  const sex = optionalText(row.sex)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    ...optional('avatar', optionalText(row.avatar)),
    ...optional('detailAddress', optionalText(row.detailAddress)),
    ...optional('email', optionalText(row.email)),
    // `entry_date` 走 `legacyDateText`（儒略 → 公历换算），不是 `dateText`：
    // 182 实测提交 `0001-01-01` 回 `0000-12-30`。
    ...optional('entryDate', legacyDateText(row.entryDate)),
    ...optional('idCard', optionalText(row.idCard)),
    ...optional('loginDate', dateTimeText(row.loginDate)),
    ...optional('loginIp', optionalText(row.loginIp)),
    ...optional('mobile', optionalText(row.mobile)),
    ...optional('nation', optionalText(row.nation)),
    ...optional('nativePlace', optionalText(row.nativePlace)),
    ...optional('nickname', optionalText(row.nickname)),
    ...optional('realname', optionalText(row.realname)),
    ...optional('remark', optionalText(row.remark)),
    ...optional('sex', sex),
    status,
    ...optional('tenantId', optionalText(row.tenantId)),
    userType: Number(row.userType),
    username: optionalText(row.username) ?? '',
    ...optional('workNo', optionalText(row.workNo)),
    deptName: depts.map((dept) => dept.name ?? null).filter((name) => name !== null).join(', '),
    depts,
    ...optional('currentArea', related.area),
    roles,
    posts,
    deptIds: depts.map((dept) => dept.id),
    // 唯一「值为 null 时键仍在」的可空列：它在 `fetchPaths` 里，
    // `AssociationIdPropertyWriter` 恒写。
    //
    // **取的是关联对象的主键，不是原始外键列** —— 这一格实测过两次，方向容易写反：
    // `flat01` / `wt10` 的 `current_area_id = 99999`（`system_area` 里没有这一行）
    // 回的是 `"currentAreaId": null`，**不是** `"99999"`。Kotlin 侧的取值是
    // `associated?.id`，悬挂外键在 JVM 上等于「没有这个值」。
    currentAreaId: related.area?.id ?? null,
    roleIds: roles.map((role) => role.id),
    postIds: posts.map((post) => post.id),
    // 字典翻译：查不到时**整个键缺失**（读侧的实测口径，与写侧 `modifiedEntity` 一致）。
    ...optional('sex_dictText', sex === undefined ? undefined : related.sexLabels.get(sex)),
    ...optional('status_dictText', related.labels.get(String(status))),
  }
}

/**
 * 内联部门：`allScalarFields()` 的十个标量 + 字典翻译。
 *
 * 键序 `id, createTime, updateTime, [email], leafFlag, [name], [phone], [sort],
 * status, [tenantId], status_dictText`。`email` 为 NULL 时缺键（实测 `105` 那行的
 * `email` 是空串 → **键在、值为 `""`**；`112` / `113` 是 NULL → 整键缺失）。
 */
function deptViewOf(row: DeptRow, labels: ReadonlyMap<string, string>): UserDeptView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    ...optional('email', optionalText(row.email)),
    leafFlag: boolValue(row.leafFlag),
    ...optional('name', optionalText(row.name)),
    ...optional('phone', optionalText(row.phone)),
    ...optional('sort', optionalInt(row.sort)),
    status,
    ...optional('tenantId', optionalText(row.tenantId)),
    status_dictText: labels.get(String(status)) ?? '',
  }
}

/**
 * 内联角色：`allScalarFields()` + `dataScopeDeptIds` + 字典翻译。
 *
 * `dataScopeDeptIds` **夹在 `remark` 与 `sort` 之间**（Jimmer 的属性序是字母序，
 * `dataScopeDeptIds` 正好落在 `remark` 之后）—— 位置挪一格，同一个角色在两端的
 * 响应就不是逐字节相同。
 */
function roleViewOf(row: RoleRow, labels: ReadonlyMap<string, string>): UserRoleView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    code: optionalText(row.code) ?? '',
    ...optional('dataScope', optionalInt(row.dataScope)),
    ...optional('name', optionalText(row.name)),
    ...optional('remark', optionalText(row.remark)),
    ...optional('dataScopeDeptIds', longSetOf(row.dataScopeDeptIds)),
    ...optional('sort', optionalInt(row.sort)),
    status,
    ...optional('tenantId', optionalText(row.tenantId)),
    ...optional('type', optionalInt(row.type)),
    status_dictText: labels.get(String(status)) ?? '',
  }
}

/** 内联岗位：`allScalarFields()` + 字典翻译。 */
function postViewOf(row: PostRow, labels: ReadonlyMap<string, string>): UserPostView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    code: optionalText(row.code) ?? '',
    ...optional('name', optionalText(row.name)),
    ...optional('remark', optionalText(row.remark)),
    ...optional('sort', optionalInt(row.sort)),
    status,
    status_dictText: labels.get(String(status)) ?? '',
  }
}

/**
 * 精简行：`id, [nickname], [realname], depts, deptIds`。
 *
 * `nickname` / `realname` 是 `NON_NULL` 序列化 —— NULL 时**整个键缺失**，
 * 不是空串。实测 `{"id":"1","nickname":"管理员","depts":[],"deptIds":[]}`（没有
 * `realname` 键）。
 */
function simpleViewOf(
  row: UserRow,
  depts: readonly UserSimpleDeptView[],
): UserSimpleView {
  return {
    id: String(row.id),
    ...optional('nickname', optionalText(row.nickname)),
    ...optional('realname', optionalText(row.realname)),
    depts,
    deptIds: depts.map((dept) => dept.id),
  }
}

/**
 * `@Serialized Set<Long>` 列 → 十进制字符串数组；`NULL` → `undefined`（键缺失）。
 *
 * 两种方言交回的形状不同：PG 的 `jsonb` 被驱动解析成 JS 数组（元素是 number），
 * sql.js 把列存成 TEXT、交回 `"[112,100]"`。两条都要走。
 *
 * 元素可以是 `null`（`HashSet<Long>` 允许一个 `null`，实测 `wp50-B` 落库是
 * `[null]` 且读回 `[null]`），所以不能用 `String(element)` —— 那会把 `null`
 * 变成 `"null"`，前端就会去勾一个 id 叫 `null` 的节点。
 */
function longSetOf(value: unknown): readonly (string | null)[] | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  const raw = typeof value === 'string' ? (JSON.parse(value) as unknown) : value
  if (!Array.isArray(raw)) {
    return undefined
  }
  return raw.map((element) => (element === null ? null : String(element)))
}

/** `boolean` 列：PG 给布尔、sql.js 给 0/1。 */
function boolValue(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'number') {
    return value !== 0
  }
  const text = String(value).trim().toLowerCase()
  return text === 't' || text === 'true' || text === '1'
}

/**
 * `optionalTrim()`：`null` / 空串 / 全空白 → `null`（不参与过滤）。
 *
 * 与 `textOf` 的「不 trim」相反 —— 这一条是 `UserServiceImpl.findPage` 的
 * `query.username.optionalTrim()?.let { … }`，实测 `?username=` 与 `?username=%20`
 * 都是 200 不过滤，而 `?username=dz` 与 `?username=%20dz%20` 都命中同 2 行。
 */
function trimmed(value: string | null): string | null {
  if (value === null) {
    return null
  }
  const text = value.trim()
  return text.length === 0 ? null : text
}

/**
 * 追加租户判据。
 *
 * 用 `equals` + **十进制字符串**值：`tenant_id` 是 `bigint`，走 `Number` 中转
 * 会在 19 位编号上丢失精度；端口把字符串按列类型绑定，两种方言都精确。
 * `null` 表示「不过滤、看全部」。
 */
function withTenant(
  filters: readonly FieldFilter[],
  visitTenantId: string | null,
): readonly FieldFilter[] {
  return visitTenantId === null
    ? filters
    : [...filters, { kind: 'equals', property: 'tenantId', value: visitTenantId }]
}

/** `UserConstants.USER_NOT_EXISTS`：写侧回读查不到时抛它（不是 404）。 */
function userNotExists(): Error {
  return businessError(1002003003, '用户不存在')
}
