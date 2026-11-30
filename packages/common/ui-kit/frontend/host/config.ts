import { HOST_CONFIG, type AppConfigLike, type AppSettings, type ShellSettingsPort } from '@zjarlin/config-center/shared'
import { onResolverChange, resolveService } from '@zjarlin/cordis-ext/resolver'
import { DEFAULT_APP_CONFIG } from '../../../infra/config-center/frontend/active.ts'
import { DEFAULT_LOGIN_CONFIGURATION } from '../../../infra/config-center/frontend/login.mjs'

/**
 * 宿主配置端口。
 *
 * 页面包（biz/system）不得 import 应用壳的 `@/config`：它们从这里读同一份配置。
 * 实现在 Inversify 容器里绑定 `HOST_CONFIG`（宿主插件 `@zjarlin/config-center/di`
 * 的 `bindShellConfiguration`），本模块只做「从容器取 → 维护 live binding」。
 *
 * 注入的是宿主那份**同一个响应式对象**，所以包内读到的是活状态；容器绑定必须发生在
 * `app.mount()` 之前，之后的每次读取都拿到宿主对象。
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
    menuMode: 'side',
    showFooter: false,
    footer: '',
    login: { ...DEFAULT_LOGIN_CONFIGURATION }
}

export type HostConfigPort = ShellSettingsPort

const fallbackPort: HostConfigPort = {
    appConfig: DEFAULT_APP_CONFIG,
    settings: { ...DEFAULT_SETTINGS },
    settingsSaveState: { value: 'saved' },
    resetSettings: () => {
        Object.assign(fallbackPort.settings, DEFAULT_SETTINGS)
    },
    reloadSettings: async () => { },
    resolveAssetUrl: (value: string) => value
}

const current = (): HostConfigPort => resolveService(HOST_CONFIG) ?? fallbackPort

/** 当前应用配置（宿主 live binding；未装配时是包内默认值）。 */
export let appConfig: AppConfigLike = current().appConfig

/** 当前应用设置（宿主响应式对象）。 */
export let settings: AppSettings = current().settings

/** 应用设置的保存状态：写本地缓存与服务器时分别进入 saving / error。 */
export let settingsSaveState: { value: 'saved' | 'saving' | 'error' } = current().settingsSaveState

onResolverChange(() => {
    const port = current()
    appConfig = port.appConfig
    settings = port.settings
    settingsSaveState = port.settingsSaveState
})

export const resetSettings = (): void => current().resetSettings()

export const reloadSettings = (): Promise<void> => current().reloadSettings()

export const resolveAssetUrl = (value: string): string => current().resolveAssetUrl(value)

export { DEFAULT_APP_CONFIG }
