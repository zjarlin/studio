import { reactive, watch } from 'vue'
import type { Context } from '@deepseek-ai/cordis'
import { contribute } from '../../kernel/registry'
import SettingsDrawer from './SettingsDrawer.vue'
import { defaultSettings, normalizeSettings, type Settings } from './model'
import { createSettingsPreferences } from './preferences'

export { defaultSettings, normalizeSettings, type Settings } from './model'

const legacyStorageKey = 'studio.settings'
const legacyThemeKey = 'studio.theme'
const syncInterval = 2000

type SettingsAuth = {
  principal: { value: unknown }
  request(path: string, body?: BodyInit, method?: 'POST' | 'PATCH' | 'PUT'): Promise<unknown>
}

function readLegacySettings(): unknown {
  try {
    return JSON.parse(localStorage.getItem(legacyStorageKey) || 'null')
  } catch {
    return null
  }
}

function clearLegacySettings(): void {
  try {
    localStorage.removeItem(legacyStorageKey)
    localStorage.removeItem(legacyThemeKey)
  } catch {
    // 浏览器禁用存储时没有遗留数据可清理。
  }
}

export default {
  name: 'settings',
  inject: ['std:layout', 'std:auth'],
  async apply(ctx: Context) {
    const auth = ctx.get('std:auth') as SettingsAuth
    let stored: unknown = null
    let remoteLoaded = false
    let dirty = false

    try {
      stored = await auth.request('settings')
      remoteLoaded = true
    } catch (error) {
      console.warn('读取服务器设置失败，将使用默认值并继续同步', error)
    }

    if (remoteLoaded && stored !== null) {
      clearLegacySettings()
    } else if (remoteLoaded) {
      const legacy = readLegacySettings()
      if (legacy !== null) {
        stored = normalizeSettings(legacy, defaultSettings())
        try {
          await auth.request('settings', JSON.stringify(stored), 'PUT')
          clearLegacySettings()
        } catch (error) {
          dirty = true
          console.warn('迁移旧浏览器设置到服务器失败，稍后重试', error)
        }
      }
    }

    const settings = reactive<Settings>(normalizeSettings(stored, defaultSettings()))
    const preferences = createSettingsPreferences(
      settings,
      (path, body, method) => auth.request(path, body, method),
      { dirty },
    )
    ctx.provide('std:settings', settings)

    ctx.effect(() => {
      const sync = () => { void preferences.sync() }
      const onVisibility = () => {
        if (document.visibilityState === 'visible') {
          sync()
        }
      }
      const timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          sync()
        }
      }, syncInterval)
      const stopIdentity = watch(auth.principal, () => { void preferences.load() })
      window.addEventListener('focus', sync)
      document.addEventListener('visibilitychange', onVisibility)
      return () => {
        window.clearInterval(timer)
        window.removeEventListener('focus', sync)
        document.removeEventListener('visibilitychange', onVisibility)
        stopIdentity()
        preferences.dispose()
      }
    })

    contribute(ctx, { slot: 'header', id: 'settings', title: '设置中心', component: SettingsDrawer })
  },
}
