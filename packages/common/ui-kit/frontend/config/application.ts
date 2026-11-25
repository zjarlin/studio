import { reactive, shallowRef, toRaw, watch } from 'vue'
import {
    createShellConfiguration as createConfiguration,
    type SettingsPersistencePort,
    type ShellPlatform
} from '../../../infra/config-center/frontend/application.ts'
import type { BuildConfiguration } from '../../../infra/config-center/frontend/env.ts'
import { mix } from '../utils/color.ts'

export { registerCustomConfig } from '../../../infra/config-center/frontend/application.ts'
export type {
    AppConfig,
    AppSettings,
    ConfigurationCenterService,
    CustomConfig,
    CustomConfigHandle,
    DevToolsConfiguration,
    SettingsPersistencePort,
    ShellConfiguration
} from '../../../infra/config-center/frontend/application.ts'

/** 浏览器适配只负责主题投影、响应式与存储访问。 */
export const browserSettingsPlatform: ShellPlatform = {
    reactive: (value) => reactive(value) as typeof value,
    ref: (value) => shallowRef(value) as { value: typeof value },
    toRaw,
    observe: (value, changed) => watch(value, changed, { deep: true, flush: 'sync' }),
    readCache: (key) => localStorage.getItem(key),
    writeCache: (key, value) => localStorage.setItem(key, value),
    applyTheme(value, icon) {
        const root = document.documentElement
        root.classList.toggle('dark', value.dark)
        root.classList.toggle('light', !value.dark)
        root.style.colorScheme = value.dark ? 'dark' : 'light'
        const primary = /^#[\da-f]{6}$/i.test(value.themeColor) ? value.themeColor : '#409eff'
        root.style.setProperty('--el-color-primary', primary)
        for (const level of [3, 5, 7, 8, 9]) {
            root.style.setProperty(
                `--el-color-primary-light-${level}`,
                mix(value.dark ? '#141414' : '#ffffff', primary, level / 10)
            )
        }
        root.style.setProperty('--el-color-primary-dark-2', mix('#000000', primary, 0.2))
        const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
        if (favicon) favicon.href = icon
    }
}

export function createShellConfiguration(
    build: BuildConfiguration,
    persistence?: SettingsPersistencePort
) {
    return createConfiguration(build, browserSettingsPlatform, persistence)
}
