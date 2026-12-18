import { reactive, shallowRef, toRaw, watch } from 'vue'
import {
    createShellConfiguration as createConfiguration,
    type SettingsPersistencePort,
    type ShellPlatform
} from './application.ts'
// `BuildConfiguration` 是 `frontend/app-config/env.ts` 的构建期形状，**不在** `shared/` 的契约里
// （`shared/index.ts` 只是 type-only 地引它来判断 `ConfigurationCenterInput`）。
// 从 `shared` 导入会得到 TS2459「声明在本地但未导出」。
import type { BuildConfiguration } from '../app-config/env.ts'
import { mix } from '@zjarlin/ui-foundation/style/color'

export { registerCustomConfig } from './application.ts'
export type {
    AppConfig,
    AppSettings,
    ConfigurationCenterService,
    CustomConfig,
    CustomConfigHandle,
    DevToolsConfiguration,
    SettingsPersistencePort,
    ShellConfiguration
} from './application.ts'

/** 浏览器适配只负责主题投影、响应式与存储访问。 */
export const browserSettingsPlatform: ShellPlatform = {
    reactive: (value) => reactive(value) as typeof value,
    ref: (value) => shallowRef(value) as { value: typeof value },
    toRaw,
    observe: (value, changed) => watch(value, changed, { deep: true, flush: 'sync' }),
    readCache: (key) => localStorage.getItem(key),
    writeCache: (key, value) => localStorage.setItem(key, value),
    removeCache: (key) => localStorage.removeItem(key),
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
    persistence: SettingsPersistencePort
) {
    return createConfiguration(build, browserSettingsPlatform, persistence)
}
