import { Single } from '@zjarlin/cordis-ext/frontend'
import request from '@ui-kit/http'
import {
  IOT_DEVICE_DATA_SERVICE,
  IOT_DEVICE_DATA_SERVICE_NAME,
  type EntityId,
  type EntityInput,
  type IotDeviceDataRecord,
  type IotDeviceDataService,
} from '../shared/index.ts'

/** 设备遥测 HTTP 实现，传输由宿主配置。 */
@Single(IOT_DEVICE_DATA_SERVICE)
export class HttpIotDeviceDataService implements IotDeviceDataService<IotDeviceDataRecord> {
  getIotDeviceDataPage(params: Record<string, unknown>) {
    return request.get({ url: '/iot/device-data/page', params })
  }

  getIotDeviceData(id: EntityId) {
    return request.get({ url: '/iot/device-data/get', params: { id } })
  }

  listIotDeviceDataByCondition(data?: EntityInput) {
    return request.post({ url: '/iot/device-data/list-by-condition', data })
  }
}
