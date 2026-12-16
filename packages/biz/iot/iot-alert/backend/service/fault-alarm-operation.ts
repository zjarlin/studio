/**
 * `CONTRACT:iotFaultAlarmOperation` 的两条 HTTP 操作：处理告警、按状态统计。
 *
 * Kotlin 的对应物是 `AlarmServiceImpl`（`lib/biz/iot/iot-alarm/.../AlarmServiceImpl.kt`），
 * 它是**元数据推不出来**的那部分 —— 契约里写着 `implementation: GENERATED`，但
 * 「`process_status == PROCESSED` 时不许再处理」「描述 trim 后不能为空、不能超 1000」
 * 这些判据是手写的。
 *
 * ## 这个文件为什么不是 `@Single` 服务
 *
 * 两条操作都是**无状态的单条语句**（一次 `update`、四次 `count`）。给它们包一个
 * `@Single` 类只会多一层 DI 解析，而 `registerContractOperation()` 的消费方
 * （`ContractOperationController`）本来就拿不到「本包的类」—— 它只认键。
 * 所以这里只是两个导出函数，注册发生在 `backend/index.ts` 的模块求值期。
 *
 * ## `process` 的输入口径（逐条实测，`:48095`）
 *
 * | 请求体 | JVM |
 * | --- | --- |
 * | `{}` / 缺 `id` / `{"id":1}`（缺 description） / `{"id":null,…}` / `{"id":"abc"}` / `{"id":true}` / `{"id":1e30}` | 400 `请求体缺失、格式错误或 Content-Type 不受支持` |
 * | `{"id":" 1 "}` / `{"id":"+1"}` / `{"id":"0001"}` | 接受（`Long.valueOf` 的 trim + 正号 + 前导零） |
 * | `{"id":1.5}` | 接受并**截断**成 `1`，然后走「不存在」 |
 * | `processDescription` 为 `{}` / `[1]` | 400 同上 |
 * | `processDescription: "  "` / `""` | 400 `处理描述不能为空` |
 * | `processDescription` 长度 > 1000 | 400 `处理描述长度不能超过 1000 个字符` |
 * | `processDescription: 123` / `true` / `0` / `false` | **接受**，落库 `"123"` / `"true"` / `"0"` / `"false"` |
 * | 行不存在 / `deleted = 1` / 别的租户 | `1052014000 IoT 故障告警不存在` |
 * | 已 `PROCESSED` | `1052014001 IoT 故障告警已处理` |
 *
 * 三个「接受」的分支（数值 / 布尔 description、`1.5` 截断）不是宽容，是 Jackson 的
 * 实际行为：`processDescription` 声明成 `String`，而 `StringDeserializer` 收标量并
 * 走 `String.valueOf`。把它们改成 400 会让 JVM 上能过的请求在 TS 上失败。
 *
 * ## 落库列（实测 id=9997000101 那一行）
 *
 * ```
 * process_status = 'PROCESSED'    process_description = trim 后原文
 * processor_id   = processor.id ?? 当前用户    process_time = 应用时钟
 * updater        = 当前用户        update_time = 应用时钟（比 process_time 晚约 1ms）
 * ```
 *
 * **`creator` 不动**（Jimmer 的 `UPDATE_ONLY` 只写提交过的属性）。
 *
 * ## `statistics` 的口径
 *
 * 四次 `count`，判据是 `deleted <> 1 AND tenant_id = <访问租户>`，
 * 其中一次不带 `process_status` 条件（`totalCount`）、三次按枚举名**精确等值**。
 * 结果按字母序出、值全是十进制字符串（见 `FaultAlarmStatisticsView`）。
 */
import type { TableFilter } from '@zjarlin/tgm-ext/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  businessError,
  currentTimestamp,
  operationActorIdOf,
  operationBodyObject,
  requireBodyLong,
  type ContractOperationDb,
  type ContractOperationHandler,
} from '@zjarlin/system-api/backend'
import '../model/alarm-model.ts'
import type { FaultAlarmStatisticsView } from '../model/alarm-model.ts'

/** 本包读写的模型名（`model/alarm-model.ts` 登记的那个）。 */
const ALARM = 'IotFaultAlarmRecord'

/** `IotFaultAlarmProcessStatus.PROCESSED`。 */
const PROCESSED = 'PROCESSED'

/** Kotlin `AlarmServiceImpl` 的两条业务码。 */
const IOT_FAULT_ALARM_NOT_EXISTS = 1_052_014_000
const IOT_FAULT_ALARM_PROCESSED = 1_052_014_001

/** Kotlin `MAX_PROCESS_DESCRIPTION_LENGTH`。 */
const MAX_PROCESS_DESCRIPTION_LENGTH = 1000

/** 未登录时的 401 文案（与 `requireLegacyPrincipal` 同一句）。 */
const NOT_LOGGED_IN = '未登录或令牌已失效'

