/**
 * `/system/operate-log/page-list` 与 `/system/login-log/page-list` 的**手写分页**。
 *
 * 这两个端点不是 `CrudController` 的通用实现 —— 它们是 Kotlin
 * `LoggerPageQueriesImpl` 那两条手写查询（`LoggerPageQueries.kt`），语义与 `/page`
 * 差三处：
 *
 * | | `/page` | `/page-list` |
 * | --- | --- | --- |
 * | 行形状 | 契约全量投影 | 手写的 8 / 5 个键 |
 * | 时间精度 | `yyyy-MM-dd HH:mm:ss` | **`yyyy-MM-dd HH:mm`**（`LOGGER_MINUTE_FORMATTER`） |
 * | 结果翻译 | 无 | 登录结果过字典 `system_login_result`，查不到回原文 |
 *
 * **只有这两个模型有 `page-list`**：`infra/api-access-log/page-list` 与
 * `infra/api-error-log/page-list` 在 JVM 上是 **404**（`/root/wt-probe/logger/p4.py`
 * 逐格实测），因为 `ApiAccessLogController` / `ApiErrorLogController` 一个端点都没覆盖。
 *
 * ## 参数
 *
 * `pageNo ?: 1`、`pageSize ?: 10`；条件 = **除 `pageNo` / `pageSize` 之外的全部查询参数**
 * （`loggerQueryConditions()` 的 `associate`，重复键后覆盖前 → 取第一个）。
 * 与 `/page` 的区别是这里**没有** `legacySingleParameter` 那套「重复即 400」的判据：
 * 参数解析走 `val pageNo: Int? by request.queryParameters`，非法值仍是 400。
 *
 * ## `operateTime` / `operator` 的取法（照抄 `LoggerPageQueries.kt`）
 *
 * ```kotlin
 * private fun OperateLog.operator(extra) = when (extra?.operationType) {
 *     "create" -> creator?.id ?: userId
 *     "update" -> updater?.id ?: userId
 *     else -> userId ?: creator?.id ?: updater?.id
 * }
 * private fun OperateLog.operateTime(extra) = when (extra?.operationType) {
 *     "update" -> updateTime ?: createTime
 *     else -> createTime
 * }
 * ```
 *
 * ## 一处**不肯照抄**的 JVM 缺陷：`extra` 解析失败时整页 500
 *
 * `toPageRow()` 里 `parsedExtra` 为 `null`（`extra` 是 NULL 或不是合法 JSON）时，
 * `operator()` 仍然会走到 `updater?.id` —— 而 `updater` **不在** `fetchPaths` 里，
 * Jimmer 直接抛 `UnloadedException`，于是**整页 500**，而不是这一行给个空值。
 *
 * 实测（`/root/wt-probe/logger/p6.py`，同一份数据）：
 *
 * ```
 * page-list?pageNo=1&pageSize=1                → 500 UnloadedException … .updater
 * page-list?pageNo=1&pageSize=1&action=delete  → 200（这一页每行都有 operationType）
 * page-list?pageNo=1&pageSize=1&action=NOSUCH  → 200（空页）
 * ```
 *
 * 也就是说「能不能打开分类日志页」取决于**当页数据里有没有 `userId` / `creator`
 * 全空且没有 `operationType` 的行**。这里按 Kotlin 的**意图**实现：三列都取到
 * （本仓读侧是全量投影，不存在「未加载」），取不到就是 `null`。台账记为「有意偏离：
 * JVM 缺陷，TS 不复制 500」。
 */
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { dateTimeText, optionalText } from '@zjarlin/system-api/backend'
import { intOf as intOfOf } from '@zjarlin/scalar-kit/shared'
import {
  DICT_DATA_MODEL,
  LOGIN_RESULT_DICT_TYPE,
  OPERATE_LOG_EXTRA_KEYS,
  type LoggerDbConnection,
} from '../contract.ts'
import type { OperateLogExtra } from '../model/operate-log-extra.ts'
import type { LoginLogPageRow } from '../model/login-log-model.ts'
import type { OperateLogPageRow } from '../model/operate-log-model.ts'
import { LoggerReadService, type LoggerConditions } from './logger-read.ts'

/** `LOGGER_MINUTE_FORMATTER`：`yyyy-MM-dd HH:mm`。 */
function minuteText(value: unknown): string {
  const text = dateTimeText(value)
  if (text === undefined) {
    return ''
  }
  // `dateTimeText()` 已经是 `yyyy-MM-dd HH:mm:ss`（定宽），截到分钟即可。
  return text.slice(0, 16)
}

/**
 * 两个模型的 `page-list`。
 *
 * `@Single` 以类自身为 token；依赖 {@link LoggerReadService}（分页矩阵、租户与
 * 逻辑删除判据只有那一份）。
 */
@Single()
export class LoggerPageService {
  constructor(
    @inject(LoggerReadService) private readonly read: LoggerReadService,
    @inject(GRM_DB) private readonly db: LoggerDbConnection,
  ) {}

