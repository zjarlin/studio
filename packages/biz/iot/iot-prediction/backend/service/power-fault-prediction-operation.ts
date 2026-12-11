/**
 * `CONTRACT:powerFaultPredictionApplication` 的两条状态流转操作。
 *
 * 判据来自冻结的 Kotlin `PowerFaultPredictionApplicationServiceImpl` 与
 * `PowerFaultPredictionModels.kt`：
 *
 * | 操作 | 起点状态 | 终点状态 | 额外写入 |
 * | --- | --- | --- | --- |
 * | `startProcessing` | `"0"`（未处理） | `"1"`（处理中） | `processor_id`、`updater`、`update_time` |
 * | `process` | `"1"`（处理中） | `"2"`（已处理） | trim 后的描述、`processor_id`、`process_time`、`updater`、`update_time` |
 *
 * 两条操作的校验顺序不能交换：`processDescription` 的业务判空早于查行，查行早于
 * 状态校验，状态校验早于当前用户校验。匿名请求只要在更早的一步已经失败，就必须
 * 返回那一步的错误，而不是统一的 403。
 *
 * `processDescription` 在契约 DTO 里只声明了 `notBlank`，没有长度上限。这里不能
 * 照搬 `iot-alert` 的 1000 字符限制：冻结实现没有这条判据。
 */
import type { TableFilter } from '@zjarlin/tgm-ext/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  businessError,
  currentTimestamp,
  requireBodyLong,
  type ContractOperationDb,
  type ContractOperationHandler,
} from '@zjarlin/system-api/backend'
import {
  POWER_FAULT_PREDICTION_RECORD,
} from '../model/power-fault-prediction-model.ts'

/** Kotlin `POWER_FAULT_PREDICTION_NOT_FOUND`。 */
const POWER_FAULT_PREDICTION_NOT_FOUND = 1_052_015_000

/** `powerFaultPredictionProcessStatus` 的三个字典值。 */
const PENDING = '0'
const PROCESSING = '1'
const PROCESSED = '2'

/** 请求体形状错误，与平台其他 JSON 契约操作共用同一句文案。 */
const BODY_SHAPE_ERROR = '请求体缺失、格式错误或 Content-Type 不受支持'

/** 当前登录用户缺失时的 403 文案，逐字取自冻结 Kotlin 实现。 */
const MISSING_USER_MESSAGE = '未获取到当前登录用户'

/** 请求体形状错误。 */
function bodyShapeError(): Error {
  return platformError('validation', BODY_SHAPE_ERROR)
}

/**
 * `processDescription` 的 Jackson 兼容读取。
 *
 * DTO 字段声明成 `String`，Jackson 的字符串反序列化会接受数字与布尔并走
 * `String.valueOf`；对象与数组则在反序列化阶段就失败。`undefined` / `null`
 * 在这里按空串交给业务判空，因此缺字段最终得到的是 `处理描述不能为空`，
 * 与 `notBlank` 的冻结文案一致。
 */
function processDescriptionRaw(body: Readonly<Record<string, unknown>>): string {
  const raw = body['processDescription']
  if (raw === undefined || raw === null) {
    return ''
  }
  if (typeof raw === 'string') {
    return raw
  }
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return String(raw)
  }
  throw bodyShapeError()
}

/** `validate().processDescription.trim()` 的业务部分；不做长度上限。 */
function trimmedDescriptionOf(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    throw platformError('validation', '处理描述不能为空')
  }
  return trimmed
}

/**
 * 状态不满足流转要求时的 400。
 *
 * 三句固定文案与一个兜底文案逐字照抄冻结 Kotlin。空串不是 `null`，因此会落到
 * 兜底分支并保留为 `当前状态：；请先校正故障预警处理状态`。
 */
function statusErrorOf(status: unknown): Error {
  if (status === PENDING) {
    return platformError('validation', '当前状态：未处理；下一步：调用开始处理接口')
  }
  if (status === PROCESSING) {
    return platformError('validation', '当前状态：处理中；下一步：调用完成处理接口')
  }
  if (status === PROCESSED) {
    return platformError('validation', '当前状态：已处理；无需重复处理')
  }
  const display = status === null || status === undefined ? '未知' : String(status)
  return platformError('validation', `当前状态：${display}；请先校正故障预警处理状态`)
}

/** 开始处理只接受未处理状态。 */
function requireStartStatus(status: unknown): void {
  if (status !== PENDING) {
    throw statusErrorOf(status)
  }
}

