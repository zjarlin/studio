/**
 * 四个日志模块的**读侧**：`page`、`get`、六个 `SIMPLE_LIST` 别名、
 * `POST list-by-condition`。
 *
 * 对应 Kotlin 的**通用** CRUD 实现 —— 四个 Controller 都只继承
 * `CrudController<T>` + `ExcelController<T>`（`OperateLogServiceImpl` 一族全是
 * `ExcelServiceImpl<T>` 的空壳，一个方法都没覆盖），所以四个模型的四个读端点
 * 共用一条 `queryFields` 路径，差别只有元数据。
 *
 * ## 四条实测口径（`/root/wt-probe/logger/{l1,p2,p3,p4}.py`）
 *
 * 1. **`page` 与 `list-by-condition` 的排序是 `id DESC`**；六个别名**没有 ORDER BY**
 *    （实测 `page` 首行 `2125511634903060480`，`list` 首行
 *    `2121834288460120064` —— 两者不是同一个序）。
 * 2. **每一条读都带租户过滤**：`status=true` 989 行 + `status=false` 118 行
 *    = 1107 = 该租户总行数（`p3.py`）。
 * 3. **每一条读都带 `deleted <> 1`**：逻辑删掉的行 `GET /get?id=` 回 `null`
 *    （`p5.py` 的 `delete real` → `delete again=false` → `get deleted=null`）。
 * 4. **空值键的处置分两类**：普通标量为空时**整键不出现**，而 `fetchPaths` 里
 *    点名的 id 属性为空时**写 `null`**（`userId` / `processUserId`）。
 *    `requiredIds` 就是那张名单，见 `contract.ts` 的
 *    `SYSTEM_USER_ROW_PROPERTIES` 注释旁边对 fetchPaths 的说明。
 *
 * ## 分页矩阵与短信/岗位同一份判据
 *
 * | 先判 | 输入 | JVM 结果 |
 * | --- | --- | --- |
 * | 1 | `pageSize ∈ {-1, 0, MAX}` | 全量、`id DESC`、`total` = 行数 |
 * | 2 | 其余且 `pageNo < 1` | `{list: [], total: "0"}` |
 * | 3 | 其余且 `pageSize < -1` | 400（JVM 文案是英文 `offset is too big`） |
 * | 4 | 其余 | `COUNT` + `LIMIT/OFFSET`，`offset >= total` 时不发第二条语句 |
 *
 * 实测（`p2.py`，operate-log）：`pageSize=0` / `-1` 回全量 6643 行、
 * `pageNo=0&pageSize=3` 回空页、`pageSize=-2` 回 400、`pageNo=0&pageSize=-2`
 * 回空页（先判 `pageNo`）、`pageNo=99&pageSize=2` 是**正常翻页**
 * （total 6646、offset 196 命中 2 行；越界那一格是 `pageNo=3324` → 空页）。
 *
 * ## 库访问
 *
 * ```
 * 请求 →（system-api 的强转判据）→ FieldFilter[] → db.queries().list/count/range → 行
 * ```
 *
 * 没有一处列名、没有一句 SQL。`user` 的取法是「先取主行，再按去重后的外键一条
 * `oneOf` 取回」（与 `system-user` 的 `dept-read.ts` 的 `parentRows()` 同一处置）。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { GRM_DB, type FieldFilter, type QueryOrder, type QueryPort } from '@zjarlin/tgm-ext/backend'
import {
  coerceDateTime,
  dateTimeText,
  entityFilters,
  type EntityFilterSpec,
  invalidParameter,
  optional,
  optionalInt,
  optionalText,
  parameterFilters,
  parameterValues,
  type ParameterConditions,
  type QueryFilterSpec,
  convertToInt32,
} from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  API_ACCESS_LOG_MODEL,
  API_ERROR_LOG_MODEL,
  LOGIN_LOG_MODEL,
  OPERATE_LOG_MODEL,
  SYSTEM_USER_LONG_PROPERTIES,
  SYSTEM_USER_MODEL,
  SYSTEM_USER_ROW_PROPERTIES,
  SYSTEM_USER_TIME_PROPERTIES,
  type LoggerDbConnection,
} from '../contract.ts'
import type { ApiAccessLogView, ApiAccessLogRow } from '../model/api-access-log-model.ts'
import type { ApiErrorLogView, ApiErrorLogRow } from '../model/api-error-log-model.ts'
import type { LoginLogView, LoginLogRow } from '../model/login-log-model.ts'
import type { OperateLogView, OperateLogRow } from '../model/operate-log-model.ts'

/** 四个模型的代码（契约键，也是本服务的方法参数）。 */
export type LoggerModelCode = 'operateLog' | 'loginLog' | 'apiAccessLog' | 'apiErrorLog'

/** `page` 的响应：`total` 是**字符串**（Kotlin `PageResult.total: Long`）。 */
export interface LoggerPage<Row> {
  readonly list: readonly Row[]
  readonly total: string
}

/** 六个别名 / `page` / `page-list` 共用的条件集合（参数名 → 原始字符串值）。 */
export type LoggerConditions = ParameterConditions

/** 一行 + 总数（`page-list` 要自己再加工，不能直接用视图）。 */
export interface LoggerRowPage<Row> {
  readonly rows: readonly Row[]
  readonly total: string
}

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」。 */
const NO_LIMIT = 2147483647

/** `pageSize` 的三个「不限」取值（与短信读侧同一份判据，见文件头）。 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

/** `page` / `list-by-condition` 的排序。六个别名**不用**它。 */
const ID_DESC: readonly QueryOrder[] = [{ property: 'id', direction: 'desc' }]

/** 逻辑删除判据（`LOGICAL_DELETED.readFilter` 的同义表达）。 */
const NOT_DELETED: FieldFilter = { kind: 'notEquals', property: 'deleted', value: 1 }

/**
 * 一个模型的元数据。
 *
 * `properties` 是**全量投影**（契约 `properties` 去掉两个关联）：读侧一律显式列
 * 清单 + 描述符 CAST，从不依赖默认投影（`entity-model` 文件头第二条纪律）。
 */
