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

/**
 * 上下行消息按天聚合。
 *
 * 形状是**数组**，每项一个单键对象（键 = 时间戳毫秒，值 = 条数）：
 * 后端直接按 ECharts 的 `[{ts: count}, …]` 序列化，页面用 `.map` / `.find` 读。
 * 早先声明成 `Record<number, number>` 是错的（那是个对象，没有 `.map` / `.find`），
 * 页面代码一直在按数组用 —— 这也是该包长期没进任何 tsconfig program 才没被发现的一处。
 */
export interface IotStatisticsDeviceMessageSummaryRespVO {
  upstreamCounts: Array<Record<number, number>>
  downstreamCounts: Array<Record<number, number>>
}

export abstract class StatisticsService {
  abstract getIotStatisticsSummary(): Promise<IotStatisticsSummaryRespVO>
  abstract getIotStatisticsDeviceMessageSummary(params: {
    startTime: number
    endTime: number
  }): Promise<IotStatisticsDeviceMessageSummaryRespVO>
}
