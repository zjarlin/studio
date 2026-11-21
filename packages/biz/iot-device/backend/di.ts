import { Single } from '@zjarlin/cordis-ext/frontend'
import request from '@ui-kit/http'
import { IOT_DEVICE_SERVICE_TOKEN } from '../shared/index.ts'
import { HttpIotDeviceService } from './http-service.ts'

@Single(IOT_DEVICE_SERVICE_TOKEN)
export class DeviceHttpProvider extends HttpIotDeviceService {
  constructor() {
    super(request)
  }
}
