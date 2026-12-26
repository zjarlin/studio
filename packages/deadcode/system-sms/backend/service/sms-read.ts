/**
 * 三个 `/system/sms-*` 模块的**读侧**：`page`、`get`、六个 `SIMPLE_LIST` 别名、
 * `POST list-by-condition`，以及渠道的两条手写读（`/simple-list`、
 * `/list-all-simple` → `findEnabledChannels()`）。
 *
 * 对应 Kotlin 的**通用** CRUD 实现 `PersistentCrudOperations`（三个 Controller 都没有
 * `findPage` 之类的覆盖），因此四个读端点共用一条 `queryFields` 路径 —— 与
 * `system-post` 的读侧同形，差别只有三处：
 *
 * | 模块 | `SIMPLE_LIST` | `page` / `list-by-condition` 排序 | 关联 |
 * | --- | --- | --- | --- |
 * | channel | **没有**（契约 `enabledOperations` 里没有 `SIMPLE_LIST`） | `id DESC` | 无 |
 * | template | 有 | `id DESC` | `channel` 内联对象 + `channelId` |
 * | log | 有 | `id DESC` | `channel` + `template`（模板里**再嵌一层** `channel`）+ 两个 id |
 *
 * ## 四条实测口径（逐条都是 `r1.py` / `t2.py` / `k1.py` 打出来的）
 *
 * 1. **`page` 与 `list-by-condition` 的排序是 `id DESC`**；六个别名**没有 ORDER BY**
 *    （`r1.py`：`page?status=1` 回 `X3,K1,T2,T1`，`list?status=1` 回 `T1,T2,K1,X3`）。
 *    「顺手加个 ORDER BY」会让「与 JVM 逐字节相同」在别的库上立刻不成立。
 * 2. **六别名的 GET 也认条件**：`template/list?status=1` 与 `page?status=1` 是同一集合
 *    （只是顺序不同）。而渠道那两条**手写**读完全不认参数 ——
 *    `channel/simple-list?code=ALIYUN` / `?pageNo=2&pageSize=1` 都回全部启用渠道
 *    （`r1.py`），因为它们走的是 `SmsService.findEnabledChannels()` 而不是通用实现。
 * 3. **`channelId` / `templateId` 不参与过滤，但形状错仍是 400**：
 *    `log/list-by-condition {"channelId":4}`、`{"templateId":19}`、`{"channel":{}}`、
 *    `{"channelId":null}` 全部回全量（`k5.py`）；而 `{"channelId":"abc"}` /
 *    `{"channel":"x"}` 是 400。所以它们登记在 `EntityFilterSpec.ignored` 里 ——
 *    不登记就会被当成未知键静默忽略，形状错也就不会报 400 了。
 * 4. **`status_dictText` 查不到就整键缺失**（不是空串）：`get?id=<status=99 的行>`
 *    的响应里没有这个键（`k6.py`）。这一条与 `system-post` 的读侧**相反**
 *    （那里恒有键、查不到是空串）—— 差别来自 `status` 在岗位那边非空且字典齐全，
 *    而这里 `status` 可以写 99。**照抄，不要统一。**
 *
 * ## 库访问
 *
 * 全部走 `tgm-ext` 的谓词端口（`db.queries()`），没有一处列名、没有一句 SQL：
 *
 * ```
 * 请求 →（system-api 的强转判据）→ FieldFilter[] → db.queries().list/count/range → 行
 * ```
 *
 * 关联不用 JOIN：先取主行，再按去重后的外键一条 `oneOf` 取回关联行（与
 * `system-user` 的 `dept-read.ts` 的 `parentRows()` 同一处置）。JOIN 会让
 * 「同一个渠道被 N 行模板引用」取回 N 次，还会给投影逼出一整套 `channel_*` 别名。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import {
  GRM_DB,
  type FieldFilter,
  type QueryOrder,
  type QueryPort,
} from '@zjarlin/tgm-ext/backend'
import {
  dateTimeText,
  entityFilters,
  type EntityFilterSpec,
  type EntityFilterScalar,
  optional,
  optionalInt,
  optionalText,
  parameterFilters,
  type ParameterConditions,
  type QueryFilterSpec,
} from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  DICT_DATA_MODEL,
  SMS_CHANNEL_MODEL,
  SMS_LOG_MODEL,
  SMS_TEMPLATE_MODEL,
  type SmsDbConnection,
} from '../contract.ts'
import type { SmsChannelView } from '../model/sms-channel-model.ts'
import type { SmsLogView } from '../model/sms-log-model.ts'
import type { SmsTemplateView } from '../model/sms-template-model.ts'

/**
 * 三个模型的代码（契约键的后半段，也是本服务的方法参数）。
 *
 * 用字符串字面量而不是三个方法各写一遍：读侧四个端点的语义**完全相同**，
 * 差别只有模型元数据。三份实现会各自漂移，而漂移的症状是「某个模块的 `page`
 * 漏了排序」这种只在翻页时看得见的东西。
 */
export type SmsModelCode = 'smsChannel' | 'smsTemplate' | 'smsLog'

/** `page` 的响应：`total` 是**字符串**（Kotlin `PageResult.total: Long`）。 */
export interface SmsPage<Row> {
  readonly list: readonly Row[]
  readonly total: string
}

/** 六个别名 / `page` 共用的条件集合（参数名 → 原始字符串值）。 */
export type SmsConditions = ParameterConditions

/**
 * 一行渠道（`db.queries()` 的返回形状，属性名与描述符一致）。
 *
 * 全部 `unknown`：投影出来的值有两种方言的差异（PG 给 `Date`、sql.js 给 TEXT；
 * `bigint` 列由描述符 cast 成文本、`Int` 列给 number）。归一到协议形状是
 * {@link channelViewOf} 的事。
 */
