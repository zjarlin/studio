import { reactive, ref } from 'vue'
import type { AppSettings, AppConfigLike } from './types'
import type { ShellSettingsPort } from '../../../config-center/shared/settings.ts'
import { DEFAULT_LOGIN_CONFIGURATION } from '../../../config-center/frontend/login.mjs'
import { DEFAULT_APP_CONFIG, publishAppConfig } from '../../../config-center/frontend/active.ts'
export { appConfig, DEFAULT_APP_CONFIG } from '../../../config-center/frontend/active.ts'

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

export type HostConfigPort = ShellSettingsPort

const fallbackSettings = reactive<AppSettings>({ ...DEFAULT_SETTINGS })
const fallbackSaveState = ref<'saved' | 'saving' | 'error'>('saved')
const fallbackAppConfig: AppConfigLike = { ...DEFAULT_APP_CONFIG }

const fallbackPort: HostConfigPort = {
  appConfig: fallbackAppConfig,
  settings: fallbackSettings,
  settingsSaveState: fallbackSaveState,
  resetSettings: () => {
    Object.assign(fallbackSettings, DEFAULT_SETTINGS)
  },
  reloadSettings: async () => {},
  resolveAssetUrl: (value: string) => value
}

let port = fallbackPort

/** 配置中心在首次读取用户偏好前发布运行期对象，释放后回到独立预览的默认状态。 */
export function bindShellConfiguration(service: HostConfigPort): () => void {
  configureHostConfig(service)
  const active = port
  return () => {
    if (port === active) configureHostConfig(fallbackPort)
  }
}

/** 宿主启动时注入自己的配置端口（settings / appConfig 必须是宿主那份响应式对象）。 */
export function configureHostConfig(next: Partial<HostConfigPort>): void {
  port = { ...port, ...next }
  publishAppConfig(port.appConfig)
  settings = port.settings
  settingsSaveState = port.settingsSaveState
}

/** 当前应用设置（宿主响应式对象）。 */
export let settings: AppSettings = fallbackSettings

/** 应用设置的保存状态：写本地缓存与服务器时分别进入 saving / error。 */
export let settingsSaveState: { value: 'saved' | 'saving' | 'error' } = fallbackSaveState

export const resetSettings = (): void => port.resetSettings()

export const reloadSettings = (): Promise<void> => port.reloadSettings()

export const resolveAssetUrl = (value: string): string => port.resolveAssetUrl(value)
