import type { Context } from '@deepseek-ai/cordis'
import {
    createConfigurationCenter,
    DEFAULT_LOGIN_CONFIGURATION,
    normalizeApiBase,
    normalizeDevToolsConfiguration,
    normalizeLoginConfiguration,
    normalizeThemeColor,
    type BuildConfiguration,
    type LoginConfiguration,
    type RuntimeConfigurationState
} from '../app-config/index.ts'
import type {
    ConfigurationCenterService,
    CustomConfig,
    CustomConfigHandle,
} from '../../shared/index.ts'
import {
    createDefaultSettings,
    normalizePreferences,
    normalizeShellMenuMode,
    resolveAssetUrl as resolvePreferenceAssetUrl
} from './preferences.ts'
import type { AppSettings, SettingsPersistencePort, ShellPlatform, ShellSettingsPort } from '../../shared/settings.ts'
import { createConsoleLogger } from '@zjarlin/platform-logger/console'

/**
 * 配置中心的日志出口。
 *
 * 六条输出全是「读到 / 写不进，于是回落内置默认值」——偏好缓存不可用、持久化失败、
 * 运行期配置取不到。它们**不是崩溃**（应用照常启动），但也不该被静默吞掉：
 * 档位 `warn`，前缀 `config`（原先前缀手写在消息里，现在只写一次）。
 */
const logger = createConsoleLogger({ level: 'warn', prefix: 'config' })

export type { AppSettings, SettingsPersistencePort, ShellPlatform } from '../../shared/settings.ts'

function loginPreferences(value: unknown, defaults = DEFAULT_LOGIN_CONFIGURATION): LoginConfiguration {
    const login = normalizeLoginConfiguration(value, defaults)
    if (login.heroDescription === '在这里，高效开启每一天的工作。' && login.formDescription === '请输入您的账号和密码') {
        login.heroDescription = defaults.heroDescription
        login.formDescription = defaults.formDescription
    }
    return login
}

/** 回落原因的可读文本：`Error` 取 message，其余按字符串化。 */
function reasonOf(error: unknown): string {
    if (error instanceof Error) return error.message
    return error === undefined || error === null ? '原因未知' : String(error)
}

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
    themeColor: string //主题
    locale: string // 运行期配置的区域设置 zh-CN / en-US / ja-JP / zh-TW / ko-KR / de-DE / fr-FR / es-ES
    showTagsView: boolean // 运行期配置的标签页
    showFooter: boolean
    footer: string
    login: LoginConfiguration
    devtools?: DevToolsConfiguration
}

export interface DevToolsConfiguration {
    enabled?: boolean
    roles?: string[]
    /** 拾取卡片的编辑器深链；形状由 `@zjarlin/devtools` 校验，这里只透传。 */
    editorLink?: unknown
}

export type { ConfigurationCenterService, CustomConfig, CustomConfigHandle }

/** 业务插件把配置注册到宿主设置中心，并把注册绑定到当前 Cordis Fiber。 */
export function registerCustomConfig<T extends Record<string, unknown>>(
    ctx: Context,
    config: CustomConfig<T>,
): CustomConfigHandle<T> {
    const center = ctx.get('host:configuration')
    if (!center) throw new Error(`注册 ${config.id} 前需先加载设置中心`)
    return center.registerCustomConfig(ctx, config)
}

/**
 * 创建独立应用壳配置；宿主注入端口后再初始化，卸载时停止偏好监听。
 *
 * `fetcher` 是「网络那一跳」，透传给运行期配置的那一次 GET：
 * 不传就回落到 `globalThis.fetch`（分离部署、纯 Node 用例都是这个形状）。
 */
