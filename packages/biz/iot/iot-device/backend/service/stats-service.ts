/**
 * IoT 仪表盘统计服务：产品、设备、在线、消息、趋势与地图分布。
 *
 * 冻结实现是 `iot-stats` 的 `IotStatsServiceImpl`（Jimmer + JDBC）。本仓把同一份
 * 统计口径放进 `iot-device`，因为这里已经拥有产品/设备实体、租户与软删判据、
 * 设备分类关联以及 SQLite/PG 方言适配。另建一个跨包读侧只会复制这些事实。
 *
 * ## 与 Kotlin 的有意差异
 *
 * 冻结 Kotlin 的统计查询没有带 `CallContext`；本仓所有资产读侧都以
 * `deleted <> 1` 和访问租户为固定判据，统计也必须遵守。否则租户 A 在仪表盘上会
 * 看到租户 B 的产品、设备与消息总数。消息统计因此也连接 `iot_device`，而不是直接
 * 数整张历史表。
 *
 * ## 为什么聚合走参数化裸 SQL
 *
 * 产品/设备状态分组、消息窗口计数和趋势分桶都需要 `COUNT` + `GROUP BY` +
 * 方言时间表达式，谓词端口表达不了。这里只把表名、列名和已校验的数字拼进 SQL，
 * 所有租户、时间与计数参数都通过 {@link SqlBindings} 绑定。
 *
 * ## 时间
 *
 * `iot_device_data.upload_time` 在 PG 是无时区 `timestamp`，写侧以 UTC 墙钟写入；
 * 在 SQLite 可能是墙钟文本或毫秒整数。窗口与桶都统一比较
 * {@link SqlDialect.epochMillisSql} 产出的毫秒值，这样两种物理形状只需一条判据。
 *
 * 日 / 月边界的基准时钟是 **UTC**：当前 PG 会话时区固定在 UTC，生产 JVM 容器也是
 * UTC，冻结 Kotlin 的 `LocalDate.now()` 因此按 UTC 取日界。TS 侧若用进程本地时区，
 * 在 Asia/Shanghai 的开发机上会与生产差 8 小时。非 UTC 部署与夏令时尚未验收。
 */
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, namedResultOf } from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { javaLongOrNullOf } from '@zjarlin/scalar-kit'
import { optionalText } from '@zjarlin/system-api/backend'
import type {
  DashboardStats,
  DeviceDistributionPoint,
  DeviceMessageStats,
  DeviceStats,
  DeviceStatusCount,
  OnlineStats,
  ProductStats,
  StatsOverview,
  StatsTimePoint,
} from '../model/stats-model.ts'
import { dialectOf, type SqlBindings } from '../sql.ts'

/** 冻结 Kotlin 的四个设备状态常量。历史小写值不合并，按未知处理。 */
const ONLINE = 'ONLINE'
const OFFLINE = 'OFFLINE'
const HEARTBEAT_LOST = 'HEARTBEAT_LOST'
const DATA_ABNORMAL = 'DATA_ABNORMAL'

const MINUTE_MILLIS = 60_000
const HOUR_MILLIS = 60 * MINUTE_MILLIS
const DAY_MILLIS = 24 * HOUR_MILLIS
const DEFAULT_TREND_WINDOW_MILLIS = HOUR_MILLIS
/** JS `Date` 能表示的最晚时刻；超出时 `new Date(millis)` 会得到 `Invalid Date`。 */
const MAX_DATE_MILLIS = 8_640_000_000_000_000

/** 设备状态分组的一行。 */
interface DeviceStatusRow {
  readonly device_status: unknown
  readonly counted: unknown
}

/** 产品状态分组的一行。 */
interface ProductStateRow {
  readonly state: unknown
  readonly counted: unknown
}

/** 趋势聚合的一行。 */
interface TrendRow {
  readonly bucket_at: unknown
  readonly counted: unknown
}

/** 分布设备的一行；`product_id` 来自产品归属视图。 */
interface DistributionRow {
  readonly id: unknown
  readonly name: unknown
  readonly device_key: unknown
  readonly product_id: unknown
  readonly address: unknown
  readonly longitude: unknown
  readonly latitude: unknown
}