/**
 * 请求体形状错误：**一条**文案，四种成因共用。
 *
 * 文案取自 JVM 的实际响应 —— 这条端点的 400 不是 `字段 id 不能为空`，是适配器在
 * 反序列化阶段就抛的统一文案（`请求体缺失、格式错误或 Content-Type 不受支持`）。
 */
function bodyShapeError(): Error {
  return platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
}

/**
 * `POST /iot/fault-alarm/process`。
 *
 * 顺序照 `AlarmServiceImpl.process` 抄：**先校验描述**（trim 空 → 400）、再校验长度、
 * 然后才查行。顺序错了文案就换了 —— `{"id":<不存在>,"processDescription":"  "}` 在
 * JVM 上是 `处理描述不能为空` 而不是 `IoT 故障告警不存在`。
 *
 * 查行与写行**不在一个事务里**：JVM 侧 `transaction { }` 包住了两者，但它用的是
 * 默认隔离级别下的「查询 → 更新」，两次往返之间别的会话仍可改这行。这里照抄这个
 * 语义（一次 `pages()` 读 + 一次 `updates()` 写），不多加 `for update` ——
 * 那会让「两个管理员同时处理同一条告警」从「后到的覆盖前一个」变成「后到的等锁」，
 * 而 JVM 上是前者。
 */
export const processFaultAlarm: ContractOperationHandler = async (
  db: ContractOperationDb,
  context: HttpContext,
  body: Readonly<Record<string, unknown>>,
) => {
  const actorId = String(operationActorIdOf(context))
  // ① **反序列化阶段**：所有字段的形状校验，全部先于任何业务校验。
  //
  // 顺序在这条端点上是被实测钉住的（`:48095`）。`AlarmServiceImpl.process` 的
  // **第一句**才是「描述 trim 后不能为空」（`processDescription.trim().takeIf(...)`），
  // 而 Jackson 读整个 `ProcessRequest` 比它更早 —— 所以形状错永远赢：
  //
  // | 提交 | JVM |
  // | --- | --- |
  // | `{"id":"abc","processDescription":"  "}` | 400 body shape（**不是**「描述不能为空」） |
  // | `{"id":1,"processDescription":"  ","processor":{}}` | 400 body shape（**不是**「描述不能为空」） |
  // | `{"id":1,"processDescription":{},"processor":{}}` | 400 body shape |
  // | `{"id":1,"processDescription":"  ","processor":{"id":1}}` | 400 `处理描述不能为空` ← 形状都对才轮到业务 |
  // | `{"id":1,"processDescription":"  "}` | 400 `处理描述不能为空` |
  //
  // 最后两行是本函数**唯一**必须照抄的先后：`processor` 的形状错要赢过描述的
  // 业务错。所以形状与业务必须分成两拨，且 `processor` 属于**形状**那一拨。
  //
  // 三个形状函数之间的相对顺序不可见（同一句文案）：
  const id = requireBodyLong(body, 'id')
  const rawDescription = processDescriptionRaw(body)
  const processor = operationBodyObject(body, 'processor')
  // ② 业务校验（JVM：`trim().takeIf(isNotEmpty) ?: throw` → 长度 → `findAlarm`）。
  const description = trimmedDescriptionOf(rawDescription)
  const processorId = processor === undefined
    ? actorId
    : requireBodyLong(processor, 'id')
  // ③ 业务校验（JVM 的 `findAlarm` → 「不存在」→ 「已处理」）。
  const tenantId = visitTenantIdOf(context)
  const row = await findAlarm(db, id, tenantId)
  if (row === null) {
    throw businessError(IOT_FAULT_ALARM_NOT_EXISTS, 'IoT 故障告警不存在')
  }
  if (row.processStatus === PROCESSED) {
    throw businessError(IOT_FAULT_ALARM_PROCESSED, 'IoT 故障告警已处理')
  }
  // 请求体显式指定负责人时，目标用户必须属于当前访问租户。读侧为对齐 JVM
  // 仍会展开历史跨租户负责人；若写侧不拦，请求即可先用别租户用户 id 落库，
  // 再从同一条响应里读回对方资料。未显式提交 processor 时不改原“当前用户”语义。
  if (processor !== undefined && tenantId !== null) {
    const users = await db
      .selects<{ readonly id: unknown; readonly tenantId: unknown }>('SystemUser', ['id', 'tenantId'])
      .whereIn('id', [processorId])
    const processorTenant = users[0]?.tenantId
    if (
      processorTenant === null
      || processorTenant === undefined
      || String(processorTenant) !== String(tenantId)
    ) {
      throw platformError('validation', '关联的负责人不存在或不可用')
    }
  }
  const now = currentTimestamp()
  // 读侧已按租户过滤，写侧也必须带同一守卫：查询与更新之间不能仅凭全局唯一 id
  // 扩大作用范围，后续复用该操作时也不会留下跨租户写窗口。
  const updateWhere = tenantId === null
    ? { id }
    : { id, tenantId: String(tenantId) }
  await db
    .updates(ALARM)
    .where(updateWhere)
    .set({
      processStatus: PROCESSED,
      processDescription: description,
      processorId,
      processTime: now,
      updater: actorId,
      updateTime: now,
    })
  return true
}

