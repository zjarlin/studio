import type { RequestClient } from '@zjarlin/http/contract'
import type {
  EntityId,
  EntityInput,
  IotDeviceDataRecord,
  IotDeviceDataService,
} from './index.ts'

/**
 * 遥测数据服务的宿主 HTTP 实现：`/iot/device-data/{page,get,list-by-condition}`。
 *
 * ## 为什么这里**没有** `@Single`
 *
 * `@Single` 是启动期全局清单：容器一构造就把实现绑进去，与插件市场无关。于是
 * 「卸载遥测数据」只会让卡片变回「安装」，容器里那份实现还在，页面照旧能取到数据 ——
 * 热插拔退化成标签变化。
 *
 * 绑定动作归 `../frontend/cordis-plugin.ts` 的市场 Fiber：装 = 绑，卸 = 解绑。
 * 本文件经 `./di` 导出，给不跑市场、装完就不卸的宿主与测试直接用
 * （`new HttpIotDeviceDataService(request)`）。
 *
 * 副作用：`shared/` 从此只剩**类型**级依赖（`@zjarlin/http/contract` 是 type-only），
 * 与「独立 npm 形态的 shared 零宿主运行时依赖」这条边界一致。
 */
export class HttpIotDeviceDataService implements IotDeviceDataService {
  private readonly request: RequestClient

  constructor(request: RequestClient) {
    this.request = request
  }

  getIotDeviceDataPage(params: Record<string, unknown>) {
    return this.request.get({ url: '/iot/device-data/page', params })
  }

  getIotDeviceData(id: EntityId) {
    return this.request.get<IotDeviceDataRecord>({ url: '/iot/device-data/get', params: { id } })
  }

  listIotDeviceDataByCondition(data?: EntityInput) {
    return this.request.post<IotDeviceDataRecord[]>({ url: '/iot/device-data/list-by-condition', data })
  }
}
