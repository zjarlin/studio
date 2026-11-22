import type { Context } from '@deepseek-ai/cordis'
import { CompiletimePlugin, Single, type CompiletimePluginManifest } from '@zjarlin/cordis-ext/frontend'
import { newChallenge } from './challenge.ts'
import { CaptchaService } from '../shared/index.ts'
import SliderDialog from '../frontend/SliderDialog.vue'

@Single(CaptchaService)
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
    id: 'host/captcha',
    name: '行为验证码',
    description: '提供滑块校验与本地挑战签发。',
    category: 'platform',
    publisher: '内置平台'
  }

  override readonly phase = 'before-app' as const

  override apply(root: Context): void {
    const service = root.di.get(LocalCaptchaService)
    root.effect(() => () => service.dispose())
  }
}