/**
 * `GET /iot/fault-alarm/statistics`。
 *
 * 四次 `count` 各自一发语句（JVM 也是四次 `createQuery().select(count)`）。合成
 * 一条 `group by` 会快，但它需要把「`process_status IS NULL` 的行排除在三个分项之外、
 * 却计入 total」这件事写成 `filter (where …)`，而那是 PG 专有语法。
 */
export const faultAlarmStatistics: ContractOperationHandler = async (
  db: ContractOperationDb,
  context: HttpContext,
  _body: Readonly<Record<string, unknown>>,
) => {
  // 匿名时 `visitTenant` 也拿不到租户，但 JVM 这条端点是 `authenticated: true` ——
  // 401 必须发生在这里，不能靠「租户为 null → 查全表」兜住。
  operationActorIdOf(context)
  const tenantId = visitTenantIdOf(context)
  const total = await countOf(db, tenantId, null)
  const pending = await countOf(db, tenantId, 'PENDING')
  const processing = await countOf(db, tenantId, 'PROCESSING')
  const processed = await countOf(db, tenantId, PROCESSED)
  // 键序按字母序（Jackson `SORT_PROPERTIES_ALPHABETICALLY`），值是十进制字符串。
  const view: FaultAlarmStatisticsView = {
    pendingCount: String(pending),
    processedCount: String(processed),
    processingCount: String(processing),
    totalCount: String(total),
  }
  return view
}

/**
 * `processDescription` 的**形状**阶段：反序列化能读到什么。
 *
 * 与 `operationBodyText()` 的差别只有一条：那个把「非字符串」当成缺席，而这里
 * **标量要转文本**（Jackson 的 `String` 反序列化收数字与布尔），容器才 400。
 *
 * 必须与 {@link trimmedDescriptionOf} 分开，因为两者在 JVM 上是**两个阶段**：
 * 这一条在 Jackson 里（早于一切业务），那一条在 `AlarmServiceImpl` 的第一句。
 * 合在一起会让 `{"processDescription":"  ","processor":{}}` 从 body shape 400
 * 变成「处理描述不能为空」—— 而 `processor` 的形状错本应赢（实测）。
 *
 * **不做 trim、不判空、不判长度**：那些全是业务。
 */
function processDescriptionRaw(body: Readonly<Record<string, unknown>>): string {
  const raw = body['processDescription']
  if (typeof raw === 'string') return raw
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw)
  throw bodyShapeError()
}

/**
 * `processDescription` 的**业务**阶段：`trim().takeIf(isNotEmpty)` + 长度上限。
 *
 * 两条文案逐字取自 `AlarmServiceImpl.process`：
 * `ValidationException("处理描述不能为空")` / `("处理描述长度不能超过 1000 个字符")`。
 */
function trimmedDescriptionOf(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length === 0) throw platformError('validation', '处理描述不能为空')
  if (trimmed.length > MAX_PROCESS_DESCRIPTION_LENGTH) {
    throw platformError('validation', '处理描述长度不能超过 1000 个字符')
  }
  return trimmed
}

/** 读一条告警行（只要 `processStatus`，判据见文件头）。 */
async function findAlarm(
  db: Pick<ContractOperationDb, 'pages'>,
  id: string,
  tenantId: string | null,
): Promise<{ readonly processStatus: unknown } | null> {
  const filters: TableFilter[] = [
    { kind: 'equals', property: 'id', value: id },
    { kind: 'notEquals', property: 'deleted', value: 1 },
  ]
  if (tenantId !== null) {
    filters.push({ kind: 'equals', property: 'tenantId', value: String(tenantId) })
  }
  const page = await db.pages<{ readonly processStatus: unknown }>(ALARM).page({
    properties: ['processStatus'],
    filters,
    limit: 1,
  })
  return page.rows[0] ?? null
}

/** 一次计数：`deleted <> 1` + 租户，`status` 为 `null` 时不带状态条件。 */
async function countOf(
  db: Pick<ContractOperationDb, 'pages'>,
  tenantId: string | null,
  status: string | null,
): Promise<string> {
  const filters: TableFilter[] = [{ kind: 'notEquals', property: 'deleted', value: 1 }]
  if (tenantId !== null) {
    filters.push({ kind: 'equals', property: 'tenantId', value: String(tenantId) })
  }
  if (status !== null) {
    filters.push({ kind: 'equals', property: 'processStatus', value: status })
  }
  // `total` 是 `cast(count(*) as text)` 的产物 —— 已经是十进制字符串，不再转 `Number()`
  // （越过 2^53 会舍入，而响应里本来就要字符串）。
  const page = await db.pages(ALARM).page({ properties: ['id'], filters, limit: 1 })
  return page.total
}
