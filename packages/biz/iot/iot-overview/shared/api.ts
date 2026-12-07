/** 概览数据统计的 HTTP 默认实现；传输层由宿主绑定到 `HOST_REQUEST_CLIENT`。 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { StatisticsService, type HomeDashboardView } from './index.ts'

@Single(StatisticsService)
export class HttpStatisticsService extends StatisticsService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getDashboard(params: { categoryId?: string | null } = {}) {
    const categoryId = params.categoryId
    if (categoryId === undefined || categoryId === null || categoryId === '') {
      return this.request.get<HomeDashboardView>({ url: '/iot/home/dashboard' })
    }
    return this.request.get<HomeDashboardView>({
      url: '/iot/home/dashboard',
      params: { categoryId },
    })
  }
}