/** 完成处理只接受处理中状态。 */
function requireCompletionStatus(status: unknown): void {
  if (status !== PROCESSING) {
    throw statusErrorOf(status)
  }
}

/**
 * 当前操作人。
 *
 * 不能使用 `operationActorIdOf()`：它在未登录时抛 `未登录或令牌已失效`，而冻结
 * 实现要求 403 `未获取到当前登录用户`。这里只判 `userId` 是否存在；用户编号按
 * 十进制字符串写入 bigint 列，避免 19 位编号经过 `Number` 后丢精度。
 */
function currentActorIdOf(context: HttpContext): string {
  const userId = context.principal?.userId
  if (userId === null || userId === undefined) {
    throw platformError('authorization', MISSING_USER_MESSAGE)
  }
  return String(userId)
}

/**
 * 查一条未逻辑删除的故障预警。
 *
 * `deleted <> 1` 对应 `BaseDeleted` 的逻辑删除条件，不能写成 `deleted = 0`：
 * 真实数据里存在 `deleted = 2/3` 的可见行。`tenant_id` 为 `null` 时按规定
 * 不加租户条件，与 Kotlin 的 `visitTenantId?.let { ... }` 一致。
 */
async function findPrediction(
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
  const page = await db
    .pages<{ readonly processStatus: unknown }>(POWER_FAULT_PREDICTION_RECORD)
    .page({
      properties: ['processStatus'],
      filters,
      limit: 1,
    })
  return page.rows[0] ?? null
}

/** 更新定位条件：主键必带，有租户上下文时再带租户。 */
function updateTargetOf(id: string, tenantId: string | null): Readonly<Record<string, string>> {
  if (tenantId === null) {
    return { id }
  }
  return { id, tenantId: String(tenantId) }
}

/**
 * `PUT /ai/power/fault-prediction/start-processing` 的内核。
 *
 * 契约把 `id` 声明在 query 且没有请求体；本内核按「宿主已经把 query 合入 body」
 * 的形状读取 `id`。当前 `ContractOperationController` 对 PUT 只透传请求体，
 * 所以真实 HTTP 路由还需要宿主侧接线，内核本身已按冻结服务语义实现。
 */
export const startPowerFaultPrediction: ContractOperationHandler = async (
  db: ContractOperationDb,
  context: HttpContext,
  body: Readonly<Record<string, unknown>>,
) => {
  const id = requireBodyLong(body, 'id')
  const tenantId = visitTenantIdOf(context)
  const prediction = await findPrediction(db, id, tenantId)
  if (prediction === null) {
    throw businessError(POWER_FAULT_PREDICTION_NOT_FOUND, '故障预警不存在')
  }
  requireStartStatus(prediction.processStatus)
  const actorId = currentActorIdOf(context)
  const now = currentTimestamp()
  await db
    .updates(POWER_FAULT_PREDICTION_RECORD)
    .where(updateTargetOf(id, tenantId))
    .set({
      processStatus: PROCESSING,
      processorId: actorId,
      updater: actorId,
      updateTime: now,
    })
  return true
}

/**
 * `PUT /ai/power/fault-prediction/process` 的内核。
 *
 * 顺序与冻结实现一致：先读并校验描述，再查行、校验状态、校验用户，最后更新。
 * 描述已由 DTO 的 `notBlank` 判过，这里只做 `trim` 后再次判空，不增加长度限制。
 */
export const processPowerFaultPrediction: ContractOperationHandler = async (
  db: ContractOperationDb,
  context: HttpContext,
  body: Readonly<Record<string, unknown>>,
) => {
  const id = requireBodyLong(body, 'id')
  const description = trimmedDescriptionOf(processDescriptionRaw(body))
  const tenantId = visitTenantIdOf(context)
  const prediction = await findPrediction(db, id, tenantId)
  if (prediction === null) {
    throw businessError(POWER_FAULT_PREDICTION_NOT_FOUND, '故障预警不存在')
  }
  requireCompletionStatus(prediction.processStatus)
  const actorId = currentActorIdOf(context)
  const now = currentTimestamp()
  await db
    .updates(POWER_FAULT_PREDICTION_RECORD)
    .where(updateTargetOf(id, tenantId))
    .set({
      processStatus: PROCESSED,
      processDescription: description,
      processorId: actorId,
      processTime: now,
      updater: actorId,
      updateTime: now,
    })
  return true
}