/** 分类映射的一行。 */
interface CategoryLinkRow {
  readonly deviceId: unknown
  readonly categoryId: unknown
}

/** 分类的一行。 */
interface CategoryRow {
  readonly id: unknown
  readonly name: unknown
}

/** 产品的一行。 */
interface ProductRow {
  readonly id: unknown
  readonly name: unknown
}

type Bucket = 'minute' | 'hour' | 'day'

/**
 * 统计服务。
 *
 * 只依赖 `GRM_DB` 的查询面：聚合、方言名与连接占位符已经覆盖本服务全部读操作。
 */
@Single()
export class IotStatsService {
  private readonly db: Pick<Db, 'connection' | 'dialect' | 'query' | 'client'>
  private readonly clock: () => number

  /**
   * 第二位只给单元用例换时钟：日、月边界与 `now` 的排他端都必须固定。
   * 生产装配不传，使用系统时钟；这一位不计入必注入参数。
   */
  constructor(
    @inject(GRM_DB) connection: Db,
    @unmanaged() clock: () => number = Date.now,
  ) {
    this.db = connection
    this.clock = clock
  }

  /** `GET /iot/stats/overview`。 */
  async overview(tenantId: string | null): Promise<StatsOverview> {
    return this.overviewAt(this.clock(), tenantId)
  }

  /**
   * `GET /iot/home/statusCount`：设备状态计数。
   *
   * 冻结 Kotlin 的 `IotHomeStatsService.getDeviceStatusCount()` 与仪表盘共用
   * 同一个 `deviceStatusCounts()` 分组查询，只换投影：在线 / 离线 / 心跳丢失 /
   * 数据异常依次映射到 `state1` … `state4`，未知并进 `state0`。这里复用同一份
   * 状态分组，避免两条端点各自解释状态常量；租户与软删判据也随之只有一份。
   */
  async deviceStatusCount(tenantId: string | null): Promise<DeviceStatusCount> {
    const counts = await this.deviceStatusCounts(tenantId)
    return {
      total: counts.total.toString(),
      state0: counts.unknown.toString(),
      state1: counts.online.toString(),
      state2: counts.offline.toString(),
      state3: counts.heartbeatLost.toString(),
      state4: counts.dataAbnormal.toString(),
    }
  }

  private async overviewAt(now: number, tenantId: string | null): Promise<StatsOverview> {
    const [product, device, message] = await Promise.all([
      this.productStats(tenantId),
      this.deviceStats(tenantId),
      this.messageStats(now, tenantId),
    ])
    return {
      product,
      device,
      online: {
        currentOnlineCount: device.onlineCount,
        yesterdayOnlineCount: await this.yesterdayOnlineCount(now, tenantId),
      },
      message,
    }
  }

  /** `GET /iot/stats/dashboard?startTime=&endTime=`。 */
  async dashboard(
    startTime: string | null,
    endTime: string | null,
    tenantId: string | null,
  ): Promise<DashboardStats> {
    const now = this.clock()
    const range = trendRangeOf(startTime, endTime, now)
    const [overview, messageTrend, deviceDistribution] = await Promise.all([
      this.overviewAt(now, tenantId),
      this.messageTrend(range.start, range.end, tenantId),
      this.deviceDistribution(tenantId),
    ])
    return { ...overview, messageTrend, deviceDistribution }
  }

  /** `GET /iot/stats/message-trend?startTime=&endTime=`。 */
  async messageTrendQuery(
    startTime: string | null,
    endTime: string | null,
    tenantId: string | null,
  ): Promise<readonly StatsTimePoint[]> {
    const range = trendRangeOf(startTime, endTime, this.clock())
    return await this.messageTrend(range.start, range.end, tenantId)
  }

