/**
 * `/iot/alarm-lifecycle` 的旧协议路由。
 *
 * JVM 基线：`AlarmLifecycleController` 的 `/detail` `/acknowledge` `/recover`。
 *
 * ## `/iot/fault-alarm/page` **不在这里**
 *
 * 它曾经在这里（`AlarmRepository.page()`），2026-12-03 交回
 * `system-contract-crud` 的契约内核。原因是手写版有三处与 JVM 不符，而契约内核
 * 三处都对 —— 逐条实测（同库 `wt_imp_jvm`，48099 JVM ↔ 48200 TS）：
 *
 * | 口径 | 手写版（已删） | JVM | 契约内核 |
 * | --- | --- | --- | --- |
 * | `pageSize` 上限 | `min(max(n,1), 100)` | 无上限，`101` 就回 101 行 | 无上限 ✓ |
 * | `pageSize=-1`/`0` | 钳成 1 行 | 回全量（194 行） | 回全量 ✓ |
 * | 逻辑删除 | `deleted = 0` | `deleted <> 1` | `deleted <> 1` ✓ |
 * | 租户 | **没有这一条** | `tenant_id = <访问租户>` | 同 ✓ |
 * | `device.categories` / `categoryIds` | 摘不出来 | 两个键都在 | 都在 ✓ |
 *
 * 手写版那四条缺陷里「租户」那条是越权读。所以这一条端点不再手写，
 * 由 `contract-spec.ts` 的 `HANDLED_ELSEWHERE` 放行给通用 CRUD。
 *
 * 另外两条**仍然**由契约内核注册，也不在本文件：
 * `POST /iot/fault-alarm/process` 与 `GET /iot/fault-alarm/statistics`
 * （`CONTRACT:iotFaultAlarmOperation`，实现在 `service/fault-alarm-operation.ts`）。
 * `/iot/fault-alarm/report/**` 四族由本类的 {@link FaultAlarmController} 实现
 * （记录、尖峰统计、按位号统计、画面图元定位）。SCADA 查询计划器
 * `query-guide.mjs` 会生成 `/report/records`，所以「前端无调用」的旧注释已失效。
 *
 * `routeAppsOf` 按 routeKey 认领，同 key 不能有两个类。
 */
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ApiController, defineRouteApp, receiveJsonBody, type RouteApp } from '@zjarlin/platform-http/backend'
import {
  legacyIdentifier,
  legacyOptionalInt,
  legacyOptionalLong,
  legacySingleParameter,
  requireLegacyPrincipal,
  type LegacyRouteDetail,
} from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { AlarmRepository } from '../service/alarm-repository.ts'
import {
  AlarmReportService,
  type AlarmRecordOptions,
  type AlarmReportQuery,
  type AlarmSortField,
  type AlarmStatisticsOptions,
} from '../service/alarm-report-service.ts'

const FAULT_ROUTE_KEY = '/iot/fault-alarm'
const LIFECYCLE_ROUTE_KEY = '/iot/alarm-lifecycle'
const ALARM_TAG = '告警中心'
const REPORT_TAG = '告警报表'

/** 报表窗口缺省值：`to = now`、`from = to - 24h`（Kotlin `minusSeconds(86400)`）。 */
const DEFAULT_WINDOW_MILLIS = 24 * 60 * 60 * 1000
/** 统计桶宽缺省值（Kotlin `bucketMillis ?: 3_600_000`）。 */
const DEFAULT_BUCKET_MILLIS = 60 * 60 * 1000
/** 超出安全整数时交给服务层报桶宽越界。 */
const MAX_SAFE_BUCKET_MILLIS = 24 * 60 * 60 * 1000 + 1

const DOCS = {
  records: { summary: '查询告警上报记录', tags: [REPORT_TAG] },
  target: { summary: '查询告警上报画面图元', tags: [REPORT_TAG] },
  reportStatistics: { summary: '查询告警统计', tags: [REPORT_TAG] },
  reportStatisticsByMetric: { summary: '按位号统计告警', tags: [REPORT_TAG] },
  detail: { summary: '查询告警详情', tags: [ALARM_TAG] },
  acknowledge: { summary: '确认告警', tags: [ALARM_TAG] },
  recover: { summary: '恢复告警', tags: [ALARM_TAG] },
} as const satisfies Record<string, LegacyRouteDetail>

