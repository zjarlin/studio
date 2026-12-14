/**
 * 计算点位的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），页面因此不需要知道请求是 axios 还是桩。
 * 五个方法与后端五条路由一一对应，不做「一资源一套 CRUD」的机械展开：
 *
 * | 方法 | 端点 |
 * | --- | --- |
 * | `page` | `GET /iot/device/computed/page` |
 * | `detail` | `GET /iot/device/computed/detail` |
 * | `save` | `POST /iot/device/computed/save` |
 * | `remove` | `POST /iot/device/computed/delete` |
 * | `test` | `POST /iot/device/computed/test` |
 *
 * `id` 走查询参数（与装配工作台同一取值口径），`deviceId` 在保存体里再给一次 ——
 * 后端两处都用同一个归属判据，前端照抄即可，不必自己决定「以哪个为准」。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { ComputedPointDetail, ComputedPointTestResult, ComputedPointSaveInput } from './computed-point.ts'
import {
  IotComputedPointService,
  type ComputedPointPage,
  type ComputedPointQuery,
  type ComputedPointTestInput,
} from './computed-point-service.ts'

const PREFIX = '/iot/device/computed'

@Single(IotComputedPointService)
export class HttpIotComputedPointService extends IotComputedPointService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  page(deviceId: string, query: ComputedPointQuery = {}) {
    return this.request.get<ComputedPointPage>({
      url: `${PREFIX}/page`,
      params: { id: deviceId, keyword: query.keyword ?? '', pageNo: query.pageNo ?? 1, pageSize: query.pageSize ?? 50 },
    })
  }

  detail(deviceId: string, pointId: string) {
    return this.request.get<ComputedPointDetail>({
      url: `${PREFIX}/detail`,
      params: { id: deviceId, pointId },
    })
  }

  save(input: ComputedPointSaveInput) {
    return this.request.post<ComputedPointDetail>({
      url: `${PREFIX}/save`,
      params: { id: input.deviceId },
      data: input,
    })
  }

  remove(deviceId: string, pointId: string) {
    return this.request.post<{ readonly removed: boolean }>({
      url: `${PREFIX}/delete`,
      params: { id: deviceId },
      data: { pointId },
    })
  }

  test(deviceId: string, input: ComputedPointTestInput) {
    return this.request.post<ComputedPointTestResult>({
      url: `${PREFIX}/test`,
      params: { id: deviceId },
      data: input,
    })
  }
}
