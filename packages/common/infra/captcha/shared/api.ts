// 服务端验证码的 HTTP 默认实现。
//
// 它住 `shared/` 而不是 `backend/`：这个文件两侧编译同一份代码（浏览器与 Node 都要能用
// 「换数据源只换 provider」的注入点），`backend/` 在本仓只表示服务端半边（ORM/Controller/迁移）。
//
// **前端内核插件不在这里**，它们住 `frontend/di.ts`。分成两个文件是因为两侧的
// 可装载语义不同：本文件是「一条服务实现」（`HttpServerCaptchaService`，构造期
// `@inject(HOST_REQUEST_CLIENT)`），前端那几个是「端口绑定 + 装进 Vue」的内核插件。
//
// `exports['./di']` 只能有一条，所以包根 `di.ts` 把两边都 re-export 出来：
// 宿主真实注册模块（`ui/src/host/registrations.ts`） 读导出表，一次 import 就同时见到这两批 `@Single`。
// 千万不要把某一侧藏进另一侧 —— 他们的装配条件不同（本文件要求请求端口已绑，
// 前端插件只要求容器存在）。
//
// 请求门面本身已拆成独立包 `@zjarlin/http`（`./contract` 端口 / `./client` axios 实现），
// 本包只消费 `HOST_REQUEST_CLIENT` 契约。但登录页被独立预览与 sidecar 复用，页面不能直接持有
// 模块级请求单例，所以这里给出一份可被 宿主真实注册模块（`ui/src/host/registrations.ts`） 自动装载的实现：
// 宿主装上本包，`useService` 就有东西可用。
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import {
  ServerCaptchaService,
  type CaptchaChallengeRequest,
  type CaptchaCheckRequest
} from './server-captcha.ts'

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
