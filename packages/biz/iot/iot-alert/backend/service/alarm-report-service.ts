/**
 * 告警报表：记录查询、统计聚合与 SCADA 位号定位。
 *
 * 对应冻结 Kotlin `AlarmRecordQueries` / `AlarmStatisticsQueries` /
 * `AlarmTargetLocator`。三条查询共用同一套筛选口径：
 *
 * - `deleted = 0`（报表四族沿用冻结 Kotlin `AlarmRecordQueries` /
 *   `AlarmStatisticsQueries` 的判据；通用告警分页的 `deleted <> 1` 不适用于这里）；
 * - 访问租户存在时 `tenant_id = <访问租户>`，为空时不加条件（单租户部署）；
 * - 时间窗口为左闭右开，范围须大于零且不超过 31 天；
 * - 设备、级别、类型、点位关键字、设备分类都是**并集语义**，空值表示不过滤。
 *
 * ## 为什么走裸 SQL
 *
 * 记录查询是「多条件 + 白名单排序 + 计数 + 分页」，统计是「窗口裁剪 + 内存时间桶」，
 * 两者都超出 `queries()` 的谓词读端口能表达的形状。聚合特意留在 JS：Kotlin 也是
 * 一次读取后在内存聚合，这样时间桶的 UTC 毫秒与未恢复告警的窗口截断不依赖方言函数。
 *
 * ## 时间列
 *
 * `alarm_time` / `recover_time` 在 PG 与 SQLite 都是 `TIMESTAMP`，但两种方言的
 * 物理值形态不同：PG 的 `pg` 驱动会把无时区 `timestamp` 按进程本地时区解析成
 * `Date`，而冻结 Kotlin（JDBC + JVM UTC）按 UTC 墙钟解释；sql.js 的写入端可能存
 * 整数毫秒，也可能存文本（`d.nowExpr()` 在 SQLite 上就是毫秒整数）。因此窗口条件
 * 不在 JS 侧拼参数，记录查询用 PG `to_char` 输出 UTC 文本，统计查询用 SQL epoch
 * 折成整数毫秒——与 `TelemetryQueryService.epochMillisSql()` 同一条实测口径，
 * 结果不再依赖 TS 进程的 `TZ`。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import { ScadaAssetService } from '@zjarlin/scada-asset/backend'
import type { ScadaAssetView } from '@zjarlin/scada-asset/shared'
import type {
  AlarmMetricReportView,
  AlarmRecordPageView,
  AlarmRecordView,
  AlarmReportView,
  AlarmTargetView,
} from '../../shared/index.ts'
import { alertSql, type AlertSql } from '../sql.ts'

type ReportDbConnection = Pick<Db, 'connection' | 'query'>
type Row = Record<string, unknown>

/** 允许排序的字段白名单（Kotlin `AlarmSortField.column`）。 */
export type AlarmSortField = 'ALARM_TIME' | 'LEVEL' | 'METRIC' | 'PROCESS_STATUS'

const SORT_COLUMNS: Readonly<Record<AlarmSortField, string>> = {
  ALARM_TIME: 'alarm_time',
  LEVEL: 'alarm_level',
  METRIC: 'metric_code',
  PROCESS_STATUS: 'process_status',
}

/** 查询窗口上限（Kotlin `Duration.ofDays(31)`）。 */
const MAX_WINDOW_MILLIS = 31 * 24 * 60 * 60 * 1000

/** 统计桶宽下限与上限（Kotlin `60_000..Duration.ofDays(1).toMillis()`）。 */
const MIN_BUCKET_MILLIS = 60_000
const MAX_BUCKET_MILLIS = 24 * 60 * 60 * 1000

/** 分页上限（Kotlin `pageNo in 1..100000 && pageSize in 1..200`）。 */
const MAX_PAGE_NO = 100_000
const MAX_PAGE_SIZE = 200

