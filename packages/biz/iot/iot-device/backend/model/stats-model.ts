/**
 * IoT 仪表盘统计的响应模型。
 *
 * 字段与冻结 Kotlin `iot-stats` 的四个输出 DTO 对齐。Kotlin 的计数与时间戳都是
 * `Long`，平台 Jackson 把它们序列化成十进制字符串；这里同样不把计数或编号放回
 * JavaScript `number`，避免大数在协议边界被舍入。
 *
 * 坐标在 Kotlin 是 `BigDecimal`，Jackson 输出 JSON number，所以这里保持 `number`。
 */

export interface ProductStats {
  readonly totalCount: string
  readonly normalCount: string
  readonly disabledCount: string
}

export interface DeviceStats {
  readonly totalCount: string
  readonly onlineCount: string
  readonly offlineCount: string
  readonly abnormalCount: string
  readonly unknownCount: string
}

export interface OnlineStats {
  readonly currentOnlineCount: string
  readonly yesterdayOnlineCount: string
}

export interface DeviceMessageStats {
  readonly todayCount: string
  readonly monthCount: string
}

export interface StatsOverview {
  readonly product: ProductStats
  readonly device: DeviceStats
  readonly online: OnlineStats
  readonly message: DeviceMessageStats
}

export interface StatsTimePoint {
  /** 桶起点的 epoch 毫秒；Kotlin `Long` → 十进制字符串。 */
  readonly timestamp: string
  /** 桶内消息数；Kotlin `Long` → 十进制字符串。 */
  readonly count: string
}

export interface DeviceDistributionPoint {
  readonly id: string
  readonly name: string | null
  readonly deviceKey: string | null
  readonly productId: string | null
  readonly productName: string | null
  readonly categoryIds: readonly string[]
  readonly categoryNames: readonly string[]
  readonly longitude: number
  readonly latitude: number
  readonly address: string | null
}

export interface DashboardStats extends StatsOverview {
  readonly messageTrend: readonly StatsTimePoint[]
  readonly deviceDistribution: readonly DeviceDistributionPoint[]
}
