/** 概览数据统计的 HTTP 默认实现；传输层由宿主绑定到 `HOST_REQUEST_CLIENT`。 */
import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/ui-kit/shared/http'
import {
  StatisticsService,
  type IotStatisticsDeviceMessageSummaryRespVO,
  type IotStatisticsSummaryRespVO
} from '../shared/index.ts'

@Single(StatisticsService)
export class HttpStatisticsService extends StatisticsService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getIotStatisticsSummary() {
    return this.request.get<IotStatisticsSummaryRespVO>({ url: '/iot/statistics/get-summary' })
  }

  getIotStatisticsDeviceMessageSummary(params: { startTime: number; endTime: number }) {
    return this.request.get<IotStatisticsDeviceMessageSummaryRespVO>({
      url: '/iot/statistics/get-log-summary',
      params
    })
  }
}
