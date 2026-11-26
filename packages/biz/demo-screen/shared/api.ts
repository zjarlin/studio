/**
 * 示例功能包的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@zjarlin/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端问题就消失了。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { DemoConfigService, type DemoConfigVO } from './index.ts'

@Single(DemoConfigService)
export class HttpDemoConfigService extends DemoConfigService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getConfig(signal?: AbortSignal) {
    return this.request.get<DemoConfigVO>({ url: '/system/captcha/config', signal })
  }
}
