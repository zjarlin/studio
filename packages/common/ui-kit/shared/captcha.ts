/**
 * 服务端验证码（Anji 协议）的端口契约。
 *
 * 为什么单独建契约，而不是在组件里 `import request from '@ui-kit/config/axios'`：
 * 登录页是**被复用的**——应用壳、独立预览、Electron sidecar 都会渲染它。页面直接持有
 * 模块级请求单例，等于把「这个页面只能跑在装了 axios 门面的宿主里」写死；换成内存桩或
 * 另一个数据源就得改页面。契约留在 `shared`，HTTP 默认实现在 `backend/di.ts`，
 * 页面只 `requireService(ServerCaptchaService)`。
 *
 * 三个方法返回 `unknown` 是**故意的**：Anji 协议的 `repCode` / `repData` 校验由
 * `features/account/captcha.mjs` 的纯函数完成（有 9 条单测覆盖伪造与半成品响应），
 * 传输层不做「看起来像就放行」的宽松映射。
 */

/** 服务端验证码形态：拼图滑块 / 点选文字。 */
export type CaptchaType = 'blockPuzzle' | 'clickWord'

/** `GET /system/captcha/config` 的校验后结果。 */
export interface CaptchaConfig {
  enabled: boolean
  type: CaptchaType
}

/** 图片坐标系上的一个点（原图 310×155 口径）。 */
export interface CaptchaPoint {
  x: number
  y: number
}

/** 一张已通过形状校验、带本地过期时间的挑战。 */
export interface CaptchaChallenge {
  type: CaptchaType
  token: string
  secretKey?: string
  originalImageBase64: string
  jigsawImageBase64?: string
  wordList?: string[]
  expiresAt: number
}

/** `POST /system/captcha/get` 的请求体。 */
export interface CaptchaChallengeRequest {
  captchaType: CaptchaType
  clientUid?: string
}

/** `POST /system/captcha/check` 的请求体；`pointJson` 可能已按 `secretKey` 加密。 */
export interface CaptchaCheckRequest {
  captchaType: CaptchaType
  pointJson: string
  token: string
}

/** 服务端验证码端口：协议只有「取配置 / 取挑战 / 交作答」三步。 */
export abstract class ServerCaptchaService {
  /** 读服务端开关与形态；响应形状仍由调用方校验。 */
  abstract config(signal?: AbortSignal): Promise<unknown>
  /** 取一张新挑战。 */
  abstract challenge(payload: CaptchaChallengeRequest, signal: AbortSignal): Promise<unknown>
  /** 提交作答；成功响应才产生登录证明。 */
  abstract check(payload: CaptchaCheckRequest, signal: AbortSignal): Promise<unknown>
}