export function createShellConfiguration(
    build: BuildConfiguration,
    platform: ShellPlatform,
    persistence?: SettingsPersistencePort,
    fetcher?: (input: string, init: RequestInit) => Promise<Response>,
) {
    const { reactive, ref, toRaw, observe } = platform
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
            login: loginPreferences(runtime.login)
        }) as AppConfig & Record<string, unknown>

    /**
     * 应用配置（构建期 + 运行期）。
     *
     * 是**可变对象**而不是 `Object.freeze` 出来的常量：模块求值时先放默认值，
     * `initializeConfigurationCenter()` 落定后再就地填入后端下发值。
     * 这么安排是因为 import 阶段就有模块要读 `appId` / `apiBase`（见上面的 `build`），
     * 而换成一个 `undefined` 的导出会让它们在求值瞬间直接崩掉。
     */
    // 与 index signature 取交集：页面包通过 `@zjarlin/config-center/host` 读的是 `AppConfigLike`，
    // 那个形状带 `[key: string]: unknown`，这样注入时不需要再转一次类型。
    const appConfig: AppConfig & Record<string, unknown> = composeAppConfig(runtimeDefaults())

    let center: RuntimeConfigurationState | undefined
    let initialization: Promise<AppConfig & Record<string, unknown>> | undefined

    /** 配置中心的原始状态（`source` / `error`）；排障用，业务代码只读 `appConfig`。 */
    const configurationCenterState = (): RuntimeConfigurationState | undefined => center

    const identityOf = (): string => persistence?.cacheKey?.() ?? 'shared'

    const defaults = (): AppSettings => createDefaultSettings(appConfig)

    const readLocalSettings = (identity: string): Record<string, unknown> => {
        const fallback = defaults()
        try {
            const saved: unknown = JSON.parse(platform.readCache(storageKey(identity)) || 'null')
            return saved && typeof saved === 'object' && !Array.isArray(saved)
                ? saved as Record<string, unknown>
                : fallback
        } catch (error) {
            logger.warn('无法读取应用偏好，将使用默认配置', { error })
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
        platform.applyTheme(value, resolveAssetUrl(value.logo || appConfig.logo))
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
            platform.writeCache(storageKey(identity), JSON.stringify(value))
            return true
        } catch (error) {
            logger.warn('无法缓存应用偏好，本次设置仅在当前页面生效', { error })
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
                await persistence.save(value, identity, build.appId)
                if (!disposed && revision === saveRevision) settingsSaveState.value = 'saved'
            } catch (error) {
                if (!disposed && revision === saveRevision) settingsSaveState.value = 'error'
                logger.warn('无法保存应用偏好到服务器，已保存在当前浏览器', { error })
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
        result.login = loginPreferences(raw.login, fallback.login)
        // 形态是枚举，不是「类型对就收」的自由字符串。
        result.menuMode = normalizeShellMenuMode(result.menuMode)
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
            logger.warn('无法应用本地偏好，继续使用默认配置', { error })
        }
        if (!persistence) return
        try {
            const remote = await persistence.load(build.appId)
            // 远端读取可能跨越登录、退出或切换账号；旧身份的响应不能覆盖新身份。
            if (disposed || identityOf() !== identity) return
            if (!remote) {
                // 未登录共用数据库里的默认行；该行尚未写入时，各浏览器必须统一回落部署默认，
                // 不能继续沿用各自本地缓存里的旧标题/主题。登录账号仍保留其本机缓存。
                if (identity === 'anonymous') applyPreferences({})
                return
            }
            applyPreferences(remote)
        } catch (error) {
            logger.warn('无法读取服务器偏好，继续使用本地设置', { error })
        }
    }

    const disposeWatch = observe(settings, () => {
        reflectSettings(settings)
        schedulePersist()
    })

    const disposeCustomWatch = observe(customSettings, schedulePersist)

    let stopIdentityWatch: (() => void) | undefined
    const dispose = (): void => {
        disposed = true
        stopIdentityWatch?.()
        disposeWatch()
        disposeCustomWatch()
        if (pendingSave !== undefined) {
            clearTimeout(pendingSave)
            pendingSave = undefined
        }
    }

    /** 同一份启动 Promise 覆盖远端配置、身份订阅与首批偏好，Vue 挂载前等待它。 */
    const initializeConfigurationCenter = (): Promise<AppConfig & Record<string, unknown>> => {
        initialization ??= (async () => {
            center = createConfigurationCenter({
                build,
                defaults: runtimeDefaults(),
                // 运行期配置本身也是「一条请求」：它必须走宿主那一跳（apiBase / 刷新 / 文案），
                // 否则标题/logo/登录页会静默回落到构建期默认值 —— 而那看起来像「配置没下发」。
                // 这一跳由宿主经 `CONFIGURATION_CENTER_INPUT` 注入，本包不 import ui-kit：
                // 那会与 `ui-kit → config-center` 形成依赖环。
                ...(fetcher === undefined ? {} : { fetcher })
            })
            await center.load()
            if (disposed) return appConfig
            if (center.source === 'fallback') {
                // 原因必须留在**消息文本**里：`ui/scripts/verify-runtime-config.mjs`
                // 从浏览器 console 的文本里断言 `/HTTP 502/` 与 `/未登录/`，它拿不到
                // 我们传的第二个参数（对象在 Playwright 里不是可读文本）。
                // 结构化字段仍然照传，给 DevTools 展开用。
                logger.warn(
                    `未能获取运行期配置，已使用内置默认值：${reasonOf(center.error)}`,
                    { source: center.source, error: center.error }
                )
            }
            Object.assign(appConfig, composeAppConfig(center.value))
            reflectSettings(settings)
            // 远端配置已发布，才开始按身份读取偏好；首次读取期间切换账号也能触发重载。
            stopIdentityWatch = persistence?.subscribeIdentity?.(() => { void reloadSettings() })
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
        initializeConfigurationCenter,
        configurationCenterState,
        dispose,
    }
}

export type ShellConfiguration = ReturnType<typeof createShellConfiguration>

declare module '@deepseek-ai/cordis/lib/types/context' {
    interface Context {
        'host:config': { readonly value: ShellSettingsPort }
        hostConfig: { readonly value: ShellSettingsPort }
        'host:configuration': ConfigurationCenterService<ShellConfiguration>
        hostConfiguration: ConfigurationCenterService<ShellConfiguration>
    }
}