  private async messageTrend(
    startTime: number,
    endTime: number,
    tenantId: string | null,
  ): Promise<readonly StatsTimePoint[]> {
    if (startTime >= endTime) return []
    const bucket = bucketOf(endTime - startTime)
    const width = widthOf(bucket)
    const first = alignDown(startTime, width)
    const dialect = dialectOf(this.db)
    const epoch = dialect.epochMillisSql('d2', 'upload_time')
    const bindings = dialect.bindings()
    const startSlot = bindings.add(startTime)
    const endSlot = bindings.add(endTime)
    const scope = this.tenantCondition('d', tenantId, dialect, bindings)
    // 两种方言的整数除法都向零截断；这里先减去已对齐的 `first`，被除数非负，
    // 所以与 Kotlin `truncate` 的向下取整一致。`first` 是已校验的毫秒常数，不带参数。
    const bucketExpr = `(((${epoch}) - ${first}) / ${width}) * ${width} + ${first}`
    const rows = namedResultOf<TrendRow>(await this.db.client().rawSql(
      `SELECT ${bucketExpr} AS bucket_at, COUNT(*) AS counted`
      + ` FROM iot_device_data d2 JOIN iot_device d ON d.id = d2.device_id`
      + ` WHERE ${epoch} >= ${startSlot} AND ${epoch} < ${endSlot}${scope}`
      + ` GROUP BY ${bucketExpr} ORDER BY ${bucketExpr}`,
      bindings.bindings,
    ))
    const counts = new Map<number, bigint>()
    for (const row of rows.rows) {
      const at = Number(row.bucket_at)
      counts.set(at, (counts.get(at) ?? 0n) + bigintOf(row.counted))
    }
    const points: StatsTimePoint[] = []
    for (let at = first; at < endTime; at += width) {
      points.push({ timestamp: String(at), count: (counts.get(at) ?? 0n).toString() })
    }
    return points
  }

  /** `GET /iot/stats/device-distribution`。 */
  async deviceDistribution(tenantId: string | null): Promise<readonly DeviceDistributionPoint[]> {
    const dialect = dialectOf(this.db)
    const bindings = dialect.bindings()
    const scope = this.tenantCondition('d', tenantId, dialect, bindings)
    const rows = namedResultOf<DistributionRow>(await this.db.client().rawSql(
      `SELECT CAST(d.id AS TEXT) AS id, d.name AS name, d.device_key AS device_key,`
      + ` CAST((SELECT p.product_id FROM iot_device_product_link p`
      + ` WHERE p.device_id = d.id ORDER BY p.product_id LIMIT 1) AS TEXT) AS product_id,`
      + ` d.address AS address,`
      + ` d.longitude AS longitude, d.latitude AS latitude`
      + ` FROM iot_device d`
      + ` WHERE d.deleted <> 1 AND d.longitude IS NOT NULL AND d.latitude IS NOT NULL${scope}`
      + ` ORDER BY d.id ASC`,
      bindings.bindings,
    ))
    if (rows.rows.length === 0) return []

    const ids = rows.rows.map((row) => String(row.id))
    const productIds = [...new Set(rows.rows.map((row) => optionalText(row.product_id))
      .filter((value): value is string => value !== undefined))]
    const [links, products] = await Promise.all([
      this.idsQuery<CategoryLinkRow>(
        `SELECT CAST(device_id AS TEXT) AS deviceId, CAST(iot_device_category_do_id AS TEXT) AS categoryId`
        + ` FROM device_category_mapping WHERE CAST(device_id AS TEXT) IN`,
        ids,
      ),
      this.productsOf(productIds, tenantId),
    ])
    const categoryIds = [...new Set(links.map((row) => optionalText(row.categoryId))
      .filter((value): value is string => value !== undefined))]
    const categories = await this.idsQuery<CategoryRow>(
      `SELECT CAST(id AS TEXT) AS id, name FROM iot_device_category WHERE CAST(id AS TEXT) IN`,
      categoryIds,
    )

    const productNameById = new Map(products.map((row) => [String(row.id), optionalText(row.name) ?? null]))
    const categoryNameById = new Map(categories.map((row) => [String(row.id), optionalText(row.name) ?? null]))
    const categoryIdsByDevice = new Map<string, string[]>()
    for (const link of links) {
      const deviceId = String(link.deviceId)
      const list = categoryIdsByDevice.get(deviceId) ?? []
      list.push(String(link.categoryId))
      categoryIdsByDevice.set(deviceId, list)
    }

    const points: DeviceDistributionPoint[] = []
    for (const row of rows.rows) {
      const longitude = finiteNumberOf(row.longitude)
      const latitude = finiteNumberOf(row.latitude)
      // Kotlin 在 `lat/lng == null` 时跳过；非有限坐标同样不能伪造为 (0,0)。
      if (longitude === null || latitude === null) continue
      const id = String(row.id)
      const productId = optionalText(row.product_id) ?? null
      const ownCategoryIds = categoryIdsByDevice.get(id) ?? []
      points.push({
        id,
        name: optionalText(row.name) ?? null,
        deviceKey: optionalText(row.device_key) ?? null,
        productId,
        productName: productId === null ? null : productNameById.get(productId) ?? null,
        categoryIds: ownCategoryIds,
        categoryNames: ownCategoryIds
          .map((categoryId) => categoryNameById.get(categoryId))
          .filter((name): name is string => name !== undefined && name !== null),
        longitude,
        latitude,
        address: optionalText(row.address) ?? null,
      })
    }
    return points
  }