/** 一条告警记录查询的全部选项。 */
export interface AlarmReportQuery {
  readonly fromMillis: number
  readonly toMillis: number
  readonly deviceId?: string | null
  readonly levels?: readonly string[]
  readonly types?: readonly string[]
  readonly metric?: string | null
  readonly categoryId?: string | null
  /** 本次访问租户；为 null 时（单租户部署）不追加租户条件。 */
  readonly tenantId?: string | null
}

/** 分页与排序选项；`records()` 专用。 */
export interface AlarmRecordOptions extends AlarmReportQuery {
  readonly pageNo: number
  readonly pageSize: number
  readonly sortField?: AlarmSortField
  readonly descending?: boolean
}

/** 统计选项；`summary()` / `byMetric()` 共用。 */
export interface AlarmStatisticsOptions extends AlarmReportQuery {
  readonly bucketMillis: number
}

/**
 * 告警报表服务。
 *
 * `target` 复用 `ScadaAssetService.state()`：它只读租户资产、加聚合锁并返回
 * `{ revision, assets }`，与 Kotlin `AlarmTargetLocator` 读的是同一份快照。
 */
@Single()
export class AlarmReportService {
  private readonly dialect: AlertSql

  constructor(
    @inject(GRM_DB) private readonly db: ReportDbConnection,
    @inject(ScadaAssetService) private readonly scada: ScadaAssetService,
  ) {
    this.dialect = alertSql(db)
  }

  /**
   * `GET /iot/fault-alarm/report/records`。
   *
   * 计数与分页是两条语句：Kotlin 也是一条 `count(*)` + 一条 `LIMIT/OFFSET`。
   * 排序字段只接受白名单，二级排序固定按 `id`，保证时间相同时的分页稳定。
   */
  async records(query: AlarmRecordOptions): Promise<AlarmRecordPageView> {
    const { fromMillis, toMillis } = checkedWindow(query.fromMillis, query.toMillis)
    if (!Number.isInteger(query.pageNo) || query.pageNo < 1 || query.pageNo > MAX_PAGE_NO) {
      throw platformError('validation', '分页参数无效')
    }
    if (!Number.isInteger(query.pageSize) || query.pageSize < 1 || query.pageSize > MAX_PAGE_SIZE) {
      throw platformError('validation', '分页参数无效')
    }
    const d = this.dialect
    const sortField = SORT_COLUMNS[query.sortField ?? 'ALARM_TIME']
    const descending = query.descending ?? true
    const direction = descending ? 'DESC' : 'ASC'
    // 用表名限定排序列：PG 的 `ORDER BY` 先匹配输出别名，而 `alarm_time` 现在是
    // `to_char(...)` 的别名，未限定会退化成文本排序。
    const orderBy = `iot_fault_alarm.${sortField} ${direction},iot_fault_alarm.id ${direction}`

    const countBinding = d.bindings()
    const countSql = this.filterSql(query, fromMillis, toMillis, true, countBinding)
    const countResult = await this.db.query<Row>(
      d.sql(`SELECT COUNT(*) AS total FROM iot_fault_alarm WHERE ${countSql}`),
      countBinding.bindings,
    )
    const total = countResult.rows[0]?.total === undefined ? '0' : String(countResult.rows[0].total)

    // 计数与分页共用同一份绑定值，但占位符必须重新编号：PG 的 $n 不能复用。
    const pageBinding = d.bindings()
    const pageWhere = this.filterSql(query, fromMillis, toMillis, true, pageBinding)
    const offset = (query.pageNo - 1) * query.pageSize
    const pageSql = d.sql(
      `SELECT ${d.idColumn('id', 'id')}, ${this.timestampText('alarm_time')}, `
      + `${this.timestampText('recover_time')}, metric_code, metric_name, `
      + `alarm_level, alarm_type, alarm_content, process_status, ${d.idColumn('device_id', 'device_id')} `
      + `FROM iot_fault_alarm WHERE ${pageWhere} ORDER BY ${orderBy} LIMIT ${pageBinding.add(query.pageSize)} OFFSET ${pageBinding.add(offset)}`,
    )
    const pageResult = await this.db.query<Row>(pageSql, pageBinding.bindings)
    return {
      list: pageResult.rows.map((row) => recordOf(row, d)),
      total,
    }
  }