interface ChannelRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly callbackUrl: unknown
  readonly code: unknown
  readonly remark: unknown
  readonly signature: unknown
  readonly status: unknown
}

/** 一行模板。`params` 在 PG 上是数组（jsonb），在 sqlite 上是 JSON 文本。 */
interface TemplateRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly apiTemplateId: unknown
  readonly code: unknown
  readonly content: unknown
  readonly name: unknown
  readonly remark: unknown
  readonly status: unknown
  readonly type: unknown
  readonly params: unknown
  readonly channelId: unknown
}

/** 一行日志。`templateParams` 同上（jsonb 对象 / JSON 文本）。 */
interface LogRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly apiReceiveCode: unknown
  readonly apiReceiveMsg: unknown
  readonly apiRequestId: unknown
  readonly apiSendCode: unknown
  readonly apiSendMsg: unknown
  readonly apiSerialNo: unknown
  readonly apiTemplateId: unknown
  readonly channelCode: unknown
  readonly mobile: unknown
  readonly receiveStatus: unknown
  readonly receiveTime: unknown
  readonly sendStatus: unknown
  readonly sendTime: unknown
  readonly templateCode: unknown
  readonly templateContent: unknown
  readonly templateType: unknown
  readonly userId: unknown
  readonly userType: unknown
  readonly templateParams: unknown
  readonly channelId: unknown
  readonly templateId: unknown
}

/** 三个字典码。`common_status` 是渠道与模板的状态，另两个只给模板类型与日志状态。 */
const COMMON_STATUS_DICT = 'common_status'
const TEMPLATE_TYPE_DICT = 'system_sms_template_type'
const RECEIVE_STATUS_DICT = 'system_sms_receive_status'
const SEND_STATUS_DICT = 'system_sms_send_status'

/** 渠道读投影：**没有** `apiKey` / `apiSecret`（契约 `excludePaths`）。 */
const CHANNEL_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'callbackUrl', 'code', 'remark', 'signature', 'status',
]

/**
 * 模板读投影。
 *
 * `channelId` 直接投影而不是靠关联：库里没有外键约束，关联查不到时 id 视图要回
 * `null`，而「查不到」这件事只有先拿到原始外键才知道。
 */
const TEMPLATE_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'apiTemplateId', 'code', 'content', 'name', 'remark',
  'status', 'type', 'params', 'channelId',
]

/** 日志读投影：21 个业务标量 + 两个外键。 */
const LOG_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime',
  'apiReceiveCode', 'apiReceiveMsg', 'apiRequestId', 'apiSendCode', 'apiSendMsg', 'apiSerialNo',
  'apiTemplateId', 'channelCode', 'mobile', 'receiveStatus', 'receiveTime', 'sendStatus',
  'sendTime', 'templateCode', 'templateContent', 'templateType', 'userId', 'userType',
  'templateParams', 'channelId', 'templateId',
]

/**
 * `MODEL:smsChannel.queryFields`，顺序**逐字照抄契约**。
 *
 * 顺序是可见行为：两个参数都非法时先报靠前的那个。实测
 * `channel/page?status=abc&code=x` 与 `?code=x&status=abc` 都回
 * `请求参数 status 格式错误`（`k3.py`）—— 与契约里 `status` 在 `code` 之前 …不对，
 * 契约里 `status` 是**最后**一条。真正的判据是 Kotlin 的
 * `CrudController.PAGE_QUERY_PARAMETERS` 遍历序：`pageNo` / `pageSize` 之后按
 * `queryFields` 逐条转换，而 `code` 是 `LIKE`（字符串，永不失败），所以两次都只
 * 报 `status`。把 `status` 排到前面是同结果、不同原因的巧合 —— 照契约序写。
 */
const CHANNEL_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'apiKey', property: 'apiKey', kind: 'text', errorName: 'apiKey' },
  { parameter: 'apiSecret', property: 'apiSecret', kind: 'text', errorName: 'apiSecret' },
  { parameter: 'callbackUrl', property: 'callbackUrl', kind: 'text', errorName: 'callbackUrl' },
  { parameter: 'code', property: 'code', kind: 'like', errorName: 'code' },
  { parameter: 'remark', property: 'remark', kind: 'text', errorName: 'remark' },
  { parameter: 'signature', property: 'signature', kind: 'like', errorName: 'signature' },
  { parameter: 'status', property: 'status', kind: 'int', errorName: 'status' },
]

/**
 * `MODEL:smsTemplate.queryFields`。
 *
 * `channelId` 的 `errorName` 是 **`id`**：契约里它是 `int64` 的 id 视图，Kotlin 的
 * `convertTo<Long>()` 上报的是目标主键名。实测 `template/page?channelId=abc` 回
 * `请求参数 id 格式错误`（`t3.py` / `k4.py`）。
 */
const TEMPLATE_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'apiTemplateId', property: 'apiTemplateId', kind: 'text', errorName: 'apiTemplateId' },
  { parameter: 'channelId', property: 'channelId', kind: 'long', errorName: 'id' },
  { parameter: 'code', property: 'code', kind: 'like', errorName: 'code' },
  { parameter: 'content', property: 'content', kind: 'text', errorName: 'content' },
  { parameter: 'name', property: 'name', kind: 'like', errorName: 'name' },
  { parameter: 'remark', property: 'remark', kind: 'text', errorName: 'remark' },
  { parameter: 'status', property: 'status', kind: 'int', errorName: 'status' },
  { parameter: 'type', property: 'type', kind: 'int', errorName: 'type' },
]

/**
 * `MODEL:smsLog.queryFields`（20 条）。
 *
 * `channelId` / `templateId` 的 `errorName` 也是 `id`（`k3.py`：
 * `log/page?templateId=abc` → `请求参数 id 格式错误`），而 `userId` 是自己的名字
 * （`log/page?userId=abc` → `请求参数 userId 格式错误`）。
 */