/**
 * `/iot/fault-alarm`：报表四族。
 *
 * `/page` 已交回 `system-contract-crud`（理由见文件头），`/process` 与
 * `/statistics` 归 `CONTRACT:iotFaultAlarmOperation`。所以这里只剩 JVM
 * `AlarmRecordController` / `AlarmReportController` 的四条读端点。
 */
@Single(ApiController)
export class FaultAlarmController extends ApiController {
  readonly routeKey = FAULT_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AlarmReportService) private readonly reports: AlarmReportService) {
    super()
    this.routeApp = defineRouteApp<HttpContext>(this.routeKey, (app) =>
      app
        .get('/report/records', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.reports.records(recordsOf(request, context))
        }, { detail: DOCS.records })
        .get('/report/target', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const query = new URL(request.url).searchParams
          return this.reports.targets(requiredText(legacySingleParameter(query, 'metricCode'), 'metricCode'), context)
        }, { detail: DOCS.target })
        .get('/report/statistics', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.reports.summary(statisticsOf(request, context))
        }, { detail: DOCS.reportStatistics })
        .get('/report/statistics/by-metric', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.reports.byMetric(statisticsOf(request, context))
        }, { detail: DOCS.reportStatisticsByMetric }),
    )
  }
}

@Single(ApiController)
export class AlarmLifecycleController extends ApiController {
  readonly routeKey = LIFECYCLE_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AlarmRepository) private readonly store: AlarmRepository) {
    super()
    this.routeApp = defineRouteApp<HttpContext>(this.routeKey, (app) =>
      app
        .get('/detail', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.detail(idOf(request, 'alarmId'), tenantOf(context))
        }, { detail: DOCS.detail })
        .post('/acknowledge', ({ context, rawBody, request }) => {
          const principal = requireLegacyPrincipal(context)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type')) as { readonly alarmId?: unknown }
          return this.store.acknowledge(bodyOf(body), String(principal.userId), tenantOf(context))
        }, { detail: DOCS.acknowledge })
        .post('/recover', ({ context, rawBody, request }) => {
          const principal = requireLegacyPrincipal(context)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type')) as { readonly alarmId?: unknown }
          return this.store.recover(bodyOf(body), String(principal.userId), tenantOf(context))
        }, { detail: DOCS.recover }),
    )
  }
}

/** `records`：时间窗 + 分页 + 排序 + 公共筛选。 */
function recordsOf(request: Request, context: HttpContext): AlarmRecordOptions {
  const query = new URL(request.url).searchParams
  const window = windowOf(query)
  const pageNo = legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? 1
  const pageSize = legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? 20
  const sortField = sortFieldOf(legacySingleParameter(query, 'sort'))
  // Kotlin `order.trim().equals("asc", ignoreCase = true)` 才升序，其余一律降序。
  const descending = (legacySingleParameter(query, 'order') ?? '').trim().toLowerCase() !== 'asc'
  return {
    ...filterOf(query, context),
    ...window,
    pageNo,
    pageSize,
    ...(sortField === undefined ? {} : { sortField }),
    descending,
  }
}

/** 统计两族：时间窗 + 桶宽 + 公共筛选。 */
function statisticsOf(request: Request, context: HttpContext): AlarmStatisticsOptions {
  const query = new URL(request.url).searchParams
  const window = windowOf(query)
  const bucketMillis = optionalBucketMillis(query)
  return { ...filterOf(query, context), ...window, bucketMillis }
}

/**
 * `from` / `to`：Kotlin 用 `Instant.parse`，缺省 `to = now`、`from = to - 24h`。
 *
 * 解析失败在 JVM 上是 `DateTimeParseException`，不属于 `StatusPages` 的任何语义
 * 分支，因此走 `Throwable` → 500 信封。这里不复刻具体异常文本，只抛普通 `Error`，
 * 让旧协议适配器按未知异常归一成 `服务器内部错误`。提前卡 ISO 时刻形状（必须带
 * `Z` 或偏移）是为了拒绝 `Date.parse` 会接受、而 `Instant.parse` 不接受的无时区日期。
 */