interface LoggerSpec {
  readonly modelName: string
  /** 契约键：`lowcode_runtime_contract.contract_key` = `MODEL:<contract>`。 */
  readonly contract: string
  readonly label: string
  readonly properties: readonly string[]
  readonly queryFields: readonly QueryFilterSpec[]
  readonly entitySpec: EntityFilterSpec
  /**
   * `fetchPaths` 里点名的属性：值为空时**写 `null`** 而不是整键省略。
   *
   * 这四个模型的差别只有这一处（operate-log 一个都没有、login-log 一个、
   * api-*-log 两个）。
   */
  readonly requiredIds: readonly (readonly [string, string])[]
  /** 需要内联用户行的外键属性名（`user` / `processUser`）。 */
  readonly inlineUsers: readonly (readonly [string, string])[]
}

/**
 * 契约 `queryFields` 的逐字翻译（`R__lowcode_runtime_contract_lib_biz_system_logger.sql`）。
 *
 * `operator` 的映射规则：`EQ` → `kind`（text/int/long）、`LIKE` → `like`、
 * `BETWEEN` → 由 {@link betweenFilters} 单独处理（`QueryFilterSpec` 表达不了
 * 两个参数）、`GE` → `gte`、`STATE_SWITCH` → 由 {@link stateSwitchFilters} 处理。
 */
const OPERATE_LOG_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'action', property: 'action', kind: 'like', errorName: 'action' },
  { parameter: 'bizId', property: 'bizId', kind: 'long', errorName: 'bizId' },
  { parameter: 'extra', property: 'extra', kind: 'text', errorName: 'extra' },
  { parameter: 'requestMethod', property: 'requestMethod', kind: 'text', errorName: 'requestMethod' },
  { parameter: 'requestUrl', property: 'requestUrl', kind: 'like', errorName: 'requestUrl' },
  { parameter: 'subType', property: 'subType', kind: 'like', errorName: 'subType' },
  { parameter: 'traceId', property: 'traceId', kind: 'text', errorName: 'traceId' },
  { parameter: 'type', property: 'type', kind: 'like', errorName: 'type' },
  { parameter: 'userAgent', property: 'userAgent', kind: 'text', errorName: 'userAgent' },
  { parameter: 'userId', property: 'userId', kind: 'long', errorName: 'userId' },
  { parameter: 'userIp', property: 'userIp', kind: 'like', errorName: 'userIp' },
]

const LOGIN_LOG_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'logType', property: 'logType', kind: 'int', errorName: 'logType' },
  { parameter: 'requestMethod', property: 'requestMethod', kind: 'text', errorName: 'requestMethod' },
  { parameter: 'requestUrl', property: 'requestUrl', kind: 'like', errorName: 'requestUrl' },
  { parameter: 'traceId', property: 'traceId', kind: 'text', errorName: 'traceId' },
  { parameter: 'userAgent', property: 'userAgent', kind: 'text', errorName: 'userAgent' },
  { parameter: 'userId', property: 'userId', kind: 'long', errorName: 'userId' },
  { parameter: 'userIp', property: 'userIp', kind: 'like', errorName: 'userIp' },
  { parameter: 'username', property: 'username', kind: 'like', errorName: 'username' },
]

const API_ACCESS_LOG_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'applicationName', property: 'applicationName', kind: 'text', errorName: 'applicationName' },
  { parameter: 'endTime', property: 'endTime', kind: 'datetime', errorName: 'endTime' },
  { parameter: 'operateModule', property: 'operateModule', kind: 'text', errorName: 'operateModule' },
  { parameter: 'operateName', property: 'operateName', kind: 'text', errorName: 'operateName' },
  { parameter: 'operateType', property: 'operateType', kind: 'int', errorName: 'operateType' },
  { parameter: 'requestMethod', property: 'requestMethod', kind: 'text', errorName: 'requestMethod' },
  { parameter: 'requestParams', property: 'requestParams', kind: 'text', errorName: 'requestParams' },
  { parameter: 'requestUrl', property: 'requestUrl', kind: 'like', errorName: 'requestUrl' },
  { parameter: 'responseBody', property: 'responseBody', kind: 'text', errorName: 'responseBody' },
  { parameter: 'resultCode', property: 'resultCode', kind: 'int', errorName: 'resultCode' },
  { parameter: 'resultMsg', property: 'resultMsg', kind: 'text', errorName: 'resultMsg' },
  { parameter: 'traceId', property: 'traceId', kind: 'text', errorName: 'traceId' },
  { parameter: 'userAgent', property: 'userAgent', kind: 'text', errorName: 'userAgent' },
  { parameter: 'userId', property: 'userId', kind: 'long', errorName: 'userId' },
  { parameter: 'userIp', property: 'userIp', kind: 'like', errorName: 'userIp' },
]

const API_ERROR_LOG_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'applicationName', property: 'applicationName', kind: 'text', errorName: 'applicationName' },
  { parameter: 'exceptionClassName', property: 'exceptionClassName', kind: 'text', errorName: 'exceptionClassName' },
  { parameter: 'exceptionFileName', property: 'exceptionFileName', kind: 'text', errorName: 'exceptionFileName' },
  { parameter: 'exceptionLineNumber', property: 'exceptionLineNumber', kind: 'int', errorName: 'exceptionLineNumber' },
  { parameter: 'exceptionMessage', property: 'exceptionMessage', kind: 'text', errorName: 'exceptionMessage' },
  { parameter: 'exceptionMethodName', property: 'exceptionMethodName', kind: 'text', errorName: 'exceptionMethodName' },
  { parameter: 'exceptionName', property: 'exceptionName', kind: 'text', errorName: 'exceptionName' },
  {
    parameter: 'exceptionRootCauseMessage',
    property: 'exceptionRootCauseMessage',
    kind: 'text',
    errorName: 'exceptionRootCauseMessage',
  },
  { parameter: 'exceptionStackTrace', property: 'exceptionStackTrace', kind: 'text', errorName: 'exceptionStackTrace' },
  { parameter: 'processStatus', property: 'processStatus', kind: 'int', errorName: 'processStatus' },
  { parameter: 'processTime', property: 'processTime', kind: 'datetime', errorName: 'processTime' },
  { parameter: 'processUserId', property: 'processUserId', kind: 'long', errorName: 'processUserId' },
  { parameter: 'requestMethod', property: 'requestMethod', kind: 'text', errorName: 'requestMethod' },
  { parameter: 'requestParams', property: 'requestParams', kind: 'text', errorName: 'requestParams' },
  { parameter: 'requestUrl', property: 'requestUrl', kind: 'like', errorName: 'requestUrl' },
  { parameter: 'traceId', property: 'traceId', kind: 'text', errorName: 'traceId' },
  { parameter: 'userAgent', property: 'userAgent', kind: 'text', errorName: 'userAgent' },
  { parameter: 'userId', property: 'userId', kind: 'long', errorName: 'userId' },
  { parameter: 'userIp', property: 'userIp', kind: 'like', errorName: 'userIp' },
]