  /**
   * `GET /iot/fault-alarm/report/statistics`。
   *
   * 总条数与累计时长来自同一次窗口读取；尖峰取条数最多的桶，条数相同时取
   * **更早**的桶（Kotlin `compareBy({ it.count }, { -it.bucketAt })`）。
   */
  async summary(query: AlarmStatisticsOptions): Promise<AlarmReportView> {
    const rows = await this.aggregate(query)
    const buckets = bucketize(rows, query.fromMillis, query.bucketMillis)
    const peak = peakOf(buckets)
    return {
      total: String(rows.length),
      durationMillis: rows.reduce((sum, row) => sum + BigInt(row.durationMillis), 0n).toString(),
      peakBucketAt: peak === null ? null : String(peak.bucketAt),
      peakCount: String(peak?.count ?? 0),
      buckets: buckets.map((bucket) => ({
        bucketAt: String(bucket.bucketAt),
        count: String(bucket.count),
      })),
    }
  }

  /**
   * `GET /iot/fault-alarm/report/statistics/by-metric`。
   *
   * 按位号分组，组内桶分布与尖峰各自计算；整个列表按累计时长倒序、位号升序。
   * 位号为空的行归入 `(未指定位号)`，与 Kotlin 的 `ifBlank` 一致。
   */
  async byMetric(query: AlarmStatisticsOptions): Promise<readonly AlarmMetricReportView[]> {
    const rows = await this.aggregate(query)
    const groups = new Map<string, AggregatedRow[]>()
    for (const row of rows) {
      const group = groups.get(row.metricCode)
      if (group === undefined) groups.set(row.metricCode, [row])
      else group.push(row)
    }
    const reports = [...groups.entries()].map(([metricCode, group]) => {
      const buckets = bucketize(group, query.fromMillis, query.bucketMillis)
      const peak = peakOf(buckets)
      return {
        metricCode,
        metricName: group.find((row) => row.metricName !== null)?.metricName ?? null,
        total: String(group.length),
        durationMillis: group.reduce((sum, row) => sum + BigInt(row.durationMillis), 0n).toString(),
        peakBucketAt: peak === null ? null : String(peak.bucketAt),
        peakCount: String(peak?.count ?? 0),
      }
    })
    return reports.sort((left, right) => {
      const byDuration = BigInt(right.durationMillis) - BigInt(left.durationMillis)
      if (byDuration !== 0n) return byDuration > 0n ? 1 : -1
      return compareText(left.metricCode, right.metricCode)
    })
  }

  /**
   * `GET /iot/fault-alarm/report/target?metricCode=`。
   *
   * 只读 SCADA 资产快照：先找 `kind = VARIABLE` 且 `code` 精确匹配的位号，再在
   * `kind = SCREEN` 的画面里找 `content.scadaDrawing.nodes[].binding.variableId`
   * 等于该位号 **id** 的图元。结果按画面标识、图元标识排序；未知或空白位号回空数组。
   */
  async targets(metricCode: string, context: HttpContext): Promise<readonly AlarmTargetView[]> {
    if (metricCode.trim().length === 0) return []
    const state = await this.scada.state(context)
    return locateTargets(state.assets, metricCode)
  }