const LOG_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'apiReceiveCode', property: 'apiReceiveCode', kind: 'text', errorName: 'apiReceiveCode' },
  { parameter: 'apiReceiveMsg', property: 'apiReceiveMsg', kind: 'text', errorName: 'apiReceiveMsg' },
  { parameter: 'apiRequestId', property: 'apiRequestId', kind: 'text', errorName: 'apiRequestId' },
  { parameter: 'apiSendCode', property: 'apiSendCode', kind: 'text', errorName: 'apiSendCode' },
  { parameter: 'apiSendMsg', property: 'apiSendMsg', kind: 'text', errorName: 'apiSendMsg' },
  { parameter: 'apiSerialNo', property: 'apiSerialNo', kind: 'text', errorName: 'apiSerialNo' },
  { parameter: 'apiTemplateId', property: 'apiTemplateId', kind: 'text', errorName: 'apiTemplateId' },
  { parameter: 'channelCode', property: 'channelCode', kind: 'text', errorName: 'channelCode' },
  { parameter: 'channelId', property: 'channelId', kind: 'long', errorName: 'id' },
  { parameter: 'mobile', property: 'mobile', kind: 'like', errorName: 'mobile' },
  { parameter: 'receiveStatus', property: 'receiveStatus', kind: 'int', errorName: 'receiveStatus' },
  { parameter: 'receiveTime', property: 'receiveTime', kind: 'datetime', errorName: 'receiveTime' },
  { parameter: 'sendStatus', property: 'sendStatus', kind: 'int', errorName: 'sendStatus' },
  { parameter: 'sendTime', property: 'sendTime', kind: 'datetime', errorName: 'sendTime' },
  { parameter: 'templateCode', property: 'templateCode', kind: 'like', errorName: 'templateCode' },
  { parameter: 'templateContent', property: 'templateContent', kind: 'text', errorName: 'templateContent' },
  { parameter: 'templateId', property: 'templateId', kind: 'long', errorName: 'id' },
  { parameter: 'templateType', property: 'templateType', kind: 'int', errorName: 'templateType' },
  { parameter: 'userId', property: 'userId', kind: 'long', errorName: 'userId' },
  { parameter: 'userType', property: 'userType', kind: 'int', errorName: 'userType' },
]

/**
 * `POST list-by-condition` 的判据表（Jimmer `buildCondition` 那一路）。
 *
 * 与 `queryFields` **不是同一条路径**：这里字符串一律「包含、不 trim」，非字符串精确，
 * 而且 `id` / `createTime` / `updateTime` **参与过滤**（不看 `queryFields`）。
 *
 * 实测（`t2.py` / `k5.py`）：
 * - `{"code":"ALI"}` → 1 行（`contains`，不 trim）；
 * - `{"createTime":"2021-03-31 10:49:38"}` → 1 行（**精确到微秒的等值**：库里是
 *   `.456196` 的那行传整秒串命中 0 行，「截秒比较」是错的）；
 * - `{"status":"abc"}` → 400（英文 Jackson 栈，TS 归一成中文 400，台账已记账）。
 */
const CHANNEL_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    apiKey: { property: 'apiKey', kind: 'text' },
    apiSecret: { property: 'apiSecret', kind: 'text' },
    callbackUrl: { property: 'callbackUrl', kind: 'text' },
    code: { property: 'code', kind: 'text' },
    remark: { property: 'remark', kind: 'text' },
    signature: { property: 'signature', kind: 'text' },
    status: { property: 'status', kind: 'int' },
  },
  ignored: {
    // `updater` / `creator` 是关联：合法形状是对象或 `null`，但 `supportsEntityCondition()`
    // 跳过它们。形状错了仍然是 400（`{"updater":1}` → `k5.py` 的英文栈），
    // 所以必须登记成 ignored —— 不登记就是「不认识的键，静默忽略」。
    updater: 'association',
    creator: 'association',
  },
}

/**
 * 模板的 `buildCondition` 判据。
 *
 * `params` 用现成的 `jsonArray`（**有序等值**）：`["code"]` → 7 行、
 * `["operation","code"]` → 1 行、`["code","operation"]` → 0 行、`[]` → 只命中库里
 * 真是 `[]` 的那行（`id=12`）。两侧方言的渲染在 `tgm-ext`（PG `::jsonb` 等值 /
 * SQLite 规范签名）。
 *
 * `channelId` 登记成 `long` 但**不参与过滤**：`{"channelId":4}` / `{"channelId":999999}`
 * 都回全量（`k5.py`），而 `{"channelId":"abc"}` 是 400 —— 正是 `ignored: 'long'` 的语义。
 */
const TEMPLATE_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    apiTemplateId: { property: 'apiTemplateId', kind: 'text' },
    code: { property: 'code', kind: 'text' },
    content: { property: 'content', kind: 'text' },
    name: { property: 'name', kind: 'text' },
    remark: { property: 'remark', kind: 'text' },
    status: { property: 'status', kind: 'int' },
    type: { property: 'type', kind: 'int' },
    params: { property: 'params', kind: 'jsonArray', element: 'string' },
  },
  ignored: {
    channelId: 'long',
    channel: 'association',
    updater: 'association',
    creator: 'association',
  },
}

/**
 * 日志的 `buildCondition` 判据。
 *
 * 唯一的特殊项是 `templateParams`（`Map<String,String>`，PG `jsonb`、SQLite `TEXT`）：
 * 它**真按值等值**过滤（`{"code":"1"}` ≡ `{"code":1}` → 1 行；`{}` 只命中库里 `{}`；
 * `null` = 不过滤）。`tgm-ext` 的 `FieldFilter` 没有「jsonb 对象等值」这一 kind，
 * 所以它不进 `scalars`（进了也没法渲染），由 {@link SmsReadService.findListByCondition}
 * 在内存里筛（见那个方法的注释：三条路线的取舍）。**不要**把它登记成 `ignored` ——
 * 那会让 `{"templateParams":"x"}` 静默通过，而 JVM 是 400。
 */
