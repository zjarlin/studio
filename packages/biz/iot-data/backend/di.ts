import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/ui-kit/shared/http'
import {
  IOT_DEVICE_DATA_SERVICE,
  IOT_DEVICE_DATA_SERVICE_NAME,
  type EntityId,
  type EntityInput,
  type IotDeviceDataRecord,
  type IotDeviceDataService,
} from '../shared/index.ts'

/** 设备遥测 HTTP 实现；传输从容器取宿主绑定的那一份。 */
@Single(IOT_DEVICE_DATA_SERVICE)
export class HttpIotDeviceDataService implements IotDeviceDataService<IotDeviceDataRecord> {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {}

  getIotDeviceDataPage(params: Record<string, unknown>) {
    return this.request.get({ url: '/iot/device-data/page', params })
  }

  getIotDeviceData(id: EntityId) {
    return this.request.get({ url: '/iot/device-data/get', params: { id } })
  }

  listIotDeviceDataByCondition(data?: EntityInput) {
    return this.request.post({ url: '/iot/device-data/list-by-condition', data })
  }
}