function windowOf(query: URLSearchParams): { readonly fromMillis: number; readonly toMillis: number } {
  const toText = legacySingleParameter(query, 'to')
  const toMillis = toText === null ? Date.now() : parseInstantMillis(toText)
  const fromText = legacySingleParameter(query, 'from')
  const fromMillis = fromText === null ? toMillis - DEFAULT_WINDOW_MILLIS : parseInstantMillis(fromText)
  return { fromMillis, toMillis }
}

function parseInstantMillis(text: string): number {
  const millis = instantMillisOrNull(text)
  if (millis === null) {
    throw new Error('Instant.parse 失败')
  }
  return millis
}

/**
 * `Instant.parse` 的窄口径：按 JDK 21（Temurin 21.0.10）的
 * `DateTimeFormatter.ISO_INSTANT` 实测，只接受下面这一种形状。
 *
 * 与 `Date.parse` 的差异都来自 JDK 的 `SignStyle.EXCEEDS_PAD` 与 LeapSecond：
 *
 * - 年份不带符号时必须恰好 4 位；`+` 只在超过 4 位时允许；`-` 至少 4 位；
 * - 偏移只接受 `+HH:MM` 或 `+HH:MM:SS`，`+08` / `+0800` 都拒绝，上限 18:00；
 * - `T` / `Z` 大小写不敏感，但日期与时间之间不能有空格；
 * - `24:00:00` 进位到次日零点，允许 `.000` 小数，非零小数拒绝；
 * - `:60` 只在 `23:59:60` 这一种闰秒位置接受，其余 `:60` 一律拒绝；
 * - 小数点后可以没有数字（`.Z` 合法），最多 9 位数字。
 *
 * `Date.parse('2026-11-30')` 会成功（按 UTC 零点），而 `Instant.parse`
 * 对无时区的日期抛错，所以不能直接透传。
 */
function instantMillisOrNull(text: string): number | null {
  const matched = /^([+-]?\d+)-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d{0,9}))?(?:([Zz])|([+-]\d{2}:\d{2}(?::\d{2})?))$/.exec(text)
  if (matched === null) return null
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, fraction = '', zulu, offset] = matched
  if (yearText === undefined || monthText === undefined || dayText === undefined
    || hourText === undefined || minuteText === undefined || secondText === undefined) return null
  if (!validYearText(yearText)) return null
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const hour = Number(hourText)
  const minute = Number(minuteText)
  const second = Number(secondText)
  if (!validDatePart(year, month, day)) return null
  if (minute > 59 || second > 60) return null
  // JDK 只在 23:59:60 接受闰秒；其余分钟的 :60 是 DateTimeParseException。
  if (second === 60 && (hour !== 23 || minute !== 59)) return null
  if (hour > 24 || (hour === 24 && (minute !== 0 || second !== 0 || /[1-9]/.test(fraction)))) return null
  const zoneText = zulu === undefined ? offset : 'Z'
  if (zoneText === undefined) return null
  const offsetSeconds = offsetSecondsOf(zoneText)
  if (offsetSeconds === null) return null
  const baseMillis = utcMillisOf(year, month, day, hour, minute, Math.min(second, 59))
  if (!Number.isFinite(baseMillis)) return null
  const millis = baseMillis + Number((fraction + '000').slice(0, 3)) - offsetSeconds * 1000
  return Number.isFinite(millis) ? millis : null
}

/**
 * 年份文本的位数与符号判据（`DateTimeFormatter` 的 `SignStyle.EXCEEDS_PAD`）。
 *
 * 实测：`9999` 合法、`10000` 非法；`+9999` 非法、`+10000` 合法；
 * `-999` 非法、`-0999` / `-1000` / `-99999` 合法。
 */
function validYearText(yearText: string): boolean {
  const sign = yearText[0]
  if (sign === '+') return yearText.length - 1 > 4
  if (sign === '-') return yearText.length - 1 >= 4
  return yearText.length === 4
}

/** `year + month + day` 的日历判据；`24:00` 由调用方单独处理。 */
function validDatePart(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = month === 2
    ? (leap ? 29 : 28)
    : (month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31)
  return day <= days
}

/**
 * `+HH:MM` / `+HH:MM:SS` → 偏移秒数。
 *
 * JDK 只接受 00:00 至 18:00（含），且小时与分钟都必须是两位。`18:00:01`
 * 也必须拒绝；`+18:00:00` 合法。
 */