const LOG_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    apiReceiveCode: { property: 'apiReceiveCode', kind: 'text' },
    apiReceiveMsg: { property: 'apiReceiveMsg', kind: 'text' },
    apiRequestId: { property: 'apiRequestId', kind: 'text' },
    apiSendCode: { property: 'apiSendCode', kind: 'text' },
    apiSendMsg: { property: 'apiSendMsg', kind: 'text' },
    apiSerialNo: { property: 'apiSerialNo', kind: 'text' },
    apiTemplateId: { property: 'apiTemplateId', kind: 'text' },
    channelCode: { property: 'channelCode', kind: 'text' },
    mobile: { property: 'mobile', kind: 'text' },
    receiveStatus: { property: 'receiveStatus', kind: 'int' },
    receiveTime: { property: 'receiveTime', kind: 'datetime' },
    sendStatus: { property: 'sendStatus', kind: 'int' },
    sendTime: { property: 'sendTime', kind: 'datetime' },
    templateCode: { property: 'templateCode', kind: 'text' },
    templateContent: { property: 'templateContent', kind: 'text' },
    templateType: { property: 'templateType', kind: 'int' },
    userId: { property: 'userId', kind: 'long' },
    userType: { property: 'userType', kind: 'int' },
  },
  ignored: {
    channelId: 'long',
    templateId: 'long',
    channel: 'association',
    template: 'association',
    updater: 'association',
    creator: 'association',
  },
}

/**
 * `page` 与 `list-by-condition` 的排序：`id DESC`。
 *
 * 写**模型属性名**（不是列名）：端口走 `ExpressionOrder(table.id, desc)`，
 * 于是「`ORDER BY id` 命中文本列别名、按字典序排」这个坑在结构上不存在
 * （`tgm-ext/backend/query.ts` 的注释里有同一句）。
 *
 * 六个 `SIMPLE_LIST` 别名**不给** `orders` —— 那是另一条实测口径（无 ORDER BY）。
 */
const SMS_ORDERS: readonly QueryOrder[] = [{ property: 'id', direction: 'desc' }]

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」。 */
const NO_LIMIT = 2147483647

/**
 * `pageSize` 的三个「不限」取值。
 *
 * `-1` 是平台约定；`0` 与 `Int.MAX_VALUE` 是 Jimmer `fetchPage(pageNo - 1, pageSize)`
 * 自己的判据（`limit <= 0` 就不下发 `LIMIT`）。只抄显式的那一条会让 `pageSize=0`
 * 掉进「offset 越界」分支 —— 而 JVM 回全量（`r1.py`）。
 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

/** `list-by-condition` 里唯一一个「jsonb 对象等值」的属性名。 */
const TEMPLATE_PARAMS_PROPERTY = 'templateParams'

/**
 * 短信读侧（三个模型的四个读端点 + 渠道的两条手写读）。
 *
 * `@Single` 以**类自身**为 token（与 Koin `@Single` 的默认行为一致）。这一点必须
 * 守住：页面契约（`shared/index.ts` 里的 `SmsChannelService` 一族）被前端 HTTP
 * 适配器同样以 `@Single(Xxx)` 绑着，后端实现若也绑那个抽象类，`get()` 会报
 * `Ambiguous bindings`，而 `getAll()` 只是静默返回两个 —— 失败点离得很远。
 */
@Single()
export class SmsReadService {
  constructor(@inject(GRM_DB) private readonly db: SmsDbConnection) {}

