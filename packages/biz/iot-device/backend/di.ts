import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/ui-kit/shared/http'
import { IOT_DEVICE_SERVICE_TOKEN } from '../shared/index.ts'
import { HttpIotDeviceService } from './http-service.ts'

/**
 * 产品、设备与分类的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@ui-kit/http` 模块门面：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此不需要知道
 * 请求是 axios、fetch 还是内存桩。
 */
@Single(IOT_DEVICE_SERVICE_TOKEN)
export class DeviceHttpProvider extends HttpIotDeviceService {
  constructor(@inject(HOST_REQUEST_CLIENT) request: RequestClient) {
    super(request)
  }
}