  private async productStats(tenantId: string | null): Promise<ProductStats> {
    const dialect = dialectOf(this.db)
    const bindings = dialect.bindings()
    const scope = this.tenantCondition('p', tenantId, dialect, bindings)
    const rows = namedResultOf<ProductStateRow>(await this.db.client().rawSql(
      `SELECT p.state AS state, COUNT(*) AS counted FROM iot_product p`
      + ` WHERE p.deleted <> 1${scope} GROUP BY p.state`,
      bindings.bindings,
    ))
    let total = 0n
    let normal = 0n
    let disabled = 0n
    for (const row of rows.rows) {
      const count = bigintOf(row.counted)
      total += count
      const state = intOf(row.state)
      if (state === 0) normal += count
      if (state === 1) disabled += count
    }
    return {
      totalCount: total.toString(),
      normalCount: normal.toString(),
      disabledCount: disabled.toString(),
    }
  }

  private async deviceStats(tenantId: string | null): Promise<DeviceStats> {
    const counts = await this.deviceStatusCounts(tenantId)
    return {
      totalCount: counts.total.toString(),
      onlineCount: counts.online.toString(),
      offlineCount: counts.offline.toString(),
      abnormalCount: (counts.heartbeatLost + counts.dataAbnormal).toString(),
      unknownCount: counts.unknown.toString(),
    }
  }

  /**
   * 按 `device_status` 分组的设备计数，供仪表盘与首页共用。
   *
   * 只认四个冻结常量；小写、NULL 与未知值都进 `unknown`。`unknown` 用
   * `total - known` 并下限钳到 0，与 Kotlin `coerceAtLeast(0)` 一致。
   * 状态值统一走 `optionalText()`，避免驱动把文本列读成 Buffer 或数字时出现分叉。
   */
  private async deviceStatusCounts(tenantId: string | null): Promise<{
    readonly total: bigint
    readonly online: bigint
    readonly offline: bigint
    readonly heartbeatLost: bigint
    readonly dataAbnormal: bigint
    readonly unknown: bigint
  }> {
    const rows = await this.deviceStatusRows(tenantId)
    let total = 0n
    let online = 0n
    let offline = 0n
    let heartbeatLost = 0n
    let dataAbnormal = 0n
    for (const row of rows) {
      const count = bigintOf(row.counted)
      total += count
      switch (optionalText(row.device_status)) {
        case ONLINE: online += count; break
        case OFFLINE: offline += count; break
        case HEARTBEAT_LOST: heartbeatLost += count; break
        case DATA_ABNORMAL: dataAbnormal += count; break
        default: break
      }
    }
    const known = online + offline + heartbeatLost + dataAbnormal
    return {
      total,
      online,
      offline,
      heartbeatLost,
      dataAbnormal,
      unknown: total > known ? total - known : 0n,
    }
  }

  private async deviceStatusRows(tenantId: string | null): Promise<readonly DeviceStatusRow[]> {
    const dialect = dialectOf(this.db)
    const bindings = dialect.bindings()
    const scope = this.tenantCondition('d', tenantId, dialect, bindings)
    const result = namedResultOf<DeviceStatusRow>(await this.db.client().rawSql(
      `SELECT d.device_status AS device_status, COUNT(*) AS counted FROM iot_device d`
      + ` WHERE d.deleted <> 1${scope} GROUP BY d.device_status`,
      bindings.bindings,
    ))
    return result.rows
  }