  /**
   * `GET /{module}/page?pageNo=&pageSize=`。
   *
   * 分支顺序照抄 Jimmer 的 `fetchPage` 行为，换顺序就换结果：
   *
   * | 先判 | 输入 | JVM 结果 |
   * | --- | --- | --- |
   * | 1 | `pageSize ∈ {-1, 0, MAX}` | 全量、`id DESC`、`total` = 行数 |
   * | 2 | 其余且 `pageNo < 1` | `{list: [], total: "0"}` |
   * | 3 | 其余且 `pageSize < -1` | 400（JVM 文案是 `offset is too big`，见下） |
   * | 4 | 其余 | `COUNT` + `LIMIT/OFFSET` |
   *
   * 第 2 支实测 `pageNo=0&pageSize=-2` 是 **200 空页**（先命中第 1 支里 …不对：
   * `pageSize=-2` 不在不限集合里，但实测 `pageNo=0&pageSize=-2` 也回空页），
   * 而 `pageSize=-2` 单独是 400。这条不对称只能由「先判 `pageNo`」解释 ——
   * 与 `system-post` 的 `findPage` 同一处置。
   *
   * 第 3 支的文案是**唯一的有意偏离**：JVM 回 Jimmer 内部的英文
   * `offset is too big`，这里回 `分页范围非法`，与岗位、部门、角色、字典、
   * runtime CRUD 的既有口径一致（台账已记账）。
   */
  async findPage<M extends SmsModelCode>(
    model: M,
    pageNo: number,
    pageSize: number,
    conditions: SmsConditions = {},
  ): Promise<SmsPage<SmsRowOf<M>>> {
    const spec = SPECS[model]
    const filters = parameterFilters(conditions, spec.queryFields)
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.rowsOf(model, { filters, orders: SMS_ORDERS })
      return { list: await this.viewsOf(model, rows) as readonly SmsRowOf<M>[], total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    // 越界判断自己做而不是交给端口：端口回的是 `{rows: [], totalRowCount: 真实总数}`，
    // 而这里要的是**不发第二条语句**（旧实现同样在 `offset >= total` 时不查列表）。
    // 实测 `?pageNo=99` 是 `{list: [], total: "7"}`。
    const total = await this.port(model).count({ filters })
    if (!Number.isSafeInteger(offset) || offset >= total) {
      return { list: [], total: String(total) }
    }
    const rows = await this.port(model).range({ filters, orders: SMS_ORDERS, limit: pageSize, offset })
    return { list: await this.viewsOf(model, rows) as readonly SmsRowOf<M>[], total: String(total) }
  }

  /**
   * 六个 `SIMPLE_LIST` 别名（**没有** ORDER BY）。
   *
   * 只给 template / log 用：channel 的契约 `enabledOperations` 里没有 `SIMPLE_LIST`，
   * 它的 `/simple-list` 与 `/list-all-simple` 是两条**手写**路由
   * （{@link findEnabledChannels}），`/list`、`/list-all`、`/list-simple` 在 JVM 上
   * 是 404（`r1.py` 实测）。
   */
  async findSimpleList<M extends SmsModelCode>(
    model: M,
    conditions: SmsConditions = {},
  ): Promise<readonly SmsRowOf<M>[]> {
    const rows = await this.rowsOf(model, { filters: parameterFilters(conditions, SPECS[model].queryFields) })
    return await this.viewsOf(model, rows) as readonly SmsRowOf<M>[]
  }

  /**
   * `POST /{module}/list-by-condition`。
   *
   * 空体 / 空白体 / `null` / `{}` 都是「无条件」→ 全量、`id DESC`
   * （`k6.py`：四种输入逐字节相同）。空体与 `null` 的宽容由路由层的
   * `receiveTextBody` 负责，这里只收已解析的对象。
   *
   * ## 日志的 `templateParams` 在内存里过滤
   *
   * 它是本仓唯一一处「**对象**形状进 WHERE」的属性（`Map<String,String>`，PG `jsonb`、
   * SQLite `TEXT`）。三条路都试过，最后选了内存过滤：
   *
   * | 方案 | 否决理由 |
   * | --- | --- |
   * | 扩 `FieldFilter` 加 `jsonObject` kind | `tgm-ext` 的判据类型被 129 张表的读端口共用，为一张表的一个属性加一支没人用的分支 |
   * | 业务包里拼 `dsl.native.str` 原生表达式 | 两侧方言语义不同：PG 的 `jsonb = jsonb` 键序无关、`1` ≠ `"1"`；SQLite 的 `json(json(x)) = json(json(y))` 键序**相关**，于是同一个请求在两种方言上给出不同行数 |
   * | **内存过滤**（本实现） | 见下 |
   *
   * 内存过滤的代价被限制在一条路径上：`list-by-condition` 本来就没有分页、没有
   * `total`（它一次返回全部命中行），所以「取出其余条件命中的行、再按对象相等筛一遍」
   * 与「让库筛」在**结果**上完全相同，只是多读了几行。而它换来的是**两侧方言逐行相同**
   * —— 判据就是 Kotlin 侧那个 `LinkedHashMap<String,String>.equals()`：
   * 键序无关、值按 `String` 归一后逐个相等。
   *
   * 实测被判据覆盖的三组（`t2.py` / `k3.py`）：`{"code":"1"}` 命中库里 `{"code":"1"}`
   * 的行、`{"code":1}` 同样命中（值先归一成 `"1"`）、`{"templateParams":{}}` 只命中
   * 库里真是 `{}` 的行（示例库 0 行）。`null` = 不过滤；`"x"` / `[]` / `1` / `true` 是 400。
   */
  async findListByCondition<M extends SmsModelCode>(
    model: M,
    condition: Readonly<Record<string, unknown>>,
  ): Promise<readonly SmsRowOf<M>[]> {
    const spec = SPECS[model]
    // `templateParams` 的形状判据必须在校验之后、过滤之前：它是 400 的来源之一，
    // 而 `entityFilters()` 不认识这个键（`EntityFilterSpec` 里没有登记它，
    // 登记成 ignored 又会让形状错静默通过）。
    const params = model === 'smsLog' ? templateParamsOf(condition) : undefined
    const rest = model === 'smsLog' ? withoutKey(condition, TEMPLATE_PARAMS_PROPERTY) : condition
    const rows = await this.rowsOf(model, {
      filters: entityFilters(rest, spec.entitySpec),
      orders: SMS_ORDERS,
    })
    const matched = params === undefined
      ? rows
      : rows.filter((row) => templateParamsEquals(row[TEMPLATE_PARAMS_PROPERTY], params))
    return await this.viewsOf(model, matched) as readonly SmsRowOf<M>[]
  }

  /** `GET /{module}/get?id=`：不存在时回 `null`（不是 404）。 */
  async findOne<M extends SmsModelCode>(model: M, id: string): Promise<SmsRowOf<M> | null> {
    // `id` 是 `long`：判据用 `equals` + **字符串**值（19 位编号过 `Number` 会丢精度），
    // 端口把它原样绑上去 —— 两种方言都精确。
    const rows = await this.rowsOf(model, {
      filters: [{ kind: 'equals', property: 'id', value: id }],
    })
    const [view] = await this.viewsOf(model, rows) as readonly SmsRowOf<M>[]
    return view ?? null
  }

  /**
   * `GET /system/sms-channel/{simple-list,list-all-simple}`。
   *
   * Kotlin `SmsService.findEnabledChannels()`：`status = 1`、`id ASC`、
   * 用 `createResponseFetcher(SmsChannel)` 投影（于是**没有** `apiKey` / `apiSecret`）。
   *
   * 两条路径落到同一份实现，且**完全不读查询参数** —— 实测
   * `?code=ALIYUN`、`?status=0`、`?pageNo=2&pageSize=1` 都回全部启用渠道
   * （`r1.py`）。这与 template / log 的六个别名（认条件）是两套语义：
   * 那六个是通用 CRUD 的 `simpleList(conditions)`，这两条是手写读。
   */
  async findEnabledChannels(): Promise<readonly SmsChannelView[]> {
    // 投影与读端口同一份（`CHANNEL_PROPERTIES`），所以行形状直接是 {@link ChannelRow}。
    // 这里用 `db.queries<ChannelRow>()` 而不是 `port()`：后者的 `Record<string, unknown>`
    // 是给「三个模型共用一个方法」用的，这条手写读只认一个模型。
    const rows = await this.db
      .queries<ChannelRow>(SMS_CHANNEL_MODEL, CHANNEL_PROPERTIES)
      .list({
        filters: [{ kind: 'equals', property: 'status', value: ENABLED_STATUS }],
        orders: [{ property: 'id', direction: 'asc' }],
      })
    const labels = await this.labelsOf([COMMON_STATUS_DICT])
    return rows.map((row) => channelViewOf(row, labels))
  }

  /** 三个模型的行端口：投影与模型名都只有这一份。 */
  private port(model: SmsModelCode): QueryPort<Record<string, unknown>> {
    const spec = SPECS[model]
    return this.db.queries<Record<string, unknown>>(spec.modelName, spec.properties)
  }

  private async rowsOf(
    model: SmsModelCode,
    options: Parameters<QueryPort<Record<string, unknown>>['list']>[0],
  ): Promise<readonly Record<string, unknown>[]> {
    return await this.port(model).list(options)
  }

  /**
   * 行 → 协议形状。三个模型共用一次字典查询与一次关联查询。
   *
   * 关联按**去重后的外键**一条 `oneOf` 取回，再在内存里装配 —— 见文件头。
   */
  private async viewsOf<M extends SmsModelCode>(
    model: M,
    rows: readonly Record<string, unknown>[],
  ): Promise<readonly (SmsChannelView | SmsTemplateView | SmsLogView)[]> {
    if (rows.length === 0) {
      return []
    }
    switch (model) {
      case 'smsChannel': {
        const labels = await this.labelsOf([COMMON_STATUS_DICT])
        return (rows as unknown as readonly ChannelRow[]).map((row) => channelViewOf(row, labels))
      }
      case 'smsTemplate': {
        const labels = await this.labelsOf([COMMON_STATUS_DICT, TEMPLATE_TYPE_DICT])
        const channels = await this.relatedChannels(rows.map((row) => row.channelId))
        return (rows as unknown as readonly TemplateRow[])
          .map((row) => templateViewOf(row, labels, channels))
      }
      case 'smsLog': {
        // `COMMON_STATUS_DICT` 不是给日志本行用的（日志没有 `status`），而是给
        // 两个**嵌套**形状用的：`channel.status_dictText`、`template.status_dictText`、
        // `template.channel.status_dictText`。少查这一个字典不会报错、不会缺行，
        // 只会让这三处在响应里静默少一个键 —— 252 实测 JVM 三处都是 `"关闭"`
        // （`/system/sms-log/page?pageSize=2`）。
        const labels = await this.labelsOf([
          COMMON_STATUS_DICT, RECEIVE_STATUS_DICT, SEND_STATUS_DICT, TEMPLATE_TYPE_DICT,
        ])
        const templates = await this.relatedTemplates(rows.map((row) => row.templateId))
        // 槽位的渠道 = 日志自己的 `channel_id` ∪ 模板的 `channel_id`。一条 `oneOf`
        // 取回，模板内层那一层也就不用再查一遍。
        // `[...map.values()].map()` 而不是 `map.values().map()`：后者是 ES2025 的
        // iterator helper，只在 `lib: ESNext` 下存在；宿主 tsconfig 的 `lib` 更低，
        // 用它会得到「包内 tsc 绿、装配处报 TS2339」——与 `exactOptionalPropertyTypes`
        // 那条同一个反馈链路问题。
        const channelIds = [
          ...rows.map((row) => row.channelId),
          ...[...templates.values()].map((row) => row.channelId),
        ]
        const channels = await this.relatedChannels(channelIds)
        return (rows as unknown as readonly LogRow[]).map((row) => logViewOf(
          row,
          labels,
          channels,
          row.templateId === null ? undefined : templates.get(String(row.templateId)),
        ))
      }
    }
  }

  /** 渠道行（`id` 集合 → 行），供模板与日志内联用。 */
  private async relatedChannels(ids: readonly unknown[]): Promise<ReadonlyMap<string, ChannelRow>> {
    const keys = distinctIds(ids)
    if (keys.length === 0) {
      return new Map()
    }
    const rows = await this.db
      .queries<ChannelRow>(SMS_CHANNEL_MODEL, CHANNEL_PROPERTIES)
      .list({ filters: [{ kind: 'oneOf', property: 'id', value: keys }] })
    return new Map(rows.map((row) => [String(row.id), row]))
  }

  /** 模板行（`id` 集合 → 行），供日志内联用。 */
  private async relatedTemplates(ids: readonly unknown[]): Promise<ReadonlyMap<string, TemplateRow>> {
    const keys = distinctIds(ids)
    if (keys.length === 0) {
      return new Map()
    }
    const rows = await this.db
      .queries<TemplateRow>(SMS_TEMPLATE_MODEL, TEMPLATE_PROPERTIES)
      .list({ filters: [{ kind: 'oneOf', property: 'id', value: keys }] })
    return new Map(rows.map((row) => [String(row.id), row]))
  }

  /**
   * `dictType → (value → label)`，一次 `oneOf` 取回全部需要的字典。
   *
   * `deleted = 0`（**精确等于**，不是 `<> 1`）：照抄 Kotlin 侧既有条件，
   * 与岗位、角色、部门读侧同一写法。
   */
  private async labelsOf(
    dictTypes: readonly string[],
  ): Promise<ReadonlyMap<string, ReadonlyMap<string, string>>> {
    const rows = await this.db
      .queries<{ dictType: unknown; value: unknown; label: unknown }>(
        DICT_DATA_MODEL,
        ['dictType', 'value', 'label'],
      )
      .list({
        filters: [
          { kind: 'oneOf', property: 'dictType', value: [...dictTypes] },
          { kind: 'equals', property: 'deleted', value: 0 },
        ],
      })
    const labels = new Map<string, Map<string, string>>()
    for (const row of rows) {
      const type = String(row.dictType)
      const bucket = labels.get(type) ?? new Map<string, string>()
      bucket.set(String(row.value), String(row.label))
      labels.set(type, bucket)
    }
    return labels
  }
}

/**
 * 一个模型的读侧元数据。它就是 Kotlin `CrudController<T>` 那个 `T` 的读投影。
 *
 * 三个模型各写一遍 `findPage` 的后果不是「多 120 行」，而是**三份会各自漂移**的
 * 分页边界与排序 —— 那类漂移只在翻页时看得见。
 */
interface ReadSpec {
  readonly modelName: string
  readonly properties: readonly string[]
  readonly queryFields: readonly QueryFilterSpec[]
  readonly entitySpec: EntityFilterSpec
}

const SPECS: Readonly<Record<SmsModelCode, ReadSpec>> = {
  smsChannel: {
    modelName: SMS_CHANNEL_MODEL,
    properties: CHANNEL_PROPERTIES,
    queryFields: CHANNEL_QUERY_FIELDS,
    entitySpec: CHANNEL_ENTITY_SPEC,
  },
  smsTemplate: {
    modelName: SMS_TEMPLATE_MODEL,
    properties: TEMPLATE_PROPERTIES,
    queryFields: TEMPLATE_QUERY_FIELDS,
    entitySpec: TEMPLATE_ENTITY_SPEC,
  },
  smsLog: {
    modelName: SMS_LOG_MODEL,
    properties: LOG_PROPERTIES,
    queryFields: LOG_QUERY_FIELDS,
    entitySpec: LOG_ENTITY_SPEC,
  },
}

/** 模型代码 → 它的读行类型（泛型方法返回值的唯一来源，不手抄映射）。 */
export type SmsRowOf<M extends SmsModelCode> =
  M extends 'smsChannel' ? SmsChannelView
    : M extends 'smsTemplate' ? SmsTemplateView
      : SmsLogView

/** `SmsConstants.ENABLED_STATUS`：渠道「启用」。 */
const ENABLED_STATUS = 1

/**
 * 请求体里的 `templateParams` → 归一后的对象；`null` / 缺键回 `undefined`（不过滤）。
 *
 * 归一规则 = Kotlin 侧 `Map<String,String>` 的 Jackson 反序列化：
 * 值按 `String` 强转（`{code:1}` ≡ `{"code":"1"}`，`t2.py` 实测），`null` 值保留
 * （`{"a":null}` → `{"a":null}`，与任何真实行都不等，于是 0 行）。
 *
 * 形状错是 **400**：`"x"` / `[]` / `1` / `true` 在 JVM 上是 Jackson 的英文栈
 * （`Cannot deserialize value of type LinkedHashMap<String,String> from …`），
 * TS 归一成中文 400，台账已记账。
 */
function templateParamsOf(
  condition: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string | null>> | undefined {
  if (!Object.hasOwn(condition, TEMPLATE_PARAMS_PROPERTY)) {
    return undefined
  }
  const raw = condition[TEMPLATE_PARAMS_PROPERTY]
  if (raw === null || raw === undefined) {
    return undefined
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw platformError('validation', `请求参数 ${TEMPLATE_PARAMS_PROPERTY} 格式错误`)
  }
  const normalized: Record<string, string | null> = {}
  for (const [key, element] of Object.entries(raw as Record<string, unknown>)) {
    normalized[key] = mapValueOf(element)
  }
  return normalized
}

/** `Map<String,String>` 的一个值：字符串原样、数字/布尔转文本、`null` 保留。 */
function mapValueOf(element: unknown): string | null {
  if (element === null) {
    return null
  }
  if (typeof element === 'string') {
    return element
  }
  if (typeof element === 'number' || typeof element === 'boolean') {
    return String(element)
  }
  throw platformError('validation', `请求参数 ${TEMPLATE_PARAMS_PROPERTY} 格式错误`)
}

/**
 * 库里那一列与提交值的**对象相等**判据（Kotlin `LinkedHashMap.equals`）。
 *
 * 键序无关（`{a,b}` 与 `{b,a}` 相等）、值按 `String` 归一后逐个相等。
 * 库里是 `NULL`（`undefined`）时与任何提交值都不等 —— `{"templateParams":{}}`
 * 不该命中 `template_params IS NULL` 的行（`k3.py`：`{}` → 0 行）。
 */
function templateParamsEquals(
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
    // `String(null)` 是 `"null"`，而库里那一格可能是真正的 JSON `null` ——
    // 两者必须分开（同族判据见 `textMapOf`）。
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

/** 一组外键 → 去重后的十进制字符串（丢掉 `null` / `undefined`）。 */
function distinctIds(values: readonly unknown[]): string[] {
  const ids = new Set<string>()
  for (const value of values) {
    if (value === null || value === undefined) {
      continue
    }
    ids.add(String(value))
  }
  return [...ids]
}

/**
 * 一行 `system_sms_channel` → 响应里的渠道对象。
 *
 * 键序见 {@link SmsChannelView}。`status_dictText` **查不到就缺键**：
 * `create {"status":99}` 之后 `get` 的响应里没有这个键（`k6.py`）——
 * 与岗位那边「恒有键、查不到是空串」相反，照抄。
 */
function channelViewOf(row: ChannelRow, labels: ReadonlyMap<string, ReadonlyMap<string, string>>): SmsChannelView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    ...optional('callbackUrl', optionalText(row.callbackUrl)),
    code: String(row.code),
    ...optional('remark', optionalText(row.remark)),
    signature: String(row.signature),
    status,
    ...optional('status_dictText', labels.get(COMMON_STATUS_DICT)?.get(String(status))),
  }
}

/**
 * 一行 `system_sms_template` → 响应里的模板对象。
 *
 * 键序见 {@link SmsTemplateView}：`params` 在 `type` 之后、`channel` 之前，
 * `channelId` 在 `channel` 之后、两个字典翻译之前。
 */
export function templateViewOf(
  row: TemplateRow,
  labels: ReadonlyMap<string, ReadonlyMap<string, string>>,
  channels: ReadonlyMap<string, ChannelRow>,
): SmsTemplateView {
  const status = Number(row.status)
  const type = Number(row.type)
  const channel = row.channelId === null ? undefined : channels.get(String(row.channelId))
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    ...optional('apiTemplateId', optionalText(row.apiTemplateId)),
    code: String(row.code),
    content: String(row.content),
    name: String(row.name),
    ...optional('remark', optionalText(row.remark)),
    status,
    type,
    ...optional('params', textListOf(row.params)),
    ...optional('channel', channel === undefined ? undefined : channelViewOf(channel, labels)),
    // `AssociationIdPropertyWriter` 取的是 `associated?.id`：关联查不到（悬挂外键）
    // 时回 `null`，而键**恒在**（`k1.py` 的 `T1` 行：`"channelId": null`）。
    channelId: channel === undefined ? null : String(channel.id),
    ...optional('status_dictText', labels.get(COMMON_STATUS_DICT)?.get(String(status))),
    ...optional('type_dictText', labels.get(TEMPLATE_TYPE_DICT)?.get(String(type))),
  }
}

