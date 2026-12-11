// 运行期应用配置中心（前端半边）。
//
// 职责边界：
// - 只负责「拿到后端的运行期配置 + 把它收敛成稳定形状」；
// - 不 import vue / element-plus / 任何宿主代码，宿主自己决定怎么放进响应式系统；
// - 不判断「谁能看」，权限门控在宿主（例如 DevTools 只给超管）。
//
// 与构建期配置的分工见 `env.ts`：构建覆盖仍可进 Vite 变量，公开启动默认值由宿主的
// `public/runtime-config.js` 提供；业务 `apiBase`、标题、logo、主题色、登录页、开关、
// DevTools 角色由后端下发或回落到这份公开默认值。

import { fetchRuntimeConfiguration, DEFAULT_TIMEOUT_MS } from './client.mjs'
import {
  DEFAULT_RUNTIME_CONFIGURATION,
  normalizeDevToolsConfiguration,
  normalizeRuntimeConfiguration,
  normalizeThemeColor
} from './normalize.mjs'
import { DEFAULT_LOGIN_CONFIGURATION, normalizeLoginConfiguration } from './login.mjs'
import { resolveRuntimeConfigUrl, type BuildConfiguration } from './env.ts'

/** 归一化器：把某个键的候选值收敛成合法值，非法时返回 fallback。 */
export type ConfigurationNormalizer = (value: unknown, fallback: unknown) => unknown

export interface RuntimeConfigurationOptions {
  /** 构建期身份与地址（`readBuildConfiguration(import.meta.env)` 的结果）。 */
  build: BuildConfiguration
  /**
   * 运行期默认值（白名单）。键集合就是「后端允许覆盖的字段」，
   * 漏写的键后端下发也不会生效 —— 这是有意的，避免后端多塞字段改变前端行为。
   */
  defaults?: Record<string, unknown>
  /** 需要递归归一化的键，例如宿主的 `login` 段。 */
  normalizers?: Record<string, ConfigurationNormalizer>
  /** 覆盖配置端点（相对 `build.apiBase`）；默认取 `build.runtimeConfigPath`。 */
  path?: string
  /** 覆盖完整地址；用于测试或同源静态 JSON。 */
  url?: string
  timeoutMs?: number
  /**
   * 「网络那一跳」。
   *
   * 缺省 `undefined` 表示「由宿主在装配时决定」：
   * `createShellConfiguration` 会传容器里的 `HOST_NETWORK_FETCH`，
   * 拿不到时回落到 `globalThis.fetch`。这里**不写死** `globalThis.fetch` ——
   * 写死会绕过宿主策略层（apiBase 拼接、401 刷新、错误文案），
   * 症状是标题/logo/登录页配置偷偷回落到构建期默认值，看起来像「配置没生效」。
   */
  fetcher?: (input: string, init: RequestInit) => Promise<Response>
}

export interface RuntimeConfigurationState {
  readonly build: BuildConfiguration
  /** 归一化后的运行期配置；`load()` 之前是默认值。 */
  value: Record<string, unknown>
  /** 是否成功拿到过远端配置。 */
  loaded: boolean
  /** `remote` = 后端或同源 JSON 下发，`fallback` = 全部使用默认值。 */
  source: 'remote' | 'fallback'
  /** 失败原因；只用于 console 诊断，不要展示给用户。 */
  error?: unknown
  load(): Promise<RuntimeConfigurationState>
}

/**
 * 默认值合并：`DEFAULT_RUNTIME_CONFIGURATION` 是通用兜底，宿主在此基础上补自己的段（如 `login`）。
 *
 * 单独提供这个函数是为了让「白名单」与「默认值」是同一份东西。
 */
export function withRuntimeDefaults(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return { ...DEFAULT_RUNTIME_CONFIGURATION, ...overrides }
}