  /**
   * 一次窗口读取 + 裁剪 + 时长计算。
   *
   * SQL 只负责把「与窗口有交集」的行读出来：
   * `alarm_time < to AND (recover_time IS NULL OR recover_time > from)`。
   * 之后逐行按 Kotlin 同一顺序裁剪：告警开始早于窗口起点的行被排除
   * （Kotlin `if (start < from || start >= to) return@mapNotNull null`）；
   * 未恢复或恢复晚于窗口终点时截到终点；`end <= start` 的时长记 0。
   */
  private async aggregate(query: AlarmStatisticsOptions): Promise<readonly AggregatedRow[]> {
    const { fromMillis, toMillis } = checkedWindow(query.fromMillis, query.toMillis)
    if (
      !Number.isInteger(query.bucketMillis)
      || query.bucketMillis < MIN_BUCKET_MILLIS
      || query.bucketMillis > MAX_BUCKET_MILLIS
    ) {
      throw platformError('validation', '统计桶宽须在 1 分钟至 24 小时之间')
    }
    const d = this.dialect
    const b = d.bindings()
    const where = this.windowSql(query, fromMillis, toMillis, b, false)
    const result = await this.db.query<Row>(
      d.sql(
        `SELECT ${this.epochMillisValue('alarm_time')} AS alarm_ms, `
        + `${this.epochMillisValue('recover_time')} AS recover_ms, `
        + `metric_code, metric_name FROM iot_fault_alarm WHERE ${where}`,
      ),
      b.bindings,
    )
    return result.rows.flatMap((row) => {
      // 起点与恢复点保留小数毫秒：SQLite 的 `TIMESTAMP` 是弱类型，`REAL` 行
      // 与 PG numeric 文本都可能带亚毫秒。Kotlin 用 `Instant` 求差的 Duration
      // 再 `toMillis()`，这里先求差再截断才能与之一致。
      const startExact = epochMillisOf(row.alarm_ms)
      if (startExact === null || startExact < fromMillis || startExact >= toMillis) return []
      const recoveredExact = epochMillisOf(row.recover_ms)
      // SQLite 里未恢复行的 `recover_time` 可能是 NULL 或 `''`（旧契约写入空白），
      // 两者都应回退到窗口终点。
      const endExact = Math.min(
        recoveredExact === null || !Number.isFinite(recoveredExact) ? toMillis : recoveredExact,
        toMillis,
      )
      const metricCode = String(row.metric_code ?? '').trim() === '' ? '(未指定位号)' : String(row.metric_code)
      const metricName = row.metric_name === null || row.metric_name === undefined
        ? null
        : String(row.metric_name)
      return [{
        // 分桶用 `Instant.toEpochMilli()`：负数纪元下也是向下取整。
        startMillis: Math.floor(startExact),
        // `Duration.toMillis()` 截断到整数毫秒；直接把小数交给 `BigInt()`
        // 会抛 `RangeError: Not an integer`。
        durationMillis: endExact > startExact ? Math.trunc(endExact - startExact) : 0,
        metricCode,
        metricName,
      }]
    })
  }

  /** 记录查询的筛选条件；`bindings` 缺省时新建一份。 */
  private filterSql(
    query: AlarmReportQuery,
    fromMillis: number,
    toMillis: number,
    inclusiveStart: boolean,
    bindings?: ReturnType<AlertSql['bindings']>,
  ): string {
    const b = bindings ?? this.dialect.bindings()
    return this.windowSql(query, fromMillis, toMillis, b, inclusiveStart)
  }

  /**
   * 时间窗 + 公共筛选。
   *
   * `inclusiveStart` 为记录查询的 `alarm_time >= from`；统计用 `alarm_time < to AND
   * (recover_time IS NULL OR recover_time > from)`，因为统计要看「与窗口有交集」的告警。
   * 窗口开始前触发且仍告警的行会进入下一步，再由 `aggregate()` 按 Kotlin 的
   * `start < from` 判据排除。
   */
  private windowSql(
    query: AlarmReportQuery,
    fromMillis: number,
    toMillis: number,
    b: ReturnType<AlertSql['bindings']>,
    inclusiveStart: boolean,
  ): string {
    // 报表四族沿用冻结 Kotlin 的 `deleted = 0`。SQLite 的 NULL 与 0 比较是
    // NULL，而列声明是非空、默认 0，所以这里不再加 `IFNULL`，保持两端同一条判据。
    const parts: string[] = ['deleted = 0']
    if (inclusiveStart) {
      parts.push(`${this.epochMillis('alarm_time')} >= ${b.add(fromMillis)}`)
      parts.push(`${this.epochMillis('alarm_time')} < ${b.add(toMillis)}`)
    } else {
      parts.push(`${this.epochMillis('alarm_time')} < ${b.add(toMillis)}`)
      parts.push(`(recover_time IS NULL OR ${this.epochMillis('recover_time')} > ${b.add(fromMillis)})`)
    }
    this.appendFilters(query, b, parts)
    return parts.join(' AND ')
  }

