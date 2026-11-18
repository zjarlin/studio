import { reactive, ref, watch } from 'vue'
import {
  createConfigurationCenter,
  normalizeLoginConfiguration,
  type BuildConfiguration,
  type LoginConfiguration,
  type RuntimeConfigurationState
} from '../../../config-center/frontend/index.ts'
import { normalizePreferences, resolveAssetUrl as resolvePreferenceAssetUrl } from '../utils/preferences.ts'
import { mix } from '../utils/color.ts'

export interface AppConfig {
  // 构建期字段：`vite build` 时固化，运行期不可改。
  appId: string
  basePath: string
  apiBase: string
  dataMode: 'demo' | 'api'
  runtimeConfigPath: string
  // 运行期字段：后端 `GET <apiBase>/system/app-config` 下发，缺失时用内置默认值。
  title: string
  logo: string
  themeColor: string
  locale: string
  showTagsView: boolean
  showFooter: boolean
  footer: string
  login: LoginConfiguration
  devtools?: DevToolsConfiguration
}

export interface DevToolsConfiguration {
  enabled?: boolean
  roles?: string[]
  /** 拾取卡片的编辑器深链；形状由 `@ui-kit/utils/devtools` 校验，这里只透传。 */
  editorLink?: unknown
}

export type AppSettings = {
  login: LoginConfiguration
  title: string
  logo: string
  themeColor: string
  dark: boolean
  collapsed: boolean
  showTagsView: boolean
  showTagsIcon: boolean
  showLogo: boolean
  showBreadcrumb: boolean
  uniqueOpened: boolean
  showFooter: boolean
  footer: string
}

