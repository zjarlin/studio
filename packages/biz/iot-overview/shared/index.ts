/**
 * IoT 概览（首页大屏）的数据契约。
 *
 * 大屏只读、只做展示，所以这里没有写入方法；换演示数据时替换
 * `StatisticsService` 的实现即可，页面不用改。
 */

/** 顶部四个指标卡与设备在线/离线/未激活的分布。 */
export interface IotStatisticsSummaryRespVO {
  productCategoryCount: number
  productCount: number
  deviceCount: number
  deviceMessageCount: number
  productCategoryTodayCount: number
  productTodayCount: number
  deviceTodayCount: number
  deviceMessageTodayCount: number
  deviceOnlineCount: number
  deviceOfflineCount: number
  deviceInactiveCount: number
  productCategoryDeviceCounts: Record<string, number>
}

/** 上下行消息按天聚合；键是时间戳（毫秒）。 */
export interface IotStatisticsDeviceMessageSummaryRespVO {
  upstreamCounts: Record<number, number>
  downstreamCounts: Record<number, number>
}

export abstract class StatisticsService {
  abstract getIotStatisticsSummary(): Promise<IotStatisticsSummaryRespVO>
  abstract getIotStatisticsDeviceMessageSummary(params: {
    startTime: number
    endTime: number
  }): Promise<IotStatisticsDeviceMessageSummaryRespVO>
}
