// 构建期配置：只能进 Vite 环境变量的那一批。
//
// 判据是「这个值在浏览器发出任何请求之前就必须确定，或者它决定产物结构」：
// - `basePath` 是 `vite.config.ts` 的 `base`，编译期就写进 HTML/JS 的资源 URL；
// - `apiBase` 是请求客户端自己的基地址（拿配置这件事本身要先知道后端在哪）；
// - `appId` 是所有 localStorage 键的命名空间，运行期改它等于把用户踢进一个新"应用"；
// - `dataMode` 决定请求走真实后端还是演示数据，属于部署事实。
//
// 其余（标题、logo、主题色、登录页、功能开关、DevTools 角色）全部由后端下发。

/** 应用标识：只允许字母数字与 `-_.`，它同时是存储命名空间。 */
const APP_ID_PATTERN = /^[A-Za-z0-9._-]+$/

/** 部署前缀的段：只允许 URL 安全字符，避免 `?`、`#`、反斜杠混进来。 */
const BASE_PATH_SEGMENT = /^[A-Za-z0-9._~-]+$/

export interface BuildConfiguration {
  appId: string
  basePath: string
  apiBase: string
  dataMode: 'demo' | 'api'
  /** 后端运行期配置端点的路径（相对 `apiBase`）。默认 `/system/app-config`。 */
  runtimeConfigPath: string
  /** 配置接口失败时使用的标题兜底；空串表示不兜底（由 index.html 的 <title> 负责）。 */
  title: string
}

export type BuildEnvironment = Record<string, string | boolean | undefined>

/**
 * 从构建期环境变量解析应用身份与地址。
 *
 * 缺必需变量直接抛错：这类问题必须在构建期炸掉，而不是让线上的 `apiBase` 悄悄变成 `undefined`。
 */
export function readBuildConfiguration(env: BuildEnvironment): BuildConfiguration {
  const appId = text(env.VITE_APP_ID)
  if (!appId) {
    throw new Error('缺少 VITE_APP_ID：应用标识必须由构建期环境变量提供')
  }
  if (!APP_ID_PATTERN.test(appId)) {
    throw new Error(`VITE_APP_ID 只能包含字母、数字与 -_.：${appId}`)
  }

  const basePath = normalizeBasePath(text(env.VITE_BASE_PATH) || '/')
  const apiBase = text(env.VITE_API_BASE)
  if (!apiBase) {
    throw new Error('缺少 VITE_API_BASE：管理 API 基地址必须由构建期环境变量提供')
  }

  const dataMode = text(env.VITE_DATA_MODE) || 'api'
  if (dataMode !== 'api' && dataMode !== 'demo') {
    throw new Error(`VITE_DATA_MODE 只能是 api 或 demo：${dataMode}`)
  }

  return {
    appId,
    basePath,
    apiBase,
    dataMode,
    runtimeConfigPath: normalizePath(text(env.VITE_RUNTIME_CONFIG_PATH) || '/system/app-config'),
    title: text(env.VITE_APP_TITLE)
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

function text(value: string | boolean | undefined): string {
  return typeof value === 'string' ? value.trim() : ''
}
