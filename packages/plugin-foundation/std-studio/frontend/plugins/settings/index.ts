import { reactive, shallowRef, watch } from 'vue'
import type { Context } from '@deepseek-ai/cordis'
import { contribute } from '../../kernel/registry'
import SettingsDrawer from './SettingsDrawer.vue'
import { defaultSettings, normalizeSettings, type Settings } from './model'
import { createSettingsPreferences } from './preferences'

export { defaultSettings, normalizeSettings, type Settings } from './model'

const legacyStorageKey = 'studio.settings'
const legacyThemeKey = 'studio.theme'

interface SettingsTab {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly order?: number
  readonly visible?: () => boolean
  readonly component: unknown
}

type SettingsAuth = {
  principal: { value: unknown }
  request(path: string, body?: BodyInit, method?: 'POST' | 'PATCH' | 'PUT'): Promise<unknown>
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

    clearLegacySettings()

    try {
      stored = await auth.request('settings')
      remoteLoaded = true
    } catch (error) {
      console.warn('读取服务器设置失败，将使用默认值并继续同步', error)
    }

    const settings = reactive<Settings>(normalizeSettings(stored, defaultSettings()))
    const preferences = createSettingsPreferences(
      settings,
      (path, body, method) => auth.request(path, body, method),
      { dirty },
    )
    ctx.provide('std:settings', settings)
    // std-studio 不使用 Inversify 容器；设置页签通过 Cordis 服务共享一份响应式目录。
    const tabs = shallowRef<readonly SettingsTab[]>([])
    ctx.provide('std:settings-tabs', {
      tabs,
      register(tab: SettingsTab) {
        tabs.value = [...tabs.value.filter((item) => item.id !== tab.id), tab]
          .sort((left, right) => Number(left.order ?? 0) - Number(right.order ?? 0))
        return () => { tabs.value = tabs.value.filter((item) => item !== tab) }
      },
    })

    ctx.effect(() => {
      const sync = () => { void preferences.sync() }
      const onVisibility = () => {
        if (document.visibilityState === 'visible') {
          sync()
        }
      }
      const stopIdentity = watch(auth.principal, () => { void preferences.load() })
      window.addEventListener('focus', sync)
      document.addEventListener('visibilitychange', onVisibility)
      return () => {
        window.removeEventListener('focus', sync)
        document.removeEventListener('visibilitychange', onVisibility)
        stopIdentity()
        preferences.dispose()
      }
    })

    contribute(ctx, { slot: 'header', id: 'settings', title: '设置中心', component: SettingsDrawer })
  },
}