/**
 * `POST list-by-condition` 的判据表（Jimmer `buildCondition` 那一路）。
 *
 * 与 `queryFields` 不是同一条路径：这里字符串一律「包含、不 trim」、非字符串精确，
 * 而且 `id` / `createTime` / `updateTime` / `deleted` **参与过滤**（不看 `queryFields`）。
 */
const OPERATE_LOG_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    deleted: { property: 'deleted', kind: 'int' },
    action: { property: 'action', kind: 'text' },
    bizId: { property: 'bizId', kind: 'long' },
    extra: { property: 'extra', kind: 'text' },
    requestMethod: { property: 'requestMethod', kind: 'text' },
    requestUrl: { property: 'requestUrl', kind: 'text' },
    subType: { property: 'subType', kind: 'text' },
    tenantId: { property: 'tenantId', kind: 'long' },
    traceId: { property: 'traceId', kind: 'text' },
    type: { property: 'type', kind: 'text' },
    userAgent: { property: 'userAgent', kind: 'text' },
    userId: { property: 'userId', kind: 'long' },
    userIp: { property: 'userIp', kind: 'text' },
  },
  ignored: {
    // `updater` / `creator` 是关联：合法形状是对象或 `null`，但 `supportsEntityCondition()`
    // 跳过它们。形状错了仍然是 400，所以必须登记成 ignored —— 不登记就是
    // 「不认识的键，静默忽略」。
    updater: 'association',
    creator: 'association',
  },
}

const LOGIN_LOG_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    deleted: { property: 'deleted', kind: 'int' },
    logType: { property: 'logType', kind: 'int' },
    requestMethod: { property: 'requestMethod', kind: 'text' },
    requestUrl: { property: 'requestUrl', kind: 'text' },
    result: { property: 'result', kind: 'int' },
    tenantId: { property: 'tenantId', kind: 'long' },
    traceId: { property: 'traceId', kind: 'text' },
    userAgent: { property: 'userAgent', kind: 'text' },
    userIp: { property: 'userIp', kind: 'text' },
    username: { property: 'username', kind: 'text' },
    userId: { property: 'userId', kind: 'long' },
  },
  ignored: {
    updater: 'association',
    creator: 'association',
    user: 'association',
  },
}

const API_ACCESS_LOG_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    deleted: { property: 'deleted', kind: 'int' },
    applicationName: { property: 'applicationName', kind: 'text' },
    beginTime: { property: 'beginTime', kind: 'datetime' },
    duration: { property: 'duration', kind: 'int' },
    endTime: { property: 'endTime', kind: 'datetime' },
    operateModule: { property: 'operateModule', kind: 'text' },
    operateName: { property: 'operateName', kind: 'text' },
    operateType: { property: 'operateType', kind: 'int' },
    requestMethod: { property: 'requestMethod', kind: 'text' },
    requestParams: { property: 'requestParams', kind: 'text' },
    requestUrl: { property: 'requestUrl', kind: 'text' },
    responseBody: { property: 'responseBody', kind: 'text' },
    resultCode: { property: 'resultCode', kind: 'int' },
    resultMsg: { property: 'resultMsg', kind: 'text' },
    tenantId: { property: 'tenantId', kind: 'long' },
    traceId: { property: 'traceId', kind: 'text' },
    userAgent: { property: 'userAgent', kind: 'text' },
    userIp: { property: 'userIp', kind: 'text' },
    userId: { property: 'userId', kind: 'long' },
  },
  ignored: {
    updater: 'association',
    creator: 'association',
    user: 'association',
  },
}

const API_ERROR_LOG_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    deleted: { property: 'deleted', kind: 'int' },
    applicationName: { property: 'applicationName', kind: 'text' },
    exceptionClassName: { property: 'exceptionClassName', kind: 'text' },
    exceptionFileName: { property: 'exceptionFileName', kind: 'text' },
    exceptionLineNumber: { property: 'exceptionLineNumber', kind: 'int' },
    exceptionMessage: { property: 'exceptionMessage', kind: 'text' },
    exceptionMethodName: { property: 'exceptionMethodName', kind: 'text' },
    exceptionName: { property: 'exceptionName', kind: 'text' },
    exceptionRootCauseMessage: { property: 'exceptionRootCauseMessage', kind: 'text' },
    exceptionStackTrace: { property: 'exceptionStackTrace', kind: 'text' },
    exceptionTime: { property: 'exceptionTime', kind: 'datetime' },
    processStatus: { property: 'processStatus', kind: 'int' },
    processTime: { property: 'processTime', kind: 'datetime' },
    requestMethod: { property: 'requestMethod', kind: 'text' },
    requestParams: { property: 'requestParams', kind: 'text' },
    requestUrl: { property: 'requestUrl', kind: 'text' },
    tenantId: { property: 'tenantId', kind: 'long' },
    traceId: { property: 'traceId', kind: 'text' },
    userAgent: { property: 'userAgent', kind: 'text' },
    userIp: { property: 'userIp', kind: 'text' },
    userId: { property: 'userId', kind: 'long' },
    processUserId: { property: 'processUserId', kind: 'long' },
  },
  ignored: {
    updater: 'association',
    creator: 'association',
    user: 'association',
    processUser: 'association',
  },
}

/** 一个模型的全量投影：契约 `properties` 去掉两个关联。 */
const OPERATE_LOG_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'updater', 'creator', 'deleted', 'action', 'bizId',
  'extra', 'requestMethod', 'requestUrl', 'subType', 'tenantId', 'traceId', 'type',
  'userAgent', 'userId', 'userIp',
]

const LOGIN_LOG_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'updater', 'creator', 'deleted', 'logType',
  'requestMethod', 'requestUrl', 'result', 'tenantId', 'traceId', 'userAgent', 'userIp',
  'username', 'userId',
]

const API_ACCESS_LOG_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'updater', 'creator', 'deleted', 'applicationName',
  'beginTime', 'duration', 'endTime', 'operateModule', 'operateName', 'operateType',
  'requestMethod', 'requestParams', 'requestUrl', 'responseBody', 'resultCode',
  'resultMsg', 'tenantId', 'traceId', 'userAgent', 'userIp', 'userId',
]

