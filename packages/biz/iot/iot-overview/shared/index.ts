/**
 * IoT 概览（首页大屏）的数据契约。
 *
 * 大屏只读、只做展示，所以这里没有写入方法；换演示数据时替换
 * `StatisticsService` 的实现即可，页面不用改。
 */

/** 设备五态计数；值沿用契约 DTO 的十进制字符串，避免大数精度问题。 */
export interface DeviceStatusCountView {
  readonly total: string
  readonly state0: string
  readonly state1: string
  readonly state2: string
  readonly state3: string
  readonly state4: string
}

/** 活跃告警概览（与设备数据五态正交的维度）。 */
export interface AlarmOverviewView {
  readonly activeCount: number
  /** 活跃告警涉及的去重设备数（device_id 为空的告警不计）。 */
  readonly deviceCount: number
  /** 按 alarm_level 原文分组的告警条数。 */
  readonly countsByLevel: Readonly<Record<string, number>>
}

/**
 * `GET /iot/home/dashboard` 的响应。
 *
 * 旧 VO 里的 `deviceMessageCount` 与上下行消息趋势在本仓没有生产者，已从页面与
 * 契约里删除，避免「接口在调、数字永远为 0」的误导。
 */
export interface HomeDashboardView {
  readonly productCategoryCount: number
  readonly productCount: number
  readonly deviceCategoryCount: number
  readonly deviceCount: number
  readonly productTodayCount: number
  readonly deviceTodayCount: number
  readonly productCountsByCategory: Readonly<Record<string, number>>
  readonly deviceCountsByCategory: Readonly<Record<string, number>>
  readonly deviceStatus: DeviceStatusCountView
  readonly alarm: AlarmOverviewView
}

export abstract class StatisticsService {
  abstract getDashboard(params?: { categoryId?: string | null }): Promise<HomeDashboardView>
}
