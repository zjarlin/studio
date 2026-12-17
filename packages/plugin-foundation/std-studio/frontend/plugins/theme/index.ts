import type { Context } from '@deepseek-ai/cordis'
import { watchEffect } from 'vue'
import { contribute } from '../../kernel/registry'
import ThemeToggle from './ThemeToggle.vue'
import type { Settings } from '../settings'
import { applyTheme } from '../settings/brand'
export default {
  name: 'theme',
  inject: ['std:settings', 'std:layout'],
  apply(ctx: Context) {
    const settings: Settings = ctx.get('std:settings')
    ctx.effect(() =>
      watchEffect(() => {
        applyTheme(document.documentElement, settings)
      }),
    )
    contribute(ctx, { slot: 'header', id: 'theme', title: '主题', component: ThemeToggle })
  },
}