const API_ERROR_LOG_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'updater', 'creator', 'deleted', 'applicationName',
  'exceptionClassName', 'exceptionFileName', 'exceptionLineNumber', 'exceptionMessage',
  'exceptionMethodName', 'exceptionName', 'exceptionRootCauseMessage',
  'exceptionStackTrace', 'exceptionTime', 'processStatus', 'processTime', 'requestMethod',
  'requestParams', 'requestUrl', 'tenantId', 'traceId', 'userAgent', 'userIp', 'userId',
  'processUserId',
]

/**
 * 四份元数据。
 *
 * **`export` 只为了用例能验证「声明被运行时消费了」**（`tests/logger-read.test.ts`
 * 的「两份声明各管一半」一组）：那一组在同一个对象上临时改一条声明、断言行为随之
 * 改变，然后在 `finally` 里改回去。用法例去改声明，是因为「改源码再跑」这种
 * 反向验证**不能在 CI 里重跑**；而这条纪律（声明必须被消费）本身值得常驻看守。
 *
 * 业务代码仍只经由 {@link LoggerReadService} 使用它 —— 别处不要 import。
 */
export const SPECS: Readonly<Record<LoggerModelCode, LoggerSpec>> = {
  operateLog: {
    modelName: OPERATE_LOG_MODEL,
    contract: 'operateLog',
    label: '操作日志',
    properties: OPERATE_LOG_PROPERTIES,
    queryFields: OPERATE_LOG_QUERY_FIELDS,
    entitySpec: OPERATE_LOG_ENTITY_SPEC,
    // `fetchPaths: []` —— 操作日志一个恒在的空键都没有（实测见模型文件头）。
    requiredIds: [],
    inlineUsers: [],
  },
  loginLog: {
    modelName: LOGIN_LOG_MODEL,
    contract: 'loginLog',
    label: '登录日志',
    properties: LOGIN_LOG_PROPERTIES,
    queryFields: LOGIN_LOG_QUERY_FIELDS,
    entitySpec: LOGIN_LOG_ENTITY_SPEC,
    requiredIds: [['userId', 'userId']],
    // 契约 `fetchPaths` 里有 `user.nickname` / `user.realname` / `user.userType` /
    // `user.username` / `userId` —— 和 api-access-log **同一份**。这里早先是空数组，
    // 于是 `/system/login-log/{get,page,list-by-condition}` 的每一行都缺 `user`
    // 整个对象（键都不出现），而 JVM 回 9 键的整行用户（含 `password`）。
    inlineUsers: [['user', 'userId']],
  },
  apiAccessLog: {
    modelName: API_ACCESS_LOG_MODEL,
    contract: 'apiAccessLog',
    label: 'API 访问日志',
    properties: API_ACCESS_LOG_PROPERTIES,
    queryFields: API_ACCESS_LOG_QUERY_FIELDS,
    entitySpec: API_ACCESS_LOG_ENTITY_SPEC,
    requiredIds: [['userId', 'userId']],
    inlineUsers: [['user', 'userId']],
  },
  apiErrorLog: {
    modelName: API_ERROR_LOG_MODEL,
    contract: 'apiErrorLog',
    label: 'API 错误日志',
    properties: API_ERROR_LOG_PROPERTIES,
    queryFields: API_ERROR_LOG_QUERY_FIELDS,
    entitySpec: API_ERROR_LOG_ENTITY_SPEC,
    requiredIds: [
      ['userId', 'userId'],
      ['processUserId', 'processUserId'],
    ],
    inlineUsers: [
      ['user', 'userId'],
      ['processUser', 'processUserId'],
    ],
  },
}

/**
 * `requiredIds` 的 id 列名集合 —— 读侧每行都要问「这个 id 视图该不该归零」。
 *
 * **不另写一份清单**：每次**现算**，唯一真源是 {@link SPECS}。
 * 不能写成模块级常量：那是一次快照，把声明与行为之间隔了一层（改了 `SPECS`
 * 行为不变，症状与「声明根本没被读」一模一样 —— 两种失败不该长得一样）。
 */
function requiredIdsOf(model: LoggerModelCode): ReadonlySet<string> {
  return new Set(SPECS[model].requiredIds.map(([, idProperty]) => idProperty))
}

/**
 * `inlineUsers` 的外键列名集合（同样**现算**，理由见 {@link requiredIdsOf}）。
 *
 * 与 {@link REQUIRED_IDS} 是**两份独立的声明**，各自管一件事：
 *
 * | 声明 | 管什么 |
 * | --- | --- |
 * | `inlineUsers` | 这个关联要不要取行、要不要内联成对象 |
 * | `requiredIds` | 取不到时 id 视图写 `null`（而不是整键消失 / 保留原值） |
 *
 * 早先 `viewsOf()` 把它们一起写死成 `row.userId`，于是两份声明谁改了都不生效。
 */
function inlineKeysOf(model: LoggerModelCode): ReadonlySet<string> {
  return new Set(SPECS[model].inlineUsers.map(([, idProperty]) => idProperty))
}

/**
 * 这一批行要取回哪些用户外键 —— 由 `inlineUsers` 决定，**不是**硬编码 `row.userId`。
 *
 * 返回值是去重后的外键值，交给 {@link LoggerReadService.userRowsOf} 一条 `oneOf` 取回。
 * `inlineUsers: []` 时回空数组 ⇒ 不查用户表 ⇒ 视图里整键缺席。
 */
function inlineSourceIds(
  model: LoggerModelCode,
  rows: readonly Record<string, unknown>[],
): readonly unknown[] {
  const foreignKeys = SPECS[model].inlineUsers.map(([, idProperty]) => idProperty)
  if (foreignKeys.length === 0) {
    return []
  }
  return rows.flatMap((row) => foreignKeys.map((key) => row[key]))
}

/**
 * 日志读侧（四个模型的四个读端点）。
 *
 * `@Single` 以**类自身**为 token（与 Koin `@Single` 的默认行为一致）。这一点必须
 * 守住：绑定到抽象接口会让 `get()` 报 `Ambiguous bindings`，而 `getAll()` 只是
 * 静默返回两个 —— 失败点离得很远。
 */
@Single()
export class LoggerReadService {
  constructor(@inject(GRM_DB) private readonly db: LoggerDbConnection) {}