  private async yesterdayOnlineCount(now: number, tenantId: string | null): Promise<string> {
    const dialect = dialectOf(this.db)
    const epoch = dialect.epochMillisSql('d', 'online_time')
    const todayStart = startOfUtcDay(now)
    const yesterdayStart = todayStart - DAY_MILLIS
    const bindings = dialect.bindings()
    const from = bindings.add(yesterdayStart)
    // 冻结 Kotlin 用 Jimmer `between(start, end)`，两端都闭。这里照抄闭区间，
    // 但把结束参数写成「todayStart」而不是「todayStart - 1」，以保留整毫秒列的
    // 原语义；PG 的 `timestamp` 若带微秒，`<=` 仍与 Kotlin 的 `between` 一致。
    const to = bindings.add(todayStart)
    const scope = this.tenantCondition('d', tenantId, dialect, bindings)
    const result = namedResultOf<{ readonly counted: unknown }>(await this.db.client().rawSql(
      `SELECT COUNT(*) AS counted FROM iot_device d`
      + ` WHERE d.deleted <> 1 AND ${epoch} >= ${from} AND ${epoch} <= ${to}${scope}`,
      bindings.bindings,
    ))
    return bigintOf(result.rows[0]?.counted).toString()
  }

  private async messageStats(now: number, tenantId: string | null): Promise<DeviceMessageStats> {
    const todayStart = startOfUtcDay(now)
    const monthStart = startOfUtcMonth(now)
    const [today, month] = await Promise.all([
      this.countMessages(todayStart, now, tenantId),
      this.countMessages(monthStart, now, tenantId),
    ])
    return { todayCount: today, monthCount: month }
  }

  private async countMessages(start: number, end: number, tenantId: string | null): Promise<string> {
    const dialect = dialectOf(this.db)
    const epoch = dialect.epochMillisSql('d2', 'upload_time')
    const bindings = dialect.bindings()
    const from = bindings.add(start)
    const to = bindings.add(end)
    const scope = this.tenantCondition('d', tenantId, dialect, bindings)
    const result = namedResultOf<{ readonly counted: unknown }>(await this.db.client().rawSql(
      `SELECT COUNT(*) AS counted FROM iot_device_data d2`
      + ` JOIN iot_device d ON d.id = d2.device_id`
      + ` WHERE d.deleted <> 1 AND ${epoch} >= ${from} AND ${epoch} < ${to}${scope}`,
      bindings.bindings,
    ))
    return bigintOf(result.rows[0]?.counted).toString()
  }

  /**
   * 资产读侧的固定租户判据。
   *
   * 租户值必须与同一条语句的其他参数共用 `SqlBindings`，否则 PG 的 `$n`
   * 编号会与绑定数组错位。`tenantId === null` 表示没有访问租户上下文，不过滤。
   */
  private tenantCondition(
    alias: string,
    tenantId: string | null,
    dialect: ReturnType<typeof dialectOf>,
    bindings: SqlBindings,
  ): string {
    if (tenantId === null) return ''
    return ` AND CAST(${alias}.tenant_id AS TEXT) = ${bindings.add(dialect.id(tenantId))}`
  }

  /** 按 id 清单批量读，`IN (…)` 与绑定值由同一个参数表生成。 */
  private async idsQuery<Row extends object>(
    prefix: string,
    ids: readonly string[],
    suffix = '',
  ): Promise<readonly Row[]> {
    if (ids.length === 0) return []
    const dialect = dialectOf(this.db)
    const bindings = dialect.bindings()
    const slots = ids.map((id) => bindings.add(id)).join(', ')
    const rows = namedResultOf<Row>(await this.db.client().rawSql(`${prefix} (${slots})${suffix}`, bindings.bindings))
    return rows.rows
  }