// 主题色只认六位十六进制；DevTools 段整体校验，写坏一段就回落默认。
//
// `login` 是内置的：它的契约同时被 `@zjarlin/ui-kit`（配置端口的形状）与
// `@zjarlin/login-ui`（页面与设置面板）使用，落在 UI 包里会让 ui-kit 依赖功能包成环。
// 宿主不再需要自己传一个 `normalizers.login`（传了会覆盖这里的实现，仍然支持）。
const BASE_NORMALIZERS: Record<string, ConfigurationNormalizer> = {
  themeColor: (value, fallback) =>
    normalizeThemeColor(value, typeof fallback === 'string' ? fallback : '#409eff'),
  /**
   * 标题：**空串等于「没配」**，回落到 `defaults.title`（= 构建期 `VITE_APP_TITLE`，
   * 也就是仓库根 `.env` 的 `APP_TITLE`）。
   *
   * 为什么不能像别的字符串键那样「类型对就收」：`infra_config` 里的种子行是
   * 「发版后还会改」的运营内容，而**应用身份不许写进源码/种子**（仓库会被整体
   * 复制改名成另一个项目）。所以种子行刻意留空，回落链必须让空串继续往下走：
   *
   *   `infra_config.title`（空） → 构建期 `VITE_APP_TITLE` → `APP_TITLE`
   *
   * 不加这条归一化器，空串会**盖掉**构建期标题，复制出来的项目就只剩一个空白标题，
   * 而页面本身照常渲染 —— 这种「全绿但没名字」最难发现。历史上种子行的备注
   * 写的就是「留空则回落到构建期 VITE_APP_TITLE」，但代码没实现，这一条把
   * 注释与行为对齐（备注不是契约，能执行的只有这里）。
   */
  title: (value, fallback) =>
    typeof value === 'string' && value.trim() ? value : fallback,
  devtools: (value, fallback) => normalizeDevToolsConfiguration(value, fallback),
  login: (value, fallback) => normalizeLoginConfiguration(value, fallback)
}

/**
 * 创建配置中心实例。
 *
 * 不自动发起请求：宿主在 `createApp()`/`mount()` 之前显式 `await center.load()`。
 * 自动请求会让人误以为「读到的时候就一定是远端值」，而实际拿到的是默认值。
 */
export function createConfigurationCenter(
  options: RuntimeConfigurationOptions
): RuntimeConfigurationState {
  const { build } = options
  const defaults = options.defaults ?? withRuntimeDefaults()
  const normalizers = { ...BASE_NORMALIZERS, ...options.normalizers }
  const url =
    options.url ?? resolveRuntimeConfigUrl(build.apiBase, options.path ?? build.runtimeConfigPath)

  const state: RuntimeConfigurationState = {
    build,
    value: normalizeRuntimeConfiguration(undefined, defaults, normalizers),
    loaded: false,
    source: 'fallback',
    error: undefined,
    async load() {
      const result = await fetchRuntimeConfiguration({
        url,
        timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        fetcher: options.fetcher
      })
      state.value = normalizeRuntimeConfiguration(result.value, defaults, normalizers)
      state.loaded = result.ok
      state.source = result.ok ? 'remote' : 'fallback'
      state.error = result.error
      return state
    }
  }
  return state
}

export type { BuildConfiguration, RuntimeBootstrapConfiguration } from './env.ts'
export {
  normalizeBasePath,
  normalizeApiBase,
  normalizePath,
  readBuildConfiguration,
  resolveRuntimeConfigUrl
} from './env.ts'
export { DEFAULT_TIMEOUT_MS, fetchRuntimeConfiguration, readEnvelope } from './client.mjs'
export {
  DEFAULT_RUNTIME_CONFIGURATION,
  normalizeDevToolsConfiguration,
  normalizeRuntimeConfiguration,
  normalizeThemeColor
} from './normalize.mjs'
export {
  DEFAULT_LOGIN_CONFIGURATION,
  normalizeLoginConfiguration,
  validateLoginConfiguration,
  type LoginConfiguration
} from './login.mjs'

export {
  CONFIGURATION_CENTER_INPUT,
  type ConfigurationCenterInput,
  type ConfigurationCenterRuntime,
  type ConfigurationCenterService,
  type ConfigurationCenterValue,
  type CustomConfig,
  type CustomConfigHandle,
} from '../../shared/index.ts'