/** 创建独立应用壳配置；宿主注入端口后再初始化，卸载时停止偏好监听。 */
export function createShellConfiguration(build: BuildConfiguration) {
  const runtimeDefaults = (): Record<string, unknown> => ({
    title: build.title,
    logo: '/logo.svg',
    themeColor: '#409eff',
    locale: 'zh-CN',
    showTagsView: true,
    showFooter: false,
    footer: '',
    login: normalizeLoginConfiguration(undefined),
    devtools: { enabled: true, roles: ['super_admin'] } satisfies DevToolsConfiguration
  })

  const composeAppConfig = (runtime: Record<string, unknown>): AppConfig & Record<string, unknown> =>
    ({
      ...runtime,
      // 构建期字段永远以 Vite 变量为准：后端不该能改存储命名空间与 API 地址。
      appId: build.appId,
      basePath: build.basePath,
      apiBase: build.apiBase,
      dataMode: build.dataMode,
      runtimeConfigPath: build.runtimeConfigPath,
      login: normalizeLoginConfiguration(runtime.login)
    }) as AppConfig & Record<string, unknown>

  /**
   * 应用配置（构建期 + 运行期）。
   *
   * 是**可变对象**而不是 `Object.freeze` 出来的常量：模块求值时先放默认值，
   * `initializeConfigurationCenter()` 落定后再就地填入后端下发值。
   * 这么安排是因为 import 阶段就有模块要读 `appId` / `apiBase`（见上面的 `build`），
   * 而换成一个 `undefined` 的导出会让它们在求值瞬间直接崩掉。
   */
  // 与 index signature 取交集：页面包通过 `@ui-kit/host` 读的是 `AppConfigLike`，
  // 那个形状带 `[key: string]: unknown`，这样注入时不需要再转一次类型。
  const appConfig: AppConfig & Record<string, unknown> = composeAppConfig(runtimeDefaults())

  let center: RuntimeConfigurationState | undefined
  let initialization: Promise<AppConfig & Record<string, unknown>> | undefined

  /**
   * 读取构建期变量、拉取后端配置、就地更新 `appConfig` 与 `settings`。
   *
   * 幂等：重复调用返回第一次的 Promise。`main.ts` 必须 `await` 它，且要在
   * `createApp()`/`mount()` 之前 —— DevTools 钩子只有 3 秒窗口，`document.title`
   * 也要用下发后的标题。
   */
  const initializeConfigurationCenter = (): Promise<AppConfig & Record<string, unknown>> => {
    initialization ??= (async () => {
      center = createConfigurationCenter({
        build,
        // `login` 是嵌套结构：浅拷贝补不出子字段，归一化器由配置中心内置
        // （见 `@zjarlin/config-center` 的 `login.mjs`），宿主不再重复传一遍。
        defaults: runtimeDefaults()
      })
      await center.load()
      if (center.source === 'fallback') {
        // 配置接口不可用不是致命错误：品牌回落默认值，页面照常渲染。
        console.warn(
          '[config] 未能获取运行期配置，已使用内置默认值。',
          center.error instanceof Error ? center.error.message : center.error
        )
      }
      Object.assign(appConfig, composeAppConfig(center.value))
      Object.assign(settings, readSettings())
      // `Object.assign` 改的是同一批键时 deep watch 仍会触发；但「远端值与默认值相同」时
      // 触发与否取决于 Vue 的差异判断，主题首帧不能靠它，所以这里显式刷一次。
      reflectSettings(settings)
      return appConfig
    })()
    return initialization
  }

  /** 配置中心的原始状态（`source` / `error`）；排障用，业务代码只读 `appConfig`。 */
  const configurationCenterState = (): RuntimeConfigurationState | undefined => center

  const storageKey = (): string => `admin-shell:${appConfig.appId}:settings:v1`

  const defaults = (): AppSettings => ({
    login: { ...appConfig.login },
    title: appConfig.title,
    logo: appConfig.logo,
    themeColor: appConfig.themeColor,
    dark: false,
    collapsed: false,
    showTagsView: appConfig.showTagsView,
    showTagsIcon: true,
    showLogo: true,
    showBreadcrumb: true,
    uniqueOpened: true,
    showFooter: appConfig.showFooter,
    footer: appConfig.footer
  })

  const readSettings = (): AppSettings => {
    const fallback = defaults()
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey()) || 'null')
      if (!saved || typeof saved !== 'object') {
        return fallback
      }
      const values = saved as Record<string, unknown>
      const result = normalizePreferences(saved, fallback)
      result.login = normalizeLoginConfiguration(values.login, fallback.login)
      return result
    } catch (error) {
      console.warn('无法读取应用偏好，将使用默认配置。', error)
      return fallback
    }
  }

  /** 用户偏好（按 `appId` 隔离持久化）。 */
  const settings = reactive<AppSettings>(defaults())
  const settingsSaveState = ref<'saved' | 'error'>('saved')

  const resetSettings = () => {
    Object.assign(settings, defaults(), { login: { ...appConfig.login } })
  }

  // 本地图片跟随部署前缀；外部图片和内嵌图片保持原地址。
  const resolveAssetUrl = (value: string): string => resolvePreferenceAssetUrl(value, appConfig.basePath)

  /**
   * 把偏好投影到 document（暗色类、主色 CSS 变量、favicon），并持久化。
   *
   * 抽成具名函数而不是只放在 watch 里：初始化完成时需要显式调一次 ——
   * 「后端下发值恰好等于默认值」时 watch 不会触发，首帧就会没有主色与 favicon。
   */
  const reflectSettings = (value: AppSettings): void => {
    const root = document.documentElement
    root.classList.toggle('dark', value.dark)
    // scada-ui 的白天皮肤以 .light 为开关（:root 是深色基线）；宿主主题切换时同步。
    root.classList.toggle('light', !value.dark)
    root.style.colorScheme = value.dark ? 'dark' : 'light'
    const primary = /^#[\da-f]{6}$/i.test(value.themeColor) ? value.themeColor : '#409eff'
    root.style.setProperty('--el-color-primary', primary)
    for (const level of [3, 5, 7, 8, 9]) {
      const color = mix(value.dark ? '#141414' : '#ffffff', primary, level / 10)
      root.style.setProperty(`--el-color-primary-light-${level}`, color)
    }
    root.style.setProperty('--el-color-primary-dark-2', mix('#000000', primary, 0.2))
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (favicon) {
      favicon.href = resolveAssetUrl(value.logo || appConfig.logo)
    }
    try {
      localStorage.setItem(storageKey(), JSON.stringify(value))
      settingsSaveState.value = 'saved'
    } catch (error) {
      settingsSaveState.value = 'error'
      console.warn('无法保存应用偏好，本次设置仅在当前页面生效。', error)
    }
  }

  const dispose = watch(settings, reflectSettings, { deep: true, flush: 'sync' })

  return {
    appConfig,
    settings,
    settingsSaveState,
    resetSettings,
    resolveAssetUrl,
    initializeConfigurationCenter,
    configurationCenterState,
    dispose
  }
}