/**
 * 一行 `system_sms_log` → 响应里的日志对象。
 *
 * 键序见 {@link SmsLogView}。`channelId` / `templateId` **恒在**、关联查不到时是
 * `null`；`template` 里嵌的 `channel` 与 `channelId` 由 {@link templateViewOf} 一并给。
 */
export function logViewOf(
  row: LogRow,
  labels: ReadonlyMap<string, ReadonlyMap<string, string>>,
  channels: ReadonlyMap<string, ChannelRow>,
  template: TemplateRow | undefined,
): SmsLogView {
  const channel = row.channelId === null ? undefined : channels.get(String(row.channelId))
  const receiveStatus = optionalInt(row.receiveStatus)
  const sendStatus = optionalInt(row.sendStatus)
  const templateType = optionalInt(row.templateType)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime)),
    ...optional('apiReceiveCode', optionalText(row.apiReceiveCode)),
    ...optional('apiReceiveMsg', optionalText(row.apiReceiveMsg)),
    ...optional('apiRequestId', optionalText(row.apiRequestId)),
    ...optional('apiSendCode', optionalText(row.apiSendCode)),
    ...optional('apiSendMsg', optionalText(row.apiSendMsg)),
    ...optional('apiSerialNo', optionalText(row.apiSerialNo)),
    ...optional('apiTemplateId', optionalText(row.apiTemplateId)),
    ...optional('channelCode', optionalText(row.channelCode)),
    ...optional('mobile', optionalText(row.mobile)),
    ...optional('receiveStatus', receiveStatus),
    ...optional('receiveTime', dateTimeText(row.receiveTime)),
    ...optional('sendStatus', sendStatus),
    ...optional('sendTime', dateTimeText(row.sendTime)),
    ...optional('templateCode', optionalText(row.templateCode)),
    ...optional('templateContent', optionalText(row.templateContent)),
    ...optional('templateType', templateType),
    ...optional('userId', optionalText(row.userId)),
    ...optional('userType', optionalInt(row.userType)),
    ...optional('templateParams', textMapOf(row.templateParams)),
    ...optional('channel', channel === undefined ? undefined : channelViewOf(channel, labels)),
    ...optional('template', template === undefined ? undefined : templateViewOf(template, labels, channels)),
    channelId: channel === undefined ? null : String(channel.id),
    templateId: template === undefined ? null : String(template.id),
    ...optional('receiveStatus_dictText', dictTextOf(labels, RECEIVE_STATUS_DICT, receiveStatus)),
    ...optional('sendStatus_dictText', dictTextOf(labels, SEND_STATUS_DICT, sendStatus)),
    ...optional('templateType_dictText', dictTextOf(labels, TEMPLATE_TYPE_DICT, templateType)),
  }
}

