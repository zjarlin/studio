import { reactive, ref, watch } from 'vue'
import {
  createConfigurationCenter,
  readBuildConfiguration,
  type BuildConfiguration,
  type RuntimeConfigurationState
} from '@zjarlin/config-center'
// 登录页配置契约（默认值 + 归一化 + 校验）在 `@zjarlin/config-center`：
// 登录页包与 ui-kit 的配置端口都要用它，放在任一方都会成环。
import { normalizeLoginConfiguration, type LoginConfiguration } from '@zjarlin/config-center'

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
  /** 拾取卡片的编辑器深链；形状由 `utils/devtools.ts` 校验，这里只透传。 */
  editorLink?: unknown
}

/**
 * 构建期变量在**模块求值**时就读取：它们决定存储命名空间与请求基址，
 * 很多模块（auth 的存储键、axios 客户端）在 import 阶段就要用，晚一步都不行。
 */
const build: BuildConfiguration = readBuildConfiguration(import.meta.env)

/**
 * 运行期默认值 = 后端允许覆盖的字段白名单。
 *
 * 键集合决定后端能不能改（漏写的键后端下发也不生效）；这里的默认值决定
 * 「拿不到后端配置时长什么样」。标题兜底取构建期 `VITE_APP_TITLE`。
 */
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
 * 与 index signature 取交集是为了能直接注入 `@ui-kit/host` 的 `AppConfigLike`。
 */
export const appConfig: AppConfig & Record<string, unknown> = composeAppConfig(runtimeDefaults())

let center: RuntimeConfigurationState | undefined
let initialization: Promise<AppConfig & Record<string, unknown>> | undefined

/**
 * 拉取后端运行期配置并就地更新 `appConfig` 与 `settings`。
 *
 * 幂等；`main.ts` 必须 `await` 它，且在 `createApp()`/`mount()` 之前 ——
 * DevTools 钩子只有 3 秒窗口，`document.title` 也要用下发后的标题。
 */
export const initializeConfigurationCenter = (): Promise<AppConfig & Record<string, unknown>> => {
  initialization ??= (async () => {
    center = createConfigurationCenter({
      build,
      defaults: runtimeDefaults()
      // `login` 的归一化器由配置中心内置（契约在 `@zjarlin/config-center` 的 `login.mjs`）：
      // 嵌套结构浅拷贝补不出子字段，所以宿主不用自己传。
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
    // 远端值恰好等于默认值时 watch 不会触发，首帧就会没有主色与 favicon。
    reflectSettings(settings)
    return appConfig
  })()
  return initialization
}

/** 配置中心的原始状态（`source` / `error`）；排障用，业务代码只读 `appConfig`。 */
export const configurationCenterState = (): RuntimeConfigurationState | undefined => center

export interface AppSettings {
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

// 默认值必须是**函数**：运行期配置在模块求值之后才到，写成常量会把默认品牌固化成"默认"。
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
    const result = { ...fallback }
    for (const key of Object.keys(fallback) as (keyof AppSettings)[]) {
      if (key === 'login') {
        continue
      }
      if (typeof values[key] === typeof fallback[key]) {
        Object.assign(result, { [key]: values[key] })
      }
    }
    result.login = normalizeLoginConfiguration(values.login, fallback.login)
    return result
  } catch (error) {
    console.warn('无法读取应用偏好，将使用默认配置。', error)
    return fallback
  }
}

/** 用户偏好（按 `appId` 隔离持久化）。 */
export const settings = reactive<AppSettings>(defaults())
export const settingsSaveState = ref<'saved' | 'error'>('saved')

export const resetSettings = () => {
  Object.assign(settings, defaults(), { login: { ...appConfig.login } })
}

// 本地图片跟随部署前缀；外部图片和内嵌图片保持原地址。
export const resolveAssetUrl = (value: string): string => {
  if (/^(https?:\/\/|data:image\/|blob:)/i.test(value)) {
    return value
  }
  return `${appConfig.basePath}${value.replace(/^\/+/, '')}`
}

const mixColor = (color: string, target: number, weight: number) => {
  const channels = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(color.slice(offset, offset + 2), 16)
    return Math.round(channel + (target - channel) * weight)
      .toString(16)
      .padStart(2, '0')
  })
  return `#${channels.join('')}`
}

/**
 * 把偏好投影到 document（暗色类、主色 CSS 变量、favicon），并持久化。
 *
 * 抽成具名函数而不是只放在 watch 里：初始化完成时需要显式调一次 ——
 * 「后端下发值恰好等于默认值」时 watch 不会触发，首帧就没有主色与 favicon。
 */
const reflectSettings = (value: AppSettings): void => {
  const root = document.documentElement
  root.classList.toggle('dark', value.dark)
  root.style.colorScheme = value.dark ? 'dark' : 'light'
  const primary = /^#[\da-f]{6}$/i.test(value.themeColor) ? value.themeColor : '#409eff'
  root.style.setProperty('--el-color-primary', primary)
  for (const level of [3, 5, 7, 8, 9]) {
    const color = mixColor(primary, value.dark ? 20 : 255, level / 10)
    root.style.setProperty(`--el-color-primary-light-${level}`, color)
  }
  root.style.setProperty('--el-color-primary-dark-2', mixColor(primary, 0, 0.2))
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

watch(settings, reflectSettings, { deep: true, flush: 'sync' })