  /** `GET /system/operate-log/page-list`。 */
  async findOperateLogPage(
    pageNo: number,
    pageSize: number,
    conditions: LoggerConditions,
    tenantId: string | null,
  ): Promise<{ readonly list: readonly OperateLogPageRow[]; readonly total: string }> {
    const page = await this.read.pageRows('operateLog', pageNo, pageSize, conditions, tenantId)
    return {
      list: page.rows.map((row) => {
        const extra = operateLogExtraOf(row.extra)
        return {
          id: String(row.id),
          operateTime: minuteText(operateTimeOf(row, extra)),
          operator: operatorOf(row, extra),
          subType: String(row.subType),
          type: String(row.type),
          action: String(row.action),
          extra,
          userIp: optionalText(row.userIp) ?? null,
        }
      }),
      total: page.total,
    }
  }

  /** `GET /system/login-log/page-list`。 */
  async findLoginLogPage(
    pageNo: number,
    pageSize: number,
    conditions: LoggerConditions,
    tenantId: string | null,
  ): Promise<{ readonly list: readonly LoginLogPageRow[]; readonly total: string }> {
    const page = await this.read.pageRows('loginLog', pageNo, pageSize, conditions, tenantId)
    const labels = await this.loginResultLabelsOf()
    return {
      list: page.rows.map((row) => {
        const result = String(intOf(row.result))
        return {
          id: String(row.id),
          username: optionalText(row.username) ?? null,
          loginTime: minuteText(row.createTime),
          // `log.userIp.orEmpty()`：空值补成**空串**（不是 `null`）。
          loginIp: optionalText(row.userIp) ?? '',
          // `resultLabels[log.result.toString()] ?: log.result.toString()`。
          result: labels.get(result) ?? result,
        }
      }),
      total: page.total,
    }
  }

  /** `system_login_result` 字典：`value → label`（查不到时调用方回原文）。 */
  private async loginResultLabelsOf(): Promise<ReadonlyMap<string, string>> {
    const rows = await this.db
      .queries<{ value: unknown; label: unknown }>(DICT_DATA_MODEL, ['value', 'label'])
      .list({
        filters: [
          { kind: 'equals', property: 'dictType', value: LOGIN_RESULT_DICT_TYPE },
          { kind: 'equals', property: 'deleted', value: 0 },
        ],
      })
    const labels = new Map<string, string>()
    for (const row of rows) {
      labels.set(String(row.value), String(row.label))
    }
    return labels
  }
}

/**
 * `extra` 那一列 → `OperateLogExtra | null`。
 *
 * 对应 Kotlin 的 `extra?.let { runCatching { objectMapper.readValue(...) }.getOrNull() }`：
 *
 * - 空值 → `null`；
 * - 不是合法 JSON、或解析出来不是对象 → `null`（`runCatching` 吞掉）；
 * - 解析成功 → **12 个键全在**，缺的用默认值补（`params` / `attributes` 是 `{}`，
 *   其余是 `null`）。实测：库里 `{"operationType":"delete"}` 时响应里仍有 12 个键。
 *
 * 未知键**不会**导致失败：Kotlin 的 `platformObjectMapper()` 关掉了
 * `FAIL_ON_UNKNOWN_PROPERTIES`（平台侧统一配置），而这里按白名单取，效果相同。
 */
export function operateLogExtraOf(value: unknown): OperateLogExtra | null {
  if (value === null || value === undefined) {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(String(value))
  } catch {
    return null
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null
  }
  const record = parsed as Record<string, unknown>
  const extra: Record<string, unknown> = {}
  for (const key of OPERATE_LOG_EXTRA_KEYS) {
    if (key === 'params' || key === 'attributes') {
      const map = record[key]
      extra[key] = map !== null && typeof map === 'object' && !Array.isArray(map) ? map : {}
      continue
    }
    if (key === 'sourceId') {
      // `Long` + `ToStringSerializer`：编号序列化成字符串，空值仍是 `null`。
      extra[key] = record[key] === null || record[key] === undefined ? null : String(record[key])
      continue
    }
    extra[key] = record[key] === undefined ? null : record[key]
  }
  return extra as unknown as OperateLogExtra
}

/** `LoggerPageQueries.kt` 的 `operateTime()`。 */
function operateTimeOf(
  row: { readonly createTime: unknown; readonly updateTime: unknown },
  extra: OperateLogExtra | null,
): unknown {
  return extra?.operationType === 'update' ? row.updateTime ?? row.createTime : row.createTime
}

/** `LoggerPageQueries.kt` 的 `operator()`：三列都取到，取不到就是 `null`。 */
function operatorOf(
  row: { readonly creator: unknown; readonly updater: unknown; readonly userId: unknown },
  extra: OperateLogExtra | null,
): string | null {
  const userId = optionalText(row.userId) ?? null
  const creator = optionalText(row.creator) ?? null
  const updater = optionalText(row.updater) ?? null
  switch (extra?.operationType) {
    case 'create':
      return creator ?? userId
    case 'update':
      return updater ?? userId
    default:
      return userId ?? creator ?? updater
  }
}

/**
 * `integer` 列 → 数字；读不到回 `0`。
 *
 * 判据（`toInt()` 语义，截断）在 `@zjarlin/scalar-kit` 的 `intOf`；`?? 0` 是本域的
 * 选择：这几列在契约里是 `required`，空值只可能是夹具缺陷，回 `0` 比 `NaN` 更好发现。
 */
function intOf(value: unknown): number {
  return intOfOf(value) ?? 0
}