function offsetSecondsOf(zone: string): number | null {
  if (zone === 'Z') return 0
  const matched = /^([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(zone)
  if (matched === null) return null
  const [, sign, hoursText, minutesText, secondsText = '00'] = matched
  if (sign === undefined || hoursText === undefined || minutesText === undefined) return null
  const hours = Number(hoursText)
  const minutes = Number(minutesText)
  const seconds = Number(secondsText)
  if (minutes > 59 || seconds > 59) return null
  const total = hours * 3600 + minutes * 60 + seconds
  if (total > 18 * 3600) return null
  return sign === '-' ? -total : total
}

/** 年月日时分秒 → UTC 毫秒，`24:00:00` 进位到次日零点。 */
function utcMillisOf(year: number, month: number, day: number, hour: number, minute: number, second: number): number {
  const date = new Date(0)
  // `Date.UTC` 的 0..99 年会被当年份 1900..1999，先绕开这个特例。
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(hour, minute, second, 0)
  return date.getTime()
}

/**
 * `bucketMillis` 在 JVM 上是 `Long?`：越 int32、但在 int64 内是合法值，
 * 由服务层报「统计桶宽须在 1 分钟至 24 小时之间」，不是参数格式错误。
 */
function optionalBucketMillis(query: URLSearchParams): number {
  const text = legacyOptionalLong(legacySingleParameter(query, 'bucketMillis'), 'bucketMillis')
  if (text === null) return DEFAULT_BUCKET_MILLIS
  const value = BigInt(text)
  if (value < 0n) return -1
  if (value > BigInt(MAX_SAFE_BUCKET_MILLIS)) return MAX_SAFE_BUCKET_MILLIS
  return Number(value)
}

/**
 * 非空委托的文本参数（`val metricCode: String by call.queryParameters`）。
 *
 * 缺键是 400 `请求参数 metricCode 不能为空`；显式空串是合法值，服务层回空数组。
 */
function requiredText(value: string | null, parameter: string): string {
  if (value === null) {
    throw platformError('validation', `请求参数 ${parameter} 不能为空`)
  }
  return value
}

/** 公共筛选；`level` / `type` 是逗号分隔、trim 后去空。 */
function filterOf(
  query: URLSearchParams,
  context: HttpContext,
): Omit<AlarmReportQuery, 'fromMillis' | 'toMillis'> {
  return {
    deviceId: legacyOptionalLong(legacySingleParameter(query, 'deviceId'), 'deviceId'),
    levels: csvOf(legacySingleParameter(query, 'level')),
    types: csvOf(legacySingleParameter(query, 'type')),
    metric: legacySingleParameter(query, 'metric'),
    categoryId: legacyOptionalLong(legacySingleParameter(query, 'categoryId'), 'categoryId'),
    tenantId: tenantOf(context),
  }
}

function csvOf(text: string | null): readonly string[] {
  return (text ?? '').split(',').map((value) => value.trim()).filter((value) => value.length > 0)
}

/**
 * `sort` 白名单：名字大小写不敏感；不认识的值回到 `ALARM_TIME`（Kotlin
 * `entries.firstOrNull { it.name.equals(sort?.trim(), ignoreCase = true) }`）。
 */
function sortFieldOf(text: string | null): AlarmSortField | undefined {
  const normalized = (text ?? '').trim().toUpperCase()
  if (normalized === 'LEVEL' || normalized === 'METRIC' || normalized === 'PROCESS_STATUS') {
    return normalized
  }
  return normalized === 'ALARM_TIME' ? 'ALARM_TIME' : undefined
}

function idOf(request: Request, name: string): string {
  return legacyIdentifier(legacySingleParameter(new URL(request.url).searchParams, name), name)
}

function bodyOf(body: { readonly alarmId?: unknown }): string {
  return legacyIdentifier(body.alarmId === undefined || body.alarmId === null ? null : String(body.alarmId), 'alarmId')
}

/**
 * 本次请求实际访问的租户号。`HttpContext` 上没有 `tenantId` 字段，统一用
 * `visitTenantIdOf()`（全仓唯一口径）从 `visitTenantId` / `principal.tenantId` 取。
 */
function tenantOf(context: HttpContext): string | null {
  const tenant = visitTenantIdOf(context)
  return tenant === null || tenant === undefined ? null : String(tenant)
}