  /**
   * `GET /{module}/page?pageNo=&pageSize=`（矩阵见文件头）。
   *
   * `tenantId` 是**访问租户**（`visitTenantIdOf(context)`），`null` 表示
   * 「没有租户上下文」（超管带 `visit-tenant-id` 之外的情形）—— 那时**不加**
   * 租户条件，与 Jimmer 侧 `context.visitTenantId?.let { … }` 一致。
   */
  async findPage<M extends LoggerModelCode>(
    model: M,
    pageNo: number,
    pageSize: number,
    conditions: LoggerConditions = {},
    tenantId: string | null = null,
  ): Promise<LoggerPage<LoggerViewOf<M>>> {
    const page = await this.pageRows(model, pageNo, pageSize, conditions, tenantId)
    return {
      // `page.rows` 的静态类型是「四个 Row 的联合」，而 `viewsOf()` 收窄成
      // `Record<string, unknown>[]`：联合类型没有索引签名，直接传会报 TS2345。
      // 运行时形状一致（两边都是同一批行对象），所以这里是一次安全的宽化。
      list: (await this.viewsOf(
        model,
        page.rows as unknown as readonly Record<string, unknown>[],
      )) as readonly LoggerViewOf<M>[],
      total: page.total,
    }
  }

  /** `page` 的**裸行**版本：`page-list` 要自己再加工，不能先转成视图。 */
  async pageRows<M extends LoggerModelCode>(
    model: M,
    pageNo: number,
    pageSize: number,
    conditions: LoggerConditions = {},
    tenantId: string | null = null,
  ): Promise<LoggerRowPage<LoggerRowOf<M>>> {
    const filters = this.filtersOf(model, conditions, tenantId)
    const port = this.port(model)
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await port.list({ filters, orders: ID_DESC })
      return { rows: rows as unknown as readonly LoggerRowOf<M>[], total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { rows: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    const total = await port.count({ filters })
    if (!Number.isSafeInteger(offset) || offset >= total) {
      return { rows: [], total: String(total) }
    }
    const rows = await port.range({ filters, orders: ID_DESC, limit: pageSize, offset })
    return { rows: rows as unknown as readonly LoggerRowOf<M>[], total: String(total) }
  }

  /**
   * 六个 `SIMPLE_LIST` 别名（**没有** ORDER BY）。
   *
   * 六条都认条件（`?action=delete` 与 `page?action=delete` 是同一集合、不同序）。
   */
  async findSimpleList<M extends LoggerModelCode>(
    model: M,
    conditions: LoggerConditions = {},
    tenantId: string | null = null,
  ): Promise<readonly LoggerViewOf<M>[]> {
    const rows = await this.port(model).list({ filters: this.filtersOf(model, conditions, tenantId) })
    return await this.viewsOf(model, rows) as readonly LoggerViewOf<M>[]
  }

  /**
   * `POST /{module}/list-by-condition`。
   *
   * 空体 / 空白体 / `null` / `{}` 都是「无条件」→ 全量、`id DESC`（较宽容的
   * 请求体判据在路由层的 `receiveTextBody`，这里只收已解析的对象）。
   */
  async findListByCondition<M extends LoggerModelCode>(
    model: M,
    condition: Readonly<Record<string, unknown>>,
    tenantId: string | null = null,
  ): Promise<readonly LoggerViewOf<M>[]> {
    const spec = SPECS[model]
    const filters = [...entityFilters(condition, spec.entitySpec), ...this.scopeFilters(model, tenantId)]
    const rows = await this.port(model).list({ filters, orders: ID_DESC })
    return await this.viewsOf(model, rows) as readonly LoggerViewOf<M>[]
  }

  /** `GET /{module}/get?id=`：不存在时回 `null`（不是 404）。 */
  async findOne<M extends LoggerModelCode>(
    model: M,
    id: string,
    tenantId: string | null = null,
  ): Promise<LoggerViewOf<M> | null> {
    // `id` 是 `long`：判据用 `equals` + **字符串**值（19 位编号过 `Number` 会丢精度）。
    const filters: FieldFilter[] = [
      { kind: 'equals', property: 'id', value: id },
      NOT_DELETED,
      ...(tenantId === null ? [] : [tenantFilter(tenantId)]),
    ]
    const rows = await this.port(model).list({ filters })
    const [view] = await this.viewsOf(model, rows) as readonly LoggerViewOf<M>[]
    return view ?? null
  }

  /** `page` / 六别名共用的条件：`queryFields` 那一路 + 三条特殊判据 + 作用域。 */
  private filtersOf(
    model: LoggerModelCode,
    conditions: LoggerConditions,
    tenantId: string | null,
  ): readonly FieldFilter[] {
    const spec = SPECS[model]
    return [
      ...parameterFilters(conditions, spec.queryFields),
      ...betweenFilters(model, conditions),
      ...stateSwitchFilters(model, conditions),
      ...geFilters(model, conditions),
      ...this.scopeFilters(model, tenantId),
    ]
  }

  /** 每条读都带的两个条件：逻辑删除 + 租户。 */
  private scopeFilters(model: LoggerModelCode, tenantId: string | null): readonly FieldFilter[] {
    // `model` 目前不参与：四张表**都**有 `deleted` 与 `tenant_id`（见 `contract.ts`）。
    // 参数留着是为了「将来某张表少一列」时改一处就够 —— 而
    // `tests/` 有一条用例断言四个模型的读都带这两条。
    void model
    return tenantId === null ? [NOT_DELETED] : [NOT_DELETED, tenantFilter(tenantId)]
  }

  /** 四个模型共用的行端口：投影与模型名只有这一份。 */
  private port(model: LoggerModelCode): QueryPort<Record<string, unknown>> {
    const spec = SPECS[model]
    return this.db.queries<Record<string, unknown>>(spec.modelName, spec.properties)
  }

  /**
   * 行 → 协议形状。
   *
   * 三件事全部**从 `SPECS` 推导**，不再按模型硬编码：
   *
   * 1. 要取哪些用户行 —— {@link inlineSourceIds}（`inlineUsers` 的外键列名）；
   * 2. id 视图取不到时是 `null` 还是原值 —— {@link REQUIRED_IDS}（`requiredIds`）；
   * 3. 视图函数本身只按各模型的**键序**手写（键序是协议的一部分，不适合表驱动）。
   *
   * 这条「声明必须被消费」是 2026-12-03 一个真缺陷的产物：那两个字段早先只是
   * 注释的载体，`viewsOf()` 里按模型写死了 `row.userId` / `row.processUserId`。
   * 于是把 `loginLog.inlineUsers` 改成 `[]` 时行为**一点没变** —— 一份看着像
   * 判据、实际没被任何代码读的声明，比没有声明更危险：它让人以为反向验证过了。
   */
  private async viewsOf<M extends LoggerModelCode>(
    model: M,
    rows: readonly Record<string, unknown>[],
  ): Promise<readonly (OperateLogView | LoginLogView | ApiAccessLogView | ApiErrorLogView)[]> {
    if (rows.length === 0) {
      return []
    }
    const required = requiredIdsOf(model)
    const inlined = inlineKeysOf(model)
    switch (model) {
      case 'operateLog':
        return (rows as unknown as readonly OperateLogRow[]).map(operateLogViewOf)
      case 'loginLog': {
        const users = await this.userRowsOf(inlineSourceIds(model, rows))
        return (rows as unknown as readonly LoginLogRow[]).map(
          (row) => loginLogViewOf(row, users, required, inlined),
        )
      }
      case 'apiAccessLog': {
        const users = await this.userRowsOf(inlineSourceIds(model, rows))
        return (rows as unknown as readonly ApiAccessLogRow[]).map(
          (row) => apiAccessLogViewOf(row, users, required, inlined),
        )
      }
      case 'apiErrorLog': {
        const users = await this.userRowsOf(inlineSourceIds(model, rows))
        return (rows as unknown as readonly ApiErrorLogRow[]).map(
          (row) => apiErrorLogViewOf(row, users, required, inlined),
        )
      }
    }
  }

  /**
   * 内联用的用户行：按去重后的外键一条 `oneOf` 取回。
   *
   * 投影是 `system_users` 的**全部列**（`SYSTEM_USER_ROW_PROPERTIES`），因为 JVM
   * 内联的是 Jimmer 实体而不是 `/system/user/get` 的 32 键投影 —— 差分见
   * `contract.ts` 那段注释。
   */
  private async userRowsOf(
    ids: readonly unknown[],
  ): Promise<ReadonlyMap<string, Readonly<Record<string, unknown>>>> {
    const keys = [...new Set(ids.filter((id) => id !== null && id !== undefined).map(String))]
    if (keys.length === 0) {
      return new Map()
    }
    const rows = await this.db
      .queries<Record<string, unknown>>(SYSTEM_USER_MODEL, SYSTEM_USER_ROW_PROPERTIES)
      .list({ filters: [{ kind: 'oneOf', property: 'id', value: keys }] })
    const byId = new Map<string, Readonly<Record<string, unknown>>>()
    for (const row of rows) {
      byId.set(String(row.id), userRowOf(row))
    }
    return byId
  }
}

/**
 * 一行 `system_users` → 内联对象：**非空**列，按 `SYSTEM_USER_ROW_PROPERTIES` 的顺序。
 *
 * 空值整键省略是实测结果：`admin` 这一行的 `avatar` / `email` / `mobile` / … 全是
 * `NULL`，于是响应里的 `user` 只有 10 个键（`/root/wt-probe/logger/p4.py`）。
 */
function userRowOf(row: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const projected: Record<string, unknown> = {}
  for (const property of SYSTEM_USER_ROW_PROPERTIES) {
    const value = row[property]
    if (value === null || value === undefined) {
      continue
    }
    if (SYSTEM_USER_LONG_PROPERTIES.includes(property)) {
      projected[property] = String(value)
      continue
    }
    if (SYSTEM_USER_TIME_PROPERTIES.includes(property)) {
      projected[property] = dateTimeText(value) ?? ''
      continue
    }
    // `integer` 原样（`status` / `userType`），文本列原样（含 `password` 哈希 ——
    // JVM 就是这么回给前端的，脱敏要两端一起改，见 `contract.ts`）。
    projected[property] = value
  }
  return projected
}

/** 租户条件（`bigint` 列，值是十进制文本：19 位编号不经过 JavaScript number）。 */
function tenantFilter(tenantId: string): FieldFilter {
  return { kind: 'equals', property: 'tenantId', value: tenantId }
}

/**
 * `BETWEEN` 参数（`beginTime` / `exceptionTime`）。
 *
 * 契约里 `BETWEEN` 是**两个参数**（`parameterName` + `endParameterName`），
 * `QueryFilterSpec` 表达不了，所以单独一条通道。实测（`/root/wt-probe/logger/p4.py`）：
 *
 * | 输入 | total |
 * | --- | --- |
 * | `beginTime` + `beginTimeEnd` | **4353**（真的过滤了） |
 * | `beginTime` 给两次（没有 `beginTimeEnd`） | 103230 = 不过滤 |
 * | 什么都不给 | 103230 |
 *
 * 所以判据是「**两个都给了才过滤**」，只给一个等于没给 —— 这与「缺一端就退化成
 * 开区间」的直觉相反，照抄 JVM。
 */
function betweenFilters(
  model: LoggerModelCode,
  conditions: LoggerConditions,
): readonly FieldFilter[] {
  const spec = BETWEEN_PARAMETERS[model]
  if (spec === undefined) {
    return []
  }
  const [fromParameter, toParameter, property] = spec
  const from = parameterValues(conditions, fromParameter)[0]
  const to = parameterValues(conditions, toParameter)[0]
  if (from === undefined || to === undefined) {
    return []
  }
  return [
    { kind: 'gte', property, value: coerceDateTime(from) ?? invalidParameter(fromParameter) },
    { kind: 'lte', property, value: coerceDateTime(to) ?? invalidParameter(toParameter) },
  ]
}

/** 哪个模型有 `BETWEEN` 参数：`[起点参数, 终点参数, 属性]`。 */
const BETWEEN_PARAMETERS: Partial<Record<LoggerModelCode, readonly [string, string, string]>> = {
  apiAccessLog: ['beginTime', 'beginTimeEnd', 'beginTime'],
  apiErrorLog: ['exceptionTime', 'exceptionTimeEnd', 'exceptionTime'],
}

/**
 * 登录日志的 `status`（`STATE_SWITCH`）。
 *
 * 契约的 `stateCases` 是逐字的：`true → EQ "0"`、`false → GT "0"`。`GT` 在
 * `tgm-ext` 的 `FieldFilter` 里没有对应 kind，而 `result` 是 `integer` 且**不可能为负**
 * （登录结果码 0/非 0），所以 `result > 0` ≡ `result >= 1` —— 用 `gte` 表达并在
 * 这里写明等价条件，而不是为一个参数给平台加一种判据。
 *
 * 只认 `true` / `false`（大小写不敏感、要 trim）：实测 `?status=0`、`?status=1`、
 * `?status=2`、`?status=成功` 全部 400 `请求参数 status 取值无效`（`p3.py`）。
 */
function stateSwitchFilters(
  model: LoggerModelCode,
  conditions: LoggerConditions,
): readonly FieldFilter[] {
  if (model !== 'loginLog') {
    return []
  }
  const raw = parameterValues(conditions, 'status')[0]
  if (raw === undefined) {
    return []
  }
  const text = raw.trim().toLowerCase()
  if (text === 'true') {
    return [{ kind: 'equals', property: 'result', value: 0 }]
  }
  if (text === 'false') {
    return [{ kind: 'gte', property: 'result', value: 1 }]
  }
  throw platformError('validation', '请求参数 status 取值无效')
}

/** `GE` 参数：目前只有 api-access-log 的 `duration`（`>= 值`）。 */
function geFilters(model: LoggerModelCode, conditions: LoggerConditions): readonly FieldFilter[] {
  if (model !== 'apiAccessLog') {
    return []
  }
  const raw = parameterValues(conditions, 'duration')[0]
  if (raw === undefined) {
    return []
  }
  return [{ kind: 'gte', property: 'duration', value: convertToInt32(raw, 'duration') }]
}

/** `LoggerModelCode` → 读视图 / 库行的类型映射。 */
export type LoggerViewOf<M extends LoggerModelCode> = {
  operateLog: OperateLogView
  loginLog: LoginLogView
  apiAccessLog: ApiAccessLogView
  apiErrorLog: ApiErrorLogView
}[M]

export type LoggerRowOf<M extends LoggerModelCode> = {
  operateLog: OperateLogRow
  loginLog: LoginLogRow
  apiAccessLog: ApiAccessLogRow
  apiErrorLog: ApiErrorLogRow
}[M]

/**
 * 一行 `system_operate_log` → 读视图。
 *
 * 键序就是返回值里的书写顺序（`JSON.stringify` 保序）。空值整键省略 ——
 * 除了 `operateLog` 一个例外都没有（`requiredIds` 为空）。
 */
export function operateLogViewOf(row: OperateLogRow): OperateLogView {
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    action: String(row.action),
    bizId: String(row.bizId),
    ...optional('extra', optionalText(row.extra)),
    ...optional('requestMethod', optionalText(row.requestMethod)),
    ...optional('requestUrl', optionalText(row.requestUrl)),
    subType: String(row.subType),
    ...optional('tenantId', optionalText(row.tenantId)),
    ...optional('traceId', optionalText(row.traceId)),
    type: String(row.type),
    ...optional('userAgent', optionalText(row.userAgent)),
    ...optional('userId', optionalText(row.userId)),
    ...optional('userIp', optionalText(row.userIp)),
  }
}

/**
 * 一行 `system_login_log` → 读视图。
 *
 * 两个与 `user` 相关的键**恒在**（`fetchPaths` 点了 `user.*` 与 `userId`）：
 * `user` 取不到时**键缺席**，而 `userId` 取不到时**写 `null`**。
 * 见 {@link associationIdViewOf} 为什么这两条是同一个判据。
 */
export function loginLogViewOf(
  row: LoginLogRow,
  users: ReadonlyMap<string, Readonly<Record<string, unknown>>>,
  required: ReadonlySet<string> = requiredIdsOf('loginLog'),
  inlined: ReadonlySet<string> = inlineKeysOf('loginLog'),
): LoginLogView {
  const user = associationIdViewOf(row.userId, users, required, inlined, 'userId')
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    logType: intOf(row.logType),
    ...optional('requestMethod', optionalText(row.requestMethod)),
    ...optional('requestUrl', optionalText(row.requestUrl)),
    result: intOf(row.result),
    ...optional('tenantId', optionalText(row.tenantId)),
    ...optional('traceId', optionalText(row.traceId)),
    ...optional('userAgent', optionalText(row.userAgent)),
    ...optional('userIp', optionalText(row.userIp)),
    ...optional('username', optionalText(row.username)),
    ...optional('user', user.view),
    // 类型上 `userId` 是 `fetchPaths` 点名的恒在键，运行时由 `requiredIds` 决定 ——
    // 两者只会在「契约改了、SPECS 没跟」时分叉，而那种状态**必须**能被探针看见。
    ...associationIdFields('userId', user.id) as { userId: string | null },
  }
}

