// Anji 验证码协议的纯函数与本地挑战状态机。
//
// 领域类型（形态、坐标点、挑战）唯一事实来源是 `shared/captcha.ts`——它同时也是
// 服务契约的宿主。这里只重导出，不再镜像一份：镜像后「加一个字段」就要改两处，
// 而 `vue-tsc` 因为结构兼容不会报错。
import type {
  CaptchaChallenge,
  CaptchaPoint,
  CaptchaType,
  ServerCaptchaService
} from '../../../shared/captcha.ts'

export type { CaptchaChallenge, CaptchaPoint, CaptchaType, CaptchaConfig } from '../../../shared/captcha.ts'

/** 原图坐标系宽度；手机端按比例缩放后再提交。 */
export const CAPTCHA_WIDTH: number
/** 原图坐标系高度。 */
export const CAPTCHA_HEIGHT: number
/** 一张挑战在本地的最长存活时间（毫秒）。 */
export const CAPTCHA_LIFETIME: number

/** 校验服务端下发的开关与形态；任何不确定的响应都按「配置无效」抛错，不静默关闭验证码。 */
export function parseCaptchaConfig(value: unknown): { enabled: boolean; type: CaptchaType }
/** 把屏幕坐标换算回原图坐标系，并夹在图内。 */
export function scaleCaptchaPoint(x: number, y: number, width: number, height: number): CaptchaPoint
/** 建一次验证码交互；`port` 是服务端口，端点与超时都在里面。 */
export function createCaptchaSession(options: {
  type: CaptchaType
  port: Pick<ServerCaptchaService, 'challenge' | 'check'>
  now?: () => number
  clientUid?: string
}): {
  load(): Promise<CaptchaChallenge>
  verify(points: CaptchaPoint | CaptchaPoint[]): Promise<string>
  cancel(): void
}
