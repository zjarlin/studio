// ui-kit 自己的 HTTP 默认实现。
//
// 本包导出 `./http` 门面，因此门禁的服务契约规则不会要求它「有 shared + di」；但登录页
// 被独立预览与 sidecar 复用，页面不能直接持有模块级请求单例，所以这里同样给出一份
// 可被 `virtual:cordis-plugins` 自动装载的实现：宿主装上本包，`requireService` 就有东西可用。
import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '../shared/http.ts'
import {
  ServerCaptchaService,
  type CaptchaChallengeRequest,
  type CaptchaCheckRequest
} from '../shared/captcha.ts'

/** 取配置是登录前的探测，不值得让用户等满 20 秒。 */
const CONFIG_TIMEOUT = 15_000
/** 挑战与作答走同一张图，超时放宽一档，弱网下仍能完成一次。 */
const CHALLENGE_TIMEOUT = 20_000

@Single(ServerCaptchaService)
export class HttpServerCaptchaService extends ServerCaptchaService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  config(signal?: AbortSignal) {
    return this.request.get<unknown>({
      url: '/system/captcha/config',
      signal: signal && AbortSignal.any([signal, AbortSignal.timeout(CONFIG_TIMEOUT)])
    })
  }

  challenge(payload: CaptchaChallengeRequest, signal: AbortSignal) {
    return this.request.postOriginal({
      url: '/system/captcha/get',
      data: payload,
      signal: AbortSignal.any([signal, AbortSignal.timeout(CHALLENGE_TIMEOUT)])
    })
  }

  check(payload: CaptchaCheckRequest, signal: AbortSignal) {
    return this.request.postOriginal({
      url: '/system/captcha/check',
      data: payload,
      signal: AbortSignal.any([signal, AbortSignal.timeout(CHALLENGE_TIMEOUT)])
    })
  }
}