/** 一行 `infra_api_access_log` → 读视图。`user` 取不到时整键不出现。 */
export function apiAccessLogViewOf(
  row: ApiAccessLogRow,
  users: ReadonlyMap<string, Readonly<Record<string, unknown>>>,
  required: ReadonlySet<string> = requiredIdsOf('apiAccessLog'),
  inlined: ReadonlySet<string> = inlineKeysOf('apiAccessLog'),
): ApiAccessLogView {
  const user = associationIdViewOf(row.userId, users, required, inlined, 'userId')
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    applicationName: String(row.applicationName),
    beginTime: dateTimeText(row.beginTime) ?? '',
    duration: intOf(row.duration),
    endTime: dateTimeText(row.endTime) ?? '',
    ...optional('operateModule', optionalText(row.operateModule)),
    ...optional('operateName', optionalText(row.operateName)),
    ...optional('operateType', optionalInt(row.operateType)),
    ...optional('requestMethod', optionalText(row.requestMethod)),
    ...optional('requestParams', optionalText(row.requestParams)),
    ...optional('requestUrl', optionalText(row.requestUrl)),
    ...optional('responseBody', optionalText(row.responseBody)),
    resultCode: intOf(row.resultCode),
    ...optional('resultMsg', optionalText(row.resultMsg)),
    ...optional('tenantId', optionalText(row.tenantId)),
    ...optional('traceId', optionalText(row.traceId)),
    ...optional('userAgent', optionalText(row.userAgent)),
    ...optional('userIp', optionalText(row.userIp)),
    ...optional('user', user.view),
    ...associationIdFields('userId', user.id) as { userId: string | null },
  }
}