  /** 设备、级别、类型、点位关键字、设备分类、租户；所有值都参数化。 */
  private appendFilters(
    query: AlarmReportQuery,
    b: ReturnType<AlertSql['bindings']>,
    parts: string[],
  ): void {
    if (query.deviceId !== null && query.deviceId !== undefined && query.deviceId !== '') {
      parts.push(this.idPredicate('device_id', query.deviceId, b))
    }
    const levels = query.levels ?? []
    if (levels.length > 0) {
      parts.push(`alarm_level IN (${b.many(levels)})`)
    }
    const types = query.types ?? []
    if (types.length > 0) {
      parts.push(`alarm_type IN (${b.many(types)})`)
    }
    const metric = query.metric ?? ''
    if (metric.trim().length > 0) {
      // Kotlin 直接拼 `%$keyword%`，没有转义 `%` / `_`：旧行为里它们就是通配符。
      // 判据是 `isNotBlank()`，但拼接的是原文：这里的 `trim()` 只决定要不要加
      // 这一条，不能顺手改掉用户给的关键字（`" level "` 在 JVM 上是 `% level %`）。
      // 两个 LIKE 各占一个绑定，SQLite 的位置参数按出现顺序消费。
      const pattern = `%${metric}%`
      const codePattern = b.add(pattern)
      const namePattern = b.add(pattern)
      parts.push(`(metric_code LIKE ${codePattern} OR metric_name LIKE ${namePattern})`)
    }
    if (query.categoryId !== null && query.categoryId !== undefined && query.categoryId !== '') {
      parts.push(this.categoryPredicate(query.categoryId, b))
    }
    // 租户条件放在最后：绑定顺序与 SQL 文本顺序一致，PG 的 $n 不会错位。
    if (query.tenantId !== null && query.tenantId !== undefined) {
      parts.push(this.idPredicate('tenant_id', query.tenantId, b))
    }
  }

  /** 主键判据：SQLite 两侧转文本，PG 显式 bigint。 */
  private idPredicate(column: string, value: string, b: ReturnType<AlertSql['bindings']>): string {
    if (!/^\d+$/.test(value)) return '1 = 0'
    const placeholder = b.add(value)
    return this.dialect.isSqlite
      ? `CAST(${column} AS TEXT) = ${placeholder}`
      : `${column} = ${placeholder}::bigint`
  }

  /**
   * 设备分类判据：`device_id IN (SELECT device_id FROM device_category_mapping WHERE ...)`。
   *
   * 只绑一个参数（子查询里的分类号）。外层 `device_id` 是投影列，不绑定 ——
   * 早先把两个参数按「分类号、设备号」一起绑，PG 的 `$2` 会落进一句没有第二个
   * 占位符的 SQL，SQLite 则静默把分类号当设备号过滤，两种症状都不指向这里。
   */
  private categoryPredicate(categoryId: string, b: ReturnType<AlertSql['bindings']>): string {
    if (!/^\d+$/.test(categoryId)) return '1 = 0'
    const placeholder = b.add(categoryId)
    const categoryColumn = this.dialect.isSqlite
      ? 'CAST(iot_device_category_do_id AS TEXT)'
      : 'iot_device_category_do_id'
    // 外层与子查询的 `device_id` 同列：SQLite 两侧都转文本，PG 两边都是 bigint。
    const deviceColumn = this.dialect.isSqlite ? 'CAST(device_id AS TEXT)' : 'device_id'
    const outerColumn = this.dialect.isSqlite ? 'CAST(device_id AS TEXT)' : 'device_id'
    return `${outerColumn} IN (SELECT ${deviceColumn} FROM device_category_mapping WHERE ${categoryColumn} = ${placeholder})`
  }