  /**
   * 读取分布里可见的产品。
   *
   * 产品名不是设备的固有字段：`iot_device_product_link` 只说明归属关系，
   * 产品可能已软删或属于别的租户。这里把 `deleted` 与 `tenant_id` 放在
   * 同一条语句里，参数与 `IN` 列表共用一组 `SqlBindings`，避免 PostgreSQL
   * 的 `$n` 编号和绑定数组错位。
   *
   * 不可见的产品不在结果里，调用方因此把 `productName` 置为 `null`。设备点
   * 仍按设备自身可见性返回，符合「设备在、产品信息不可见」的边界。
   */
  private async productsOf(
    productIds: readonly string[],
    tenantId: string | null,
  ): Promise<readonly ProductRow[]> {
    if (productIds.length === 0) return []
    const dialect = dialectOf(this.db)
    const bindings = dialect.bindings()
    const slots = productIds.map((id) => bindings.add(id)).join(', ')
    const scope = this.tenantCondition('p', tenantId, dialect, bindings)
    const rows = namedResultOf<ProductRow>(await this.db.client().rawSql(
      `SELECT CAST(p.id AS TEXT) AS id, p.name AS name FROM iot_product p`
      + ` WHERE p.deleted <> 1 AND CAST(p.id AS TEXT) IN (${slots})${scope}`,
      bindings.bindings,
    ))
    return rows.rows
  }
}

/** 把累计计数读成 `bigint`；不经过可能的 53 位小数损失。 */
function bigintOf(value: unknown): bigint {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error('统计计数超出 JavaScript 安全整数范围，查询必须投影为十进制文本')
    }
    return BigInt(value)
  }
  const text = optionalText(value)
  if (text === undefined || !/^-?\d+$/.test(text)) {
    throw new Error(`统计计数不是十进制整数：${String(value)}`)
  }
  return BigInt(text)
}

/** 状态 `integer` 的只读归一；非法形状按未知处理。 */
function intOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isInteger(value) ? value : undefined
  const text = optionalText(value)
  if (text === undefined || !/^-?\d+$/.test(text)) return undefined
  const parsed = Number(text)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

/** 分布坐标：Kotlin `BigDecimal` 输出数字；非有限值表示该点不可用。 */
function finiteNumberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const text = optionalText(value)
  if (text === undefined) return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}

/** 时间范围：`end` 缺省为现在，`start` 缺省为 `end - 1h`。 */
function trendRangeOf(
  startTime: string | null,
  endTime: string | null,
  now: number,
): { start: number; end: number } {
  const end = endTime === null ? now : javaLongMillisOf(endTime, 'endTime')
  const start = startTime === null
    ? end - DEFAULT_TREND_WINDOW_MILLIS
    : javaLongMillisOf(startTime, 'startTime')
  return { start, end }
}

/**
 * 参数原文 → epoch 毫秒；与 Kotlin `Long?` 的整数通道同口径。
 *
 * 这里保留 Java `Long` 的完整范围（含 19 位值），再用 JS `Date` 的可表示范围
 * 再判一次：`startTime`/`endTime` 最终要喂给 `new Date()` 与 SQLite 的
 * `julianday()`，超出范围会得到 `Invalid Date` 或静默错误的桶。非法值一律
 * 回与 Ktor 一致的 `请求参数 … 格式错误`。参数先按 Java `Long` 校验并保留
 * 十进制字符串；只有时间戳会在这里转成 `number` 供 `Date` 与分桶运算，
 * 编号列与绑定参数仍保持字符串。
 */
function javaLongMillisOf(value: string, parameter: string): number {
  const parsed = javaLongOrNullOf(value)
  if (parsed === null) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  const millis = Number(parsed)
  if (!Number.isFinite(millis) || Math.abs(millis) > MAX_DATE_MILLIS) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  return millis
}

/** 分桶选择：≤ 3 小时按分钟，≤ 2 天按小时，否则按天。 */
function bucketOf(duration: number): Bucket {
  if (duration <= 3 * HOUR_MILLIS) return 'minute'
  if (duration <= 2 * DAY_MILLIS) return 'hour'
  return 'day'
}

function widthOf(bucket: Bucket): number {
  return bucket === 'minute' ? MINUTE_MILLIS : bucket === 'hour' ? HOUR_MILLIS : DAY_MILLIS
}

/** 向下对齐到桶宽。 */
function alignDown(value: number, width: number): number {
  return Math.floor(value / width) * width
}

/** UTC 当天 00:00 的 epoch 毫秒。 */
function startOfUtcDay(millis: number): number {
  return Math.floor(millis / DAY_MILLIS) * DAY_MILLIS
}

/** UTC 本月 1 日 00:00 的 epoch 毫秒。 */
function startOfUtcMonth(millis: number): number {
  const date = new Date(millis)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
}
