import type { Context } from '@deepseek-ai/cordis'
import { watchEffect } from 'vue'
import { contribute } from '../../kernel/registry'
import ThemeToggle from './ThemeToggle.vue'
import type { Settings } from '../settings'
import { applyTheme, applyUiStyle, DEFAULT_THEME_COLOR } from '../settings/brand'
import { UiSkinRegistry } from '@zjarlin/ui-overlay/ui-skin'

const hexColor = /^#[0-9a-f]{6}$/i

export default {
  name: 'theme',
  inject: ['std:settings', 'std:layout'],
  apply(ctx: Context) {
    const settings: Settings = ctx.get('std:settings')
    const skins = new UiSkinRegistry()
    ctx.provide('std:ui-skins', skins)
    ctx.effect(() => () => skins.dispose())
    ctx.effect(() =>
      watchEffect(() => {
        // Blender 皮肤下 --el-color-primary 仍取页面主题色：先写到基变量，applyTheme 再按浅/暗主题改 --el-color-primary。
        document.documentElement.style.setProperty(
          '--el-color-primary-base',
          hexColor.test(settings.themeColor) ? settings.themeColor : DEFAULT_THEME_COLOR,
        )
        applyTheme(document.documentElement, settings)
        const requested = settings.uiStyle || 'element-plus'
        // 插件尚未载入时先落回默认皮肤；注册表是响应式的，插件到达后会重新执行并激活它。
        let effective: string | undefined
        if (skins.has(requested)) {
          effective = requested
        } else if (skins.has('element-plus')) {
          effective = 'element-plus'
        }
        applyUiStyle(document.documentElement, effective || requested)
        skins.activate(effective)
      }),
    )
    contribute(ctx, { slot: 'header', id: 'theme', title: '主题', component: ThemeToggle })
  },
}