  /**
   * 时间列 → UTC 毫秒表达式。
   *
   * SQLite 的 `TIMESTAMP` 是弱类型：`nowExpr()` 写整数毫秒，契约内核/旧库可能写
   * 文本，所以按 `typeof` 分两支（与 `TelemetryQueryService.epochMillisSql()`
   * 逐字同口径）。PG 的 `timestamp` 用 `extract(epoch …)` 直接得秒再乘 1000。
   *
   * 窗口参数因此始终是整数毫秒，两种方言同一份判据。
   */
  private epochMillis(column: string): string {
    if (!this.dialect.isSqlite) {
      return `(extract(epoch from ${column}) * 1000)`
    }
    return `CASE WHEN typeof(${column})='text' THEN CAST(ROUND((julianday(${column}) - 2440587.5) * 86400000) AS INTEGER) `
      + `ELSE CAST(${column} AS INTEGER) END`
  }

  /**
   * 时间列 → 投影用 UTC 毫秒值。
   *
   * PG 的 `pg` 驱动会把无时区 `timestamp` 按 **Node 进程本地时区** 解析成
   * `Date`，而冻结 Kotlin（JDBC `getTimestamp`，JVM 时区 UTC）按 UTC 墙钟解释。
   * 聚合因此不再读 `Date`，改投影 `extract(epoch …)` 的 numeric —— 保留亚毫秒，
   * 由 JS 先求差再按 `Duration.toMillis()` 截断；分桶单独用 `Math.floor` 对齐
   * `Instant.toEpochMilli()`。SQLite 已由 {@link epochMillis} 给出整数毫秒。
   */
  private epochMillisValue(column: string): string {
    return this.epochMillis(column)
  }

  /**
   * 记录查询的时间列投影。
   *
   * PG 用 `to_char` 直接输出 UTC 墙钟文本（`text_ts` 无时区，`to_char` 只按字段值
   * 格式化，不受会话时区影响），保留 6 位微秒 —— 这是 `Instant.toString()` 在
   * 微秒非整毫秒时的真实形状，也是冻结 Kotlin 的响应。SQLite 保持原列，由
   * `instantTextOf()` 处理整数毫秒与文本两种存储形态。
   */
  private timestampText(column: string): string {
    if (this.dialect.isSqlite) return column
    return `to_char(${column}, 'YYYY-MM-DD HH24:MI:SS.US') AS ${column}`
  }
}

/** 一条已裁剪的告警行，供统计聚合使用。 */
interface AggregatedRow {
  readonly startMillis: number
  readonly durationMillis: number
  readonly metricCode: string
  readonly metricName: string | null
}

/** 一个时间桶。 */
interface CountBucket {
  readonly bucketAt: number
  readonly count: number
}

/** 窗口合法性：必须 `from < to` 且跨度不超过 31 天。 */
function checkedWindow(fromMillis: number, toMillis: number): { fromMillis: number; toMillis: number } {
  if (
    !Number.isFinite(fromMillis)
    || !Number.isFinite(toMillis)
    || fromMillis >= toMillis
    || toMillis - fromMillis > MAX_WINDOW_MILLIS
  ) {
    throw platformError('validation', '查询范围须大于零且不超过 31 天')
  }
  return { fromMillis, toMillis }
}

