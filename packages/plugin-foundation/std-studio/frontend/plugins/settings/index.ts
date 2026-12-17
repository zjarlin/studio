import { reactive, watch } from 'vue'
import type { Context } from '@deepseek-ai/cordis'
import { contribute } from '../../kernel/registry'
import SettingsDrawer from './SettingsDrawer.vue'
import { defaultSettings, normalizeSettings, type Settings } from './model'

export { defaultSettings, normalizeSettings, type Settings } from './model'

const storageKey = 'studio.settings'

export default {
  name: 'settings',
  inject: ['std:layout'],
  apply(ctx: Context) {
    let stored: unknown
    try {
      stored = JSON.parse(localStorage.getItem(storageKey) || 'null')
    } catch (error) {
      console.warn('设置读取失败', error)
    }
    const settings = reactive<Settings>(normalizeSettings(stored, defaultSettings()))
    ctx.provide('std:settings', settings)
    ctx.effect(() =>
      watch(settings, (value) => {
        try {
          localStorage.setItem(storageKey, JSON.stringify(value))
        } catch (error) {
          console.warn('设置保存失败', error)
        }
      }),
    )
    contribute(ctx, { slot: 'header', id: 'settings', title: '设置中心', component: SettingsDrawer })
  },
}
