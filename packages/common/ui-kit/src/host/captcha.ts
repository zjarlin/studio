/**
 * 宿主验证码端口。
 *
 * 验证码控件（滑块 / 点选）是通用的登录部件，但它的两张接口 `/system/captcha/get`
 * 与 `/system/captcha/check` 属于宿主后端的认证契约，不是界面逻辑。控件下沉到
 * ui-kit 之后只声明这两个方法；宿主在启动时注入自己的 API 模块。
 *
 * 未注入时**直接抛错**，不做静默兜底：验证码失效会让登录在无提示的情况下通过，
 * 比起「装不上」，静默降级是更糟的失败模式。
 */
export interface CaptchaCodeRequest {
  captchaType: string
}

/** `repCode === '0000'` 表示成功；其余字段由后端验证码实现决定，控件只透传。 */
export interface CaptchaCodeResponse {
  repCode: string
  repMsg?: string
  repData?: {
    originalImageBase64: string
    jigsawImageBase64: string
    token: string
    secretKey: string
    [key: string]: unknown
  }
  [key: string]: unknown
}

export interface CaptchaCheckRequest {
  captchaType: string
  pointJson: string
  token: string
}

export interface CaptchaCheckResponse {
  repCode: string
  repMsg?: string
  [key: string]: unknown
}

export interface HostCaptchaPort {
  code: (data: CaptchaCodeRequest) => Promise<CaptchaCodeResponse>
  check: (data: CaptchaCheckRequest) => Promise<CaptchaCheckResponse>
}

const notConfigured = (): never => {
  throw new Error('[@ui-kit/host] 验证码接口未注入：宿主需先调用 configureHostCaptcha()')
}

let port: HostCaptchaPort = { code: notConfigured, check: notConfigured }

export function configureHostCaptcha(next: HostCaptchaPort): void {
  port = next
}

/** 与宿主验证码接口同形的门面；控件只认这一份。 */
export const captcha: HostCaptchaPort = {
  code: (data) => port.code(data),
  check: (data) => port.check(data)
}