/** 按窗口起点与桶宽分桶；桶起点对齐窗口起点，结果按时间升序。 */
function bucketize(rows: readonly AggregatedRow[], fromMillis: number, bucketMillis: number): CountBucket[] {
  const counts = new Map<number, number>()
  for (const row of rows) {
    const bucket = Math.floor((row.startMillis - fromMillis) / bucketMillis) * bucketMillis + fromMillis
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort(([left], [right]) => left - right)
    .map(([bucketAt, count]) => ({ bucketAt, count }))
}

/** 尖峰：条数最多；同条数取更早的桶。 */
function peakOf(buckets: readonly CountBucket[]): CountBucket | null {
  let peak: CountBucket | null = null
  for (const bucket of buckets) {
    if (peak === null || bucket.count > peak.count || (bucket.count === peak.count && bucket.bucketAt < peak.bucketAt)) {
      peak = bucket
    }
  }
  return peak
}

/** 一行记录的 wire 形状：`Long` 字段一律十进制字符串。 */
function recordOf(row: Row, d: AlertSql): AlarmRecordView {
  return {
    id: row.id === null || row.id === undefined ? '' : String(row.id),
    alarmTime: instantTextOf(row.alarm_time, d),
    recoverTime: instantTextOf(row.recover_time, d),
    metricCode: nullableText(row.metric_code),
    metricName: nullableText(row.metric_name),
    level: nullableText(row.alarm_level),
    type: nullableText(row.alarm_type),
    content: nullableText(row.alarm_content),
    processStatus: nullableText(row.process_status),
    deviceId: row.device_id === null || row.device_id === undefined ? null : String(row.device_id),
  }
}

/**
 * 时间字段 → `Instant.toString()` 形状。
 *
 * 与 `iot-device/shared/instant-text.ts` 的语义一致（整秒不带 `.000`、有微秒给
 * 6 位、按 3/6 位分组），但**不跨业务包 import**：`iot-alert` 不该为了一个
 * 格式化器依赖 `iot-device`。这里只覆盖告警报表会遇到的四种值：`Date`、
 * 毫秒整数、PG `timestamp::text`、ISO 文本。
 */
function instantTextOf(value: unknown, d: AlertSql): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    // `pg` 对无时区的 `timestamp` 直接给 `Date`，它的毫秒部分是库里的真值。
    // 早先传 `0` 让整秒以外的行都少了一段：`…01.234` 被写成 `…01Z`。
    return Number.isNaN(value.getTime()) ? null : formatInstantText(value.getTime(), 3, 0)
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? formatInstantText(value, 3, 0) : null
  }
  const text = String(value).trim()
  if (text.length === 0) return null
  // sql.js 的 `TIMESTAMP` 可能是整数毫秒。
  if (/^-?\d+$/.test(text)) {
    const millis = Number(text)
    return Number.isFinite(millis) ? formatInstantText(millis, 3, 0) : text
  }
  const matched = INSTANT_PATTERN.exec(text)
  if (matched === null) return d.timeText(value)
  const [, year, month, day, hour, minute, second, fraction = '', zulu, offset] = matched
  const zone: string | undefined = zulu ?? offset
  const fractionDigits = fraction.length
  const nanosecond = Number((fraction + '000000000').slice(0, 9))
  const zoneSuffix = zone === undefined || zone === 'Z'
    ? 'Z'
    : zone.length === 3
      ? `${zone}:00`
      : zone.includes(':')
        ? zone
        : `${zone.slice(0, 3)}:${zone.slice(3)}`
  const withFraction = `${year}-${month}-${day}T${hour}:${minute}:${second}`
    + `.${(fraction + '000').slice(0, 3)}${zoneSuffix}`
  const epochMillis = Date.parse(withFraction)
  if (Number.isNaN(epochMillis)) return d.timeText(value)
  return formatInstantText(epochMillis, fractionDigits, nanosecond)
}

/** PG `timestamp` / ISO / PG `timestamptz::text` 的三种偏移写法。 */
const INSTANT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(?:(Z)|([+-]\d{2}(?::?\d{2})?))?$/

/**
 * `Instant.toString()` 形状。
 *
 * 与 JDK 的两条实测对齐：整秒不写小数；秒以下按 3 位组或 6 位组，不剥尾零。
 * `fractionDigits` 是原文位数（0 表示没有小数），`nanosecond` 是原文右补到
 * 9 位的纳秒值 —— 第 4~6 位只能从这里取，`Date` 只有毫秒。
 */
