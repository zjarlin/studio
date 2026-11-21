import { reactive, ref, toRaw, watch } from 'vue'
import type { Context } from '@deepseek-ai/cordis'
import {
  createConfigurationCenter,
  normalizeApiBase,
  normalizeDevToolsConfiguration,
  normalizeLoginConfiguration,
  normalizeThemeColor,
  type BuildConfiguration,
  type LoginConfiguration,
  type RuntimeConfigurationState
} from '../../../config-center/frontend/index.ts'
import type {
  ConfigurationCenterService,
  CustomConfig,
  CustomConfigHandle,
} from '../../../config-center/shared/index.ts'
import { normalizePreferences, resolveAssetUrl as resolvePreferenceAssetUrl } from '../utils/preferences.ts'
import { mix } from '../utils/color.ts'

export interface AppConfig {
  // 启动引导字段；运行期 API 地址允许由后端覆盖。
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

/** 登录用户偏好的远端读写端口；由宿主注入，未提供时只使用本地缓存。 */
export interface SettingsPersistencePort {
  load(): Promise<Record<string, unknown> | null>
  /** `identity` 是前端缓存的隔离键；身份已变化时宿主应丢弃这次写入。 */
  save(value: Record<string, unknown>, identity: string): Promise<void>
  /** 本地缓存的隔离键；用于同浏览器多账号互不串偏好。缺省按应用隔离。 */
  cacheKey?: () => string
}

export type { ConfigurationCenterService, CustomConfig, CustomConfigHandle }

/** 业务插件把配置注册到宿主设置中心，并把注册绑定到当前 Cordis Fiber。 */
export function registerCustomConfig<T extends Record<string, unknown>>(
  ctx: Context,
  config: CustomConfig<T>,
): CustomConfigHandle<T> {
  return ctx.get('host:configuration').registerCustomConfig(ctx, config)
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
export function createShellConfiguration(
  build: BuildConfiguration,
  persistence?: SettingsPersistencePort,
) {
  const configuredDefaults = build.runtimeDefaults ?? {}
  const stringDefault = (key: string, fallback: string): string =>
    typeof configuredDefaults[key] === 'string' ? (configuredDefaults[key] as string) : fallback
  const booleanDefault = (key: string, fallback: boolean): boolean =>
    typeof configuredDefaults[key] === 'boolean' ? (configuredDefaults[key] as boolean) : fallback
  const defaultDevtools = { enabled: true, roles: ['super_admin'] } satisfies DevToolsConfiguration

  const runtimeDefaults = (): Record<string, unknown> => ({
    apiBase: build.apiBase,
    title: build.title,
    logo: stringDefault('logo', '/logo.svg'),
    themeColor: normalizeThemeColor(configuredDefaults.themeColor, '#409eff'),
    locale: stringDefault('locale', 'zh-CN'),
    showTagsView: booleanDefault('showTagsView', true),
    showFooter: booleanDefault('showFooter', false),
    footer: stringDefault('footer', ''),
    login: normalizeLoginConfiguration(configuredDefaults.login),
    devtools: normalizeDevToolsConfiguration(configuredDefaults.devtools, defaultDevtools)
  })

  const composeAppConfig = (runtime: Record<string, unknown>): AppConfig & Record<string, unknown> =>
    ({
      ...runtime,
      // 存储命名空间和产物路径仍由构建期决定，API 地址允许由运行期配置覆盖。
      appId: build.appId,
      basePath: build.basePath,
      apiBase: normalizeApiBase(runtime.apiBase, build.apiBase),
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
      // `Object.assign` 改的是同一批键时 deep watch 仍会触发；但「远端值与默认值相同」时
      // 触发与否取决于 Vue 的差异判断，主题首帧不能靠它，所以这里显式刷一次。
      reflectSettings(settings)
      return appConfig
    })()
    return initialization
  }

  /** 配置中心的原始状态（`source` / `error`）；排障用，业务代码只读 `appConfig`。 */
  const configurationCenterState = (): RuntimeConfigurationState | undefined => center

  const identityOf = (): string => persistence?.cacheKey?.() ?? 'shared'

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

  const readLocalSettings = (identity: string): Record<string, unknown> => {
    const fallback = defaults()
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey(identity)) || 'null')
      return saved && typeof saved === 'object' && !Array.isArray(saved)
        ? saved as Record<string, unknown>
        : fallback
    } catch (error) {
      console.warn('无法读取应用偏好，将使用默认配置。', error)
      return fallback
    }
  }

  /** 用户偏好（按 `appId` 隔离持久化）。 */
  const settings = reactive<AppSettings>(defaults())
  const settingsSaveState = ref<'saved' | 'saving' | 'error'>('saved')
  const customSettings = reactive<Record<string, Record<string, unknown>>>({})
  // 配置中心可能先于业务插件初始化；未注册命名空间暂存在这里，插件到货后再归一化接管。
  const storedCustomSettings = Object.create(null) as Record<string, unknown>
  const customHandles = new Map<string, CustomConfigHandle>()
  const customConfigs = new Map<string, CustomConfig<Record<string, unknown>>>()

  /**
   * 注册一个业务插件的设置命名空间。
   *
   * 插件只拿到自己那段配置，不需要知道设置中心如何防抖、如何按用户隔离或保存到哪。
   * 命名空间必须唯一；重复注册直接抛错，避免两个插件互相覆盖。
   */
  const customConfig = <T extends Record<string, unknown>>(
    namespace: CustomConfig<T>,
  ): CustomConfigHandle<T> => {
    const { id, defaults: fallback } = namespace
    if (customConfigs.has(id)) {
      throw new Error(`设置命名空间重复注册：${id}`)
    }
    const previousSuppressPersist = suppressPersist
    suppressPersist = true
    try {
      const definition: CustomConfig<Record<string, unknown>> = {
        id,
        defaults: { ...fallback },
        normalize: namespace.normalize
          ? (raw, defaults) => namespace.normalize?.(raw, defaults as T) as Record<string, unknown>
          : undefined,
      }
      const normalize = (raw: unknown): T => {
        if (definition.normalize) return definition.normalize(raw, fallback) as T
        return normalizePreferences(raw, fallback)
      }
      customConfigs.set(id, definition)
      const saved = Object.hasOwn(storedCustomSettings, id) ? storedCustomSettings[id] : undefined
      customSettings[id] = normalize(saved)
      delete storedCustomSettings[id]
      let active = true
      const handle: CustomConfigHandle<T> = {
        id,
        get value() {
          return (customSettings[id] ?? fallback) as Readonly<T>
        },
        update(patch) {
          if (!active) return
          const current = customSettings[id] ?? fallback
          customSettings[id] = normalize({ ...toRaw(current), ...patch })
        },
        reset() {
          if (!active) return
          customSettings[id] = normalize(undefined)
        },
        dispose() {
          if (!active) return
          active = false
          const current = customSettings[id]
          if (current !== undefined) storedCustomSettings[id] = { ...toRaw(current) }
          delete customSettings[id]
          customConfigs.delete(id)
          customHandles.delete(id)
        },
      }
      customHandles.set(id, handle)
      return handle
    } finally {
      suppressPersist = previousSuppressPersist
    }
  }

  const resetSettings = () => {
    Object.assign(settings, defaults(), { login: { ...appConfig.login } })
    for (const handle of customHandles.values()) handle.reset()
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
  }

  let pendingSave: ReturnType<typeof setTimeout> | undefined
  let saveRevision = 0
  let saveQueue = Promise.resolve()
  let disposed = false
  let suppressPersist = false

  const storageKey = (identity: string): string =>
    `admin-shell:${appConfig.appId}:settings:v1:${identity}`

  const cloneCustomValue = (value: unknown): unknown => {
    const raw = toRaw(value)
    return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
      ? { ...(raw as Record<string, unknown>) }
      : raw
  }

  const snapshotSettings = (): Record<string, unknown> => ({
    ...toRaw(settings),
    login: { ...toRaw(settings).login },
    custom: {
      ...Object.fromEntries(
        Object.entries(storedCustomSettings).map(([id, value]) => [id, cloneCustomValue(value)]),
      ),
      ...Object.fromEntries(
        Object.entries(toRaw(customSettings)).map(([id, value]) => [id, cloneCustomValue(value)]),
      ),
    }
  })

  const writeLocalSettings = (value: Record<string, unknown>, identity: string): boolean => {
    try {
      localStorage.setItem(storageKey(identity), JSON.stringify(value))
      return true
    } catch (error) {
      console.warn('无法缓存应用偏好，本次设置仅在当前页面生效。', error)
      return false
    }
  }

  const persistSettings = (value: Record<string, unknown>, identity: string): void => {
    const revision = ++saveRevision
    if (!persistence) return
    // 串行化远端写入：两次快速修改不能让先发出的旧快照后落库。
    saveQueue = saveQueue.catch(() => undefined).then(async () => {
      if (disposed || identityOf() !== identity) return
      settingsSaveState.value = 'saving'
      try {
        await persistence.save(value, identity)
        if (!disposed && revision === saveRevision) settingsSaveState.value = 'saved'
      } catch (error) {
        if (!disposed && revision === saveRevision) settingsSaveState.value = 'error'
        console.warn('无法保存应用偏好到服务器，已保存在当前浏览器。', error)
      }
    })
  }

  const schedulePersist = (): void => {
    if (suppressPersist) return
    const identity = identityOf()
    const snapshot = snapshotSettings()
    // 本地缓存立即写；远端保存才防抖，刷新页面不会丢掉最后一次修改。
    if (!writeLocalSettings(snapshot, identity) && !persistence) {
      settingsSaveState.value = 'error'
      return
    }
    if (!persistence) {
      settingsSaveState.value = 'saved'
      return
    }
    if (pendingSave !== undefined) clearTimeout(pendingSave)
    pendingSave = setTimeout(() => {
      pendingSave = undefined
      persistSettings(snapshot, identity)
    }, 400)
  }

  const applyPreferences = (raw: Record<string, unknown>): void => {
    const fallback = defaults()
    const result = normalizePreferences(raw, fallback)
    result.login = normalizeLoginConfiguration(raw.login, fallback.login)
    const rawCustom = raw.custom
    const nextStoredCustom = Object.create(null) as Record<string, unknown>
    if (rawCustom !== null && typeof rawCustom === 'object' && !Array.isArray(rawCustom)) {
      for (const [id, value] of Object.entries(rawCustom as Record<string, unknown>)) {
        nextStoredCustom[id] = value
      }
    }
    suppressPersist = true
    try {
      Object.assign(settings, result)
      for (const id of Object.keys(storedCustomSettings)) delete storedCustomSettings[id]
      Object.assign(storedCustomSettings, nextStoredCustom)
      for (const [id, definition] of customConfigs) {
        const rawValue = Object.hasOwn(storedCustomSettings, id) ? storedCustomSettings[id] : undefined
        customSettings[id] = definition.normalize
          ? definition.normalize(rawValue, definition.defaults)
          : normalizePreferences(rawValue, definition.defaults)
        delete storedCustomSettings[id]
      }
      reflectSettings(settings)
    } finally {
      suppressPersist = false
    }
  }

  const applyRemotePreferences = async (): Promise<void> => {
    saveRevision += 1
    if (pendingSave !== undefined) {
      clearTimeout(pendingSave)
      pendingSave = undefined
    }
    const identity = identityOf()
    try {
      const local = readLocalSettings(identity)
      applyPreferences(local)
    } catch (error) {
      console.warn('无法应用本地偏好，继续使用默认配置。', error)
    }
    if (!persistence) return
    try {
      const remote = await persistence.load()
      // 远端读取可能跨越登录、退出或切换账号；旧身份的响应不能覆盖新身份。
      if (identityOf() !== identity) return
      if (!remote) return
      applyPreferences(remote)
    } catch (error) {
      console.warn('无法读取服务器偏好，继续使用本地设置。', error)
    }
  }

  const disposeWatch = watch(settings, (value) => {
    reflectSettings(value)
    schedulePersist()
  }, { deep: true, flush: 'sync' })

  const disposeCustomWatch = watch(customSettings, () => {
    schedulePersist()
  }, { deep: true, flush: 'sync' })

  const dispose = (): void => {
    disposed = true
    disposeWatch()
    disposeCustomWatch()
    if (pendingSave !== undefined) {
      clearTimeout(pendingSave)
      pendingSave = undefined
    }
  }

  const originalInitialize = initializeConfigurationCenter
  const initializeWithPreferences = (): Promise<AppConfig & Record<string, unknown>> => {
    initialization ??= (async () => {
      await originalInitialize()
      await applyRemotePreferences()
      return appConfig
    })()
    return initialization
  }

  /** 登录身份变化后重新载入该账号的本地缓存与服务器偏好。 */
  const reloadSettings = async (): Promise<void> => {
    await applyRemotePreferences()
  }

  return {
    appConfig,
    settings,
    settingsSaveState,
    customConfig,
    resetSettings,
    reloadSettings,
    resolveAssetUrl,
    initializeConfigurationCenter: initializeWithPreferences,
    configurationCenterState,
    dispose,
  }
}

export type ShellConfiguration = ReturnType<typeof createShellConfiguration>