/** 一行 `infra_api_error_log` → 读视图。`userId` / `processUserId` 恒在。 */
export function apiErrorLogViewOf(
  row: ApiErrorLogRow,
  users: ReadonlyMap<string, Readonly<Record<string, unknown>>>,
  required: ReadonlySet<string> = requiredIdsOf('apiErrorLog'),
  inlined: ReadonlySet<string> = inlineKeysOf('apiErrorLog'),
): ApiErrorLogView {
  const user = associationIdViewOf(row.userId, users, required, inlined, 'userId')
  const processUser = associationIdViewOf(row.processUserId, users, required, inlined, 'processUserId')
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    applicationName: String(row.applicationName),
    exceptionClassName: String(row.exceptionClassName),
    exceptionFileName: String(row.exceptionFileName),
    exceptionLineNumber: intOf(row.exceptionLineNumber),
    exceptionMessage: String(row.exceptionMessage),
    exceptionMethodName: String(row.exceptionMethodName),
    exceptionName: String(row.exceptionName),
    exceptionRootCauseMessage: String(row.exceptionRootCauseMessage),
    exceptionStackTrace: String(row.exceptionStackTrace),
    exceptionTime: dateTimeText(row.exceptionTime) ?? '',
    processStatus: intOf(row.processStatus),
    ...optional('processTime', dateTimeText(row.processTime)),
    ...optional('requestMethod', optionalText(row.requestMethod)),
    requestParams: String(row.requestParams),
    ...optional('requestUrl', optionalText(row.requestUrl)),
    ...optional('tenantId', optionalText(row.tenantId)),
    ...optional('traceId', optionalText(row.traceId)),
    ...optional('userAgent', optionalText(row.userAgent)),
    ...optional('userIp', optionalText(row.userIp)),
    ...optional('user', user.view),
    ...optional('processUser', processUser.view),
    ...associationIdFields('userId', user.id) as { userId: string | null },
    ...associationIdFields('processUserId', processUser.id) as { processUserId: string | null },
  }
}

