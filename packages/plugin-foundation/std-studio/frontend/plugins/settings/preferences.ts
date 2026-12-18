import { watch } from 'vue'
import { defaultSettings, normalizeSettings, type Settings } from './model'

type SettingsMethod = 'POST' | 'PATCH' | 'PUT'
type SettingsRequester = (path: string, body?: BodyInit, method?: SettingsMethod) => Promise<unknown>

/** 设置的服务端同步控制；本地只保留当前页面的响应式状态，持久化由数据库负责。 */
export function createSettingsPreferences(
  settings: Settings,
  request: SettingsRequester,
  options: { dirty?: boolean } = {},
) {
  if (!request) {
    throw new Error('SettingsPersistencePort 未装配，设置中心不能退回浏览器缓存')
  }
  let disposed = false
  let applying = false
  let saving = false
  let dirty = options.dirty === true
  const path = 'settings'

  const snapshot = (): Settings => normalizeSettings({ ...settings }, defaultSettings())

  const apply = (raw: unknown): void => {
    applying = true
    try {
      Object.assign(settings, normalizeSettings(raw, defaultSettings()))
    } finally {
      applying = false
    }
  }

  const load = async (): Promise<void> => {
    if (disposed || saving || dirty) {
      return
    }
    try {
      const raw = await request(path)
      if (!disposed && !saving && !dirty) {
        apply(raw)
      }
    } catch (error) {
      console.warn('读取服务器设置失败，稍后重试', error)
    }
  }

  const save = async (): Promise<void> => {
    if (disposed || saving || !dirty) {
      return
    }
    saving = true
    try {
      while (!disposed && dirty) {
        dirty = false
        try {
          await request(path, JSON.stringify(snapshot()), 'PUT')
        } catch (error) {
          dirty = true
          console.warn('保存设置到服务器失败，稍后重试', error)
          break
        }
      }
    } finally {
      saving = false
    }
  }

  const sync = async (): Promise<void> => {
    if (dirty) {
      await save()
    } else {
      await load()
    }
  }

  const stop = watch(
    settings,
    () => {
      if (applying || disposed) {
        return
      }
      dirty = true
      void save()
    },
    { deep: true, flush: 'sync' },
  )

  return {
    load,
    save,
    sync,
    dispose() {
      disposed = true
      stop()
    },
  }
}
