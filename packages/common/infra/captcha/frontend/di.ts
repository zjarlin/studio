import type { Context } from '@deepseek-ai/cordis'
import { CompiletimePlugin, Single, type CompiletimePluginManifest } from '@zjarlin/cordis-ext/frontend'
import SliderDialog from './SliderDialog.vue'
import { CaptchaService } from '../shared/index.ts'
import { newChallenge } from '../backend/challenge.ts'

/**
 * 行为验证码的**UI 半边**：本地挑战签发 + 登录页滑块。
 *
 * 这里此前住在 `backend/di.ts`（现已删除：`backend/` 只放纯算法），并从 `@zjarlin/cordis-ext/frontend` 取
 * `CompiletimePlugin` —— 结果是「后端半边 import 前端入口」，`./di` 这个出口
 * 名义上属于谁就说不清了。它服务的是浏览器里的 `CaptchaService`（登录页用
 * `useService(CaptchaService, { optional: true })` 取），因此归前端口。
 *
 * 挑战算法本身仍在 `backend/challenge.ts`：它是无副作用的纯函数，放哪半边都能被
 * 单测直接调用，不构成后端依赖。
 */
export class LocalCaptchaService extends CaptchaService {
    private readonly lifetime = new AbortController()
    readonly dialog = SliderDialog

    issue() {
        return newChallenge(this.lifetime.signal)
    }

    dispose(): void {
        this.lifetime.abort()
    }
}

@Single(CompiletimePlugin)
export class CaptchaCompiletimePlugin extends CompiletimePlugin {
    readonly manifest: CompiletimePluginManifest = {
        name: '行为验证码',
        description: '提供滑块校验与本地挑战签发。'
    }

    override readonly phase = 'before-app' as const
    override readonly enabled = import.meta.env?.VITE_CAPTCHA_ENABLED !== 'false'

    override apply(root: Context): void {
        const service = new LocalCaptchaService()
        root.effect(() => () => service.dispose())
        root.di.bindInstance(CaptchaService, service)
    }
}
