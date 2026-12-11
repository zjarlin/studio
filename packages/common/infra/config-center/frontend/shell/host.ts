import { HOST_CONFIG, type AppConfigLike, type AppSettings, type ShellSettingsPort } from '../../shared/index.ts'
import { getServiceOptional, onResolverChange } from '@zjarlin/cordis-ext/resolver'
import { DEFAULT_APP_CONFIG } from './active.ts'
import { createDefaultSettings, resolveAssetUrl as resolvePreferenceAssetUrl } from './preferences.ts'

/**
 * 配置中心的**消费端门面**（Spring Boot 里 `Environment` 的注入面）。
 *
 * 页面包、布局包与登录包只从这里读配置；`@ui-kit` 不再拥有第二份实现。
 * 实现由 `@zjarlin/config-center/di` 的 `ConfigurationCenterCompiletimePlugin`
 * （`frontend/shell/runtime.ts`）绑定到容器，本模块只做「从容器取 → 维护 live binding」。
 *
 * 注入的是宿主那份**同一个响应式对象**，所以包内读到的是活状态；容器绑定必须发生在
 * `app.mount()` 之前，之后的每次读取都拿到宿主对象。
 *
 * 未装配时（单测、独立预览、截图夹具尚未 bind 的模块求值期）回落到配置中心自己的
 * `DEFAULT_SETTINGS` / `DEFAULT_APP_CONFIG`。这是配置中心的默认 bean，不是第二个实现：
 * 字段清单与 `createShellConfiguration()` 共用 `createDefaultSettings()`。
 */
export const DEFAULT_SETTINGS: AppSettings = createDefaultSettings(DEFAULT_APP_CONFIG)

export type HostConfigPort = ShellSettingsPort

const fallbackPort: HostConfigPort = {
    appConfig: DEFAULT_APP_CONFIG,
    settings: { ...DEFAULT_SETTINGS },
    settingsSaveState: { value: 'saved' },
    resetSettings: () => {
        Object.assign(fallbackPort.settings, DEFAULT_SETTINGS)
    },
    reloadSettings: async () => { },
    resolveAssetUrl: (value: string) => resolvePreferenceAssetUrl(value, DEFAULT_APP_CONFIG.basePath)
}

const current = (): HostConfigPort => getServiceOptional(HOST_CONFIG) ?? fallbackPort

/** 当前应用配置（宿主 live binding；未装配时是配置中心默认值）。 */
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
export type { AppConfigLike, AppSettings, ShellMenuMode } from '../../shared/settings.ts'