/**
 * 一个「关联 id 视图」键的写法：`undefined` ⇒ **整键不出现**，其余（含 `null`）照写。
 *
 * 键在不在是判据的一半：`operateLog`（`requiredIds: []`）在 `user_id` 为 `NULL` 时
 * 响应里**没有** `userId` 键，而 `loginLog` 同时给出 `userId: null`。
 */
function associationIdFields<K extends string>(
  key: K,
  value: string | null | undefined,
): { [P in K]?: string | null } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: string | null })
}

/**
 * 外键 → **一对**值：内联对象（取不到时 `undefined`）与 id 视图（取不到时 `null`）。
 *
 * 为什么两件事必须由同一个函数给出：JVM 的 `@IdView` 与它的对象是**同一次 fetch**
 * 的产物（Jimmer 的 `AssociationIdPropertyWriter`），所以「对象出不出」与
 * 「`userId` 是原值还是 `null`」是**同一个判据**，不是两条规则。
 *
 * ## 实测真值表（`:48099` 与 `:48200` 都指 `wt_imp_jvm`）
 *
 * | 行 | `user` | `userId` |
 * | --- | --- | --- |
 * | 外键指向可见用户（同租户 / **跨租户**都算可见） | 9 键对象 | `"1"` |
 * | 外键指向**不存在的行** | 缺席 | **`null`** |
 * | 外键本身 `NULL` | 缺席 | `null` |
 *
 * 第二行是这条函数存在的唯一理由：早先 `userId` 直接交回库里的外键，于是
 * 「指向已删除 / 从未存在过的用户」时前端拿到一个**悬空引用**（`userId: "999…997"`，
 * 而对象取不到），它按 `userId ? 查详情 : 不查` 分支就会对一条看不见的用户发请求。
 * `/system/login-log`、`/infra/api-access-log`、`/infra/api-error-log` 三个模型同病，
 * 实测 252 的两份库里都能造出来。
 *
 * 第三行（外键 `NULL`）本来 `optionalText()` 也给 `null`，所以它不构成缺陷 ——
 * 但两行一起写在这里，「`userId` 恒在」这句话才完整。
 *
 * 第四行是**对照组**（`operateLog`，`requiredIds: []`）：`user_id` 为 `NULL` 时
 * **整键不出现**，为悬空值时**保留原值**。它挡住「把归零逻辑顺手加到所有外键上」。
 *
 * ## 为什么 `required` 与 `idProperty` 是参数而不是查表
 *
 * 这一层一共只有三个调用点，都在同一个文件里；传参让「这个外键属于哪个 id 列」
 * 在调用点一眼可见，也让它**不可能**忘记传（缺一个 TS 就报错）。反过来写
 * `REQUIRED_IDS[model]` 就需要调用点自己知道模型 —— 而这三个函数本来就只服务
 * 一个模型。
 */
function associationIdViewOf(
  foreignKey: unknown,
  users: ReadonlyMap<string, Readonly<Record<string, unknown>>>,
  /** `SPECS[model].requiredIds` 里的 id 列名集合 —— 不在里面的键**整键不出现**。 */
  required: ReadonlySet<string>,
  /** `SPECS[model].inlineUsers` 的外键列名集合 —— 不在里面的外键**不内联对象**。 */
  inlined: ReadonlySet<string>,
  /** 这个外键对应的 id 视图列名（`userId` / `processUserId`）。 */
  idProperty: string,
): { readonly view: Readonly<Record<string, unknown>> | undefined
  readonly id: string | null | undefined } {
  // 两份声明各管一半，谁也不替谁兜底：
  //  - `inlined` 管「这个关联要不要 fetch」—— 没 fetch 时 `userId` 就只是**普通标量列**
  //    （Jimmer 里那甚至不是 `@IdView`），于是原值照回、不归零；
  //  - `required` 管「值为空时键的形态」—— 点了就写 `null`，没点就整键消失。
  const requiredId = required.has(idProperty)
  if (foreignKey === null || foreignKey === undefined) {
    return { view: undefined, id: requiredId ? null : undefined }
  }
  const key = String(foreignKey)
  if (!inlined.has(idProperty)) {
    // 没声明内联 ⇒ 这一列不在 `fetchPaths` 里 ⇒ 交回库里的原值（对照：operateLog）。
    return { view: undefined, id: key }
  }
  const view = users.get(key)
  // 内联了却取不到 = 关联不可见（行不存在 / 已删）⇒ id 视图归零。
  return { view, id: view === undefined ? null : key }
}

/**
 * `integer` 列 → 数字。
 *
 * 不用 `optionalInt`：那是「可空」的口径，而这几列在契约里是 `required: true`。
 * 空值只可能出现在夹具数据有缺陷时，那时回 `0` 比回 `NaN` 更容易被发现。
 */
function intOf(value: unknown): number {
  const parsed = optionalInt(value)
  return parsed ?? 0
}
