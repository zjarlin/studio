import { reactive, ref } from 'vue'
import type { AppSettings, AppConfigLike } from './types'
import { DEFAULT_LOGIN_CONFIGURATION } from '../../../config-center/frontend/login.mjs'

/**
 * 宿主配置端口。
 *
 * 页面包（biz/system）不得 import 应用壳的 `@/config`：它们从这里读同一份配置，
 * 宿主在启动时调用 `configureHostConfig()` 注入自己的 `appConfig` / `settings`。
 *
 * 注入的是宿主那份**同一个响应式对象**，所以包内读到的是活状态；
 * `configureHostConfig` 必须在 `app.mount()` 之前调用（模块级 live binding 被重新赋值，
 * 之后的每次 import 读取都拿到宿主对象）。
 */
export const DEFAULT_APP_CONFIG: AppConfigLike = Object.freeze({
  appId: 'application',
  title: '',
  logo: '/logo.svg',
  themeColor: '#409eff',
  locale: 'zh-CN',
  basePath: '/',
  apiBase: '/admin-api',
  // 请求客户端在首次使用时才建（见 `config/axios`）；此时宿主多半已注入真实值，
  // 但未注入的宿主（独立预览、单测、某个包先发请求）也不能崩在 `createRequestClient`
  // 的「dataMode 必须为 demo 或 api」上 —— 缺省按真实后端处理，演示态必须显式声明。
  dataMode: 'api',
  login: { ...DEFAULT_LOGIN_CONFIGURATION },
  showTagsView: true,
  showFooter: false,
  footer: ''
})

export const DEFAULT_SETTINGS: AppSettings = {
  title: '',
  logo: '/logo.svg',
  themeColor: '#409eff',
  dark: false,
  collapsed: false,
  showTagsView: true,
  showTagsIcon: true,
  showLogo: true,
  showBreadcrumb: true,
  uniqueOpened: true,
  showFooter: false,
  footer: '',
  login: { ...DEFAULT_LOGIN_CONFIGURATION }
}

export interface HostConfigPort {
  appConfig: AppConfigLike
  settings: AppSettings
  settingsSaveState: { value: 'saved' | 'saving' | 'error' }
  resetSettings: () => void
  reloadSettings: () => Promise<void>
  resolveAssetUrl: (value: string) => string
}

const fallbackSettings = reactive<AppSettings>({ ...DEFAULT_SETTINGS })
const fallbackSaveState = ref<'saved' | 'saving' | 'error'>('saved')
const fallbackAppConfig: AppConfigLike = { ...DEFAULT_APP_CONFIG }

let port: HostConfigPort = {
  appConfig: fallbackAppConfig,
  settings: fallbackSettings,
  settingsSaveState: fallbackSaveState,
  resetSettings: () => {
    Object.assign(fallbackSettings, DEFAULT_SETTINGS)
  },
  reloadSettings: async () => {},
  resolveAssetUrl: (value: string) => value
}

/** 宿主启动时注入自己的配置端口（settings / appConfig 必须是宿主那份响应式对象）。 */
export function configureHostConfig(next: Partial<HostConfigPort>): void {
  port = { ...port, ...next }
  appConfig = port.appConfig
  settings = port.settings
  settingsSaveState = port.settingsSaveState
}

/** 当前应用配置（宿主对象）。未注入时是包内默认值，保证测试与独立预览可用。 */
export let appConfig: AppConfigLike = fallbackAppConfig

/** 当前应用设置（宿主响应式对象）。 */
export let settings: AppSettings = fallbackSettings

/** 应用设置的保存状态：写本地缓存与服务器时分别进入 saving / error。 */
export let settingsSaveState: { value: 'saved' | 'saving' | 'error' } = fallbackSaveState

export const resetSettings = (): void => port.resetSettings()

export const reloadSettings = (): Promise<void> => port.reloadSettings()

export const resolveAssetUrl = (value: string): string => port.resolveAssetUrl(value)