function formatInstantText(epochMillis: number, fractionDigits: number, nanosecond: number): string {
  const date = new Date(epochMillis)
  if (Number.isNaN(date.getTime())) return ''
  const base = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`
    + `T${pad(date.getUTCHours(), 2)}:${pad(date.getUTCMinutes(), 2)}:${pad(date.getUTCSeconds(), 2)}`
  const millisPart = pad(date.getUTCMilliseconds(), 3)
  const microsPart = fractionDigits >= 4 ? pad(Math.floor(nanosecond / 1000) % 1000, 3) : '000'
  if (fractionDigits === 0 || (millisPart === '000' && microsPart === '000')) return `${base}Z`
  const micros = millisPart + microsPart
  if (micros.slice(3) === '000') return `${base}.${micros.slice(0, 3)}Z`
  return `${base}.${micros}Z`
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0')
}

/** Kotlin `compareBy` 的简单字符串序；`localeCompare` 会随 ICU 区域改变结果。 */
function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

/**
 * 时间值 → UTC 毫秒；SQLite 的整数毫秒与文本都接受。
 *
 * 无偏移文本（PG `extract(epoch …)` 的 numeric 文本、`to_char` 墙钟）按 UTC
 * 解释。`Date.parse('2026-11-30 00:00:01')` 会按进程本地时区解析，这正是要避免
 * 的进程依赖；这里把无时区文本拆成字段后走 `Date.UTC`。
 *
 * 返回**亚毫秒原值**，由调用方按 Kotlin 的两个不同口径处理：分桶取
 * `Instant.toEpochMilli()`（负数纪元也向下取整），时长先 `Duration` 求差再
 * `toMillis()` 截断。若在这里提前取整，`…30:00.75 → …40:00.25` 的差值会被算成
 * 600000 而不是 599999。
 */
function epochMillisOf(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    const millis = value.getTime()
    return Number.isNaN(millis) ? null : millis
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const text = String(value).trim()
  if (text.length === 0) return null
  if (/^-?\d+(?:\.\d+)?$/.test(text)) {
    const millis = Number(text)
    return Number.isFinite(millis) ? millis : null
  }
  const bare = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/.exec(text)
  if (bare !== null) {
    const [, year, month, day, hour, minute, second, fraction = ''] = bare
    const millis = Number((fraction + '000').slice(0, 3))
    return Date.UTC(
      Number(year), Number(month) - 1, Number(day),
      Number(hour), Number(minute), Number(second), millis,
    )
  }
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? null : parsed
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

/**
 * 在资产快照里定位引用某位号的画面图元。
 *
 * 逐条照 Kotlin `locateTargets`：只认 `kind = SCREEN`，只读
 * `content.scadaDrawing.nodes[*].binding.variableId`，`id` 不是字符串的图元跳过，
 * `label` 缺失按空串。排序固定为画面标识、图元标识，结果稳定。
 */
export function locateTargets(
  assets: readonly ScadaAssetView[],
  metricCode: string,
): readonly AlarmTargetView[] {
  const variable = assets.find((asset) => asset.kind === 'VARIABLE' && asset.code === metricCode)
  if (variable === undefined) return []
  const targets: AlarmTargetView[] = []
  for (const asset of assets) {
    if (asset.kind !== 'SCREEN') continue
    const drawing = asset.content['scadaDrawing']
    if (drawing === null || typeof drawing !== 'object' || Array.isArray(drawing)) continue
    const nodes = (drawing as Record<string, unknown>)['nodes']
    if (!Array.isArray(nodes)) continue
    for (const node of nodes) {
      if (node === null || typeof node !== 'object' || Array.isArray(node)) continue
      const item = node as Record<string, unknown>
      const binding = item['binding']
      if (binding === null || typeof binding !== 'object' || Array.isArray(binding)) continue
      if ((binding as Record<string, unknown>)['variableId'] !== variable.id) continue
      const nodeId = item['id']
      if (typeof nodeId !== 'string') continue
      const label = item['label']
      targets.push({
        viewId: asset.code,
        viewName: asset.name,
        nodeId,
        nodeLabel: typeof label === 'string' ? label : '',
      })
    }
  }
  return targets.sort((left, right) => {
    const byView = compareText(left.viewId, right.viewId)
    return byView !== 0 ? byView : compareText(left.nodeId, right.nodeId)
  })
}
