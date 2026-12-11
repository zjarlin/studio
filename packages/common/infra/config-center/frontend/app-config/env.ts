// 构建期配置：只能进 Vite 环境变量的那一批。
//
// 判据是「这个值在浏览器发出任何请求之前就必须确定，或者它决定产物结构」：
// - `basePath` 是 `vite.config.ts` 的 `base`，编译期就写进 HTML/JS 的资源 URL；
// - `apiBase` 是配置接口的启动引导地址，宿主可从 `public/runtime-config.js` 提供默认值；
// - `appId` 是所有 localStorage 键的命名空间，运行期改它等于把用户踢进一个新"应用"；
// - `dataMode` 决定请求走真实后端还是演示数据，属于部署事实。
//
// 其余（标题、logo、主题色、登录页、功能开关、DevTools 角色）由后端下发，或回落到公开默认值。

import { APP_ID_PATTERN } from '../../shared/environment/identity.ts'
import type { Dialect } from '@zjarlin/tgm-ext/shared'

/** 部署前缀的段：只允许 URL 安全字符，避免 `?`、`#`、反斜杠混进来。 */
const BASE_PATH_SEGMENT = /^[A-Za-z0-9._~-]+$/

export interface BuildConfiguration {
  appId: string
  basePath: string
  /** 配置端点的启动引导地址；运行期 `apiBase` 可以由后端覆盖。 */
  apiBase: string
  dataMode: 'demo' | 'api'
  dbDialect: Dialect
  /** 后端运行期配置端点的路径（相对 `apiBase`）。默认 `/system/app-config`。 */
  runtimeConfigPath: string
  /** 配置接口失败时使用的标题兜底；空串表示不兜底（由 index.html 的 <title> 负责）。 */
  title: string
  /** 宿主静态启动文件提供的公开运行期默认值。 */
  runtimeDefaults?: Readonly<Record<string, unknown>>
}

/**
 * 部署随静态前端一起提供的公开启动配置。
 *
 * 该对象由 `runtime-config.js` 写入 `globalThis`，不包含数据库连接、JWT
 * 等后端私密配置；它的主要用途是让前后端分域时，浏览器在第一次请求前
 * 就知道应该访问哪个 API。
 */
export interface RuntimeBootstrapConfiguration {
  appId?: string
  basePath?: string
  apiBase?: string
  dataMode?: 'demo' | 'api'
  runtimeConfigPath?: string
  title?: string
  logo?: string
  themeColor?: string
  locale?: string
  showTagsView?: boolean
  showFooter?: boolean
  footer?: string
  login?: unknown
  devtools?: unknown
}

export type BuildEnvironment = Record<string, string | boolean | undefined>

/**
 * 从构建期环境变量解析应用身份与地址。
 *
 * 应用标识缺失直接抛错；API 地址允许省略，省略时先按同源 `/admin-api` 引导配置中心。
 */
export function readBuildConfiguration(
  env: BuildEnvironment,
  bootstrap: RuntimeBootstrapConfiguration = {},
): BuildConfiguration {
  const appId = text(env.VITE_APP_ID) || text(bootstrap.appId)
  if (!appId) {
    throw new Error('缺少 VITE_APP_ID：应用标识必须由构建期环境变量提供')
  }
  if (!APP_ID_PATTERN.test(appId)) {
    throw new Error(`VITE_APP_ID 只能包含字母、数字与 -_.：${appId}`)
  }

  const basePath = normalizeBasePath(text(env.VITE_BASE_PATH) || text(bootstrap.basePath) || '/')
  const apiBase = normalizeApiBase(bootstrap.apiBase, normalizeApiBase(env.VITE_API_BASE, '/admin-api'))

  const dataMode = text(env.VITE_DATA_MODE) || text(bootstrap.dataMode) || 'api'
  const dbDialect = text(env.VITE_DB_DIALECT) || 'postgres'
  // `Dialect` 是上游的完整联合（5 个值）；这里明确的两种是**本发行版交付**的那两种
  // （与 `DELIVERED_DB_DIALECTS` 同一份口径，见 `shared/environment/config.ts`）。
  if (dbDialect !== 'postgres' && dbDialect !== 'sqlite') throw new Error(`VITE_DB_DIALECT 只能是 postgres 或 sqlite：${dbDialect}`)
  if (dataMode !== 'api' && dataMode !== 'demo') {
    throw new Error(`VITE_DATA_MODE 只能是 api 或 demo：${dataMode}`)
  }

  return {
    appId,
    basePath,
    apiBase,
    dataMode,
    dbDialect,
    runtimeConfigPath: normalizePath(
      text(bootstrap.runtimeConfigPath) || text(env.VITE_RUNTIME_CONFIG_PATH) || '/system/app-config'
    ),
    title: text(bootstrap.title) || text(env.VITE_APP_TITLE),
    runtimeDefaults: { ...bootstrap }
  }
}

/** 部署前缀归一化：补首尾斜杠，去掉重复分隔符。 */
export function normalizeBasePath(value: string): string {
  const trimmed = value.trim()
  if (!trimmed || trimmed === '/') {
    return '/'
  }
  const segments = trimmed.replace(/^\/+|\/+$/g, '').split('/')
  if (segments.some((segment) => !BASE_PATH_SEGMENT.test(segment))) {
    throw new Error(`VITE_BASE_PATH 必须是 / 或 /xxx/ 形式的部署前缀：${value}`)
  }
  return `/${segments.join('/')}/`
}

/** 端点路径归一化：保证以 `/` 开头、不带尾斜杠。 */
export function normalizePath(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) {
    throw new Error('路径不能为空')
  }
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}`
}

/**
 * 把 `apiBase` 与端点拼成浏览器可直接请求的地址。
 *
 * `apiBase` 允许是根相对路径（同源代理模式）或绝对地址，两种情况都用字符串拼接，
 * 不经过 `new URL(base)`：`new URL('/admin-api')` 在没有 origin 时会抛错。
 */
export function resolveRuntimeConfigUrl(apiBase: string, path: string): string {
  return `${apiBase.replace(/\/+$/, '')}${normalizePath(path)}`
}

/** 校验后端下发的 API 地址，只接受同源路径或 http/https 地址。 */
export function normalizeApiBase(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const candidate = value.trim()
  if (!candidate || /[\\?#\s]/.test(candidate)) return fallback
  if (candidate.startsWith('/') && !candidate.startsWith('//')) {
    return candidate.replace(/\/+$/, '') || '/'
  }
  try {
    if (!/^https?:\/\//i.test(candidate)) return fallback
    const parsed = new URL(candidate)
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return fallback
    }
    return candidate.replace(/\/+$/, '')
  } catch {
    return fallback
  }
}

function text(value: string | boolean | undefined): string {
  return typeof value === 'string' ? value.trim() : ''
}