function dictTextOf(
  labels: ReadonlyMap<string, ReadonlyMap<string, string>>,
  dictType: string,
  value: number | undefined,
): string | undefined {
  return value === undefined ? undefined : labels.get(dictType)?.get(String(value))
}

/**
 * `@Serialized List<String>` 的一列 → 读侧数组。
 *
 * 两种方言两种形态：PG 的 `jsonb` 由驱动解析成 JS 数组；sql.js 的 TEXT 给
 * 原样字符串。元素一律 `String` 强转（写侧 `[1,2]` 读回 `["1","2"]`，
 * `k3.py`），`null` 元素保持 `null`（与 `role-read.ts` 的 `deptIdsOf` 同一处置）。
 */
function textListOf(value: unknown): readonly (string | null)[] | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  const array = typeof value === 'string' ? JSON.parse(value) as unknown : value
  if (!Array.isArray(array)) {
    return undefined
  }
  return array.map((element) => (element === null ? null : String(element)))
}

/** `@Serialized Map<String,String>` 的一列 → 读侧对象（值与键都按 `String` 归一）。 */
function textMapOf(value: unknown): Readonly<Record<string, string | null>> | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  const record = typeof value === 'string' ? JSON.parse(value) as unknown : value
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return undefined
  }
  const normalized: Record<string, string | null> = {}
  for (const [key, element] of Object.entries(record as Record<string, unknown>)) {
    normalized[key] = element === null ? null : String(element)
  }
  return normalized
}
