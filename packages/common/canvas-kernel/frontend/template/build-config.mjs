/** 源码图元允许读取的构建配置键；顺序固定，证据与注入对象都按此顺序稳定生成。 */
export const HOST_BUILD_CONFIG_KEYS = Object.freeze([
  'VITE_APP_ID',
  'VITE_BASE_PATH',
  'VITE_API_BASE',
  'VITE_DATA_MODE',
  'VITE_RUNTIME_CONFIG_PATH',
  'VITE_APP_TITLE'
])

const HOST_BUILD_CONFIG_KEY_SET = new Set(HOST_BUILD_CONFIG_KEYS)

function escapePattern(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 判断偏移量是否位于 JavaScript 代码中，而不是字符串、模板文本或注释里。
 *
 * 构建配置扫描面对的是编译后的整页 HTML；直接对原文做正则会把示例字符串和
 * 注释里的 `globalThis.scada.buildConfig...` 误当成真实依赖。这里只做本场景
 * 必需的词法边界判断，计算下标串仍沿用下面完整命名空间的精确正则。
 */
function isJavaScriptCodePosition(source, offset) {
  let lineComment = false
  let blockComment = false
  let quote = ''
  let template = false
  let escaped = false
  for (let index = 0; index < offset; index += 1) {
    const char = source[index]
    const next = source[index + 1]
    if (lineComment) {
      if (char === '\n' || char === '\r') lineComment = false
      continue
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false
        index += 1
      }
      continue
    }
    if (quote) {
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === quote) {
        quote = ''
      }
      continue
    }
    if (template) {
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === '`') {
        template = false
      }
      continue
    }
    if (char === '/' && next === '/') {
      lineComment = true
      index += 1
    } else if (char === '/' && next === '*') {
      blockComment = true
      index += 1
    } else if (char === '\'' || char === '"') {
      quote = char
    } else if (char === '`') {
      template = true
    }
  }
  return !lineComment && !blockComment && !quote && !template
}

function hasCodeMatch(source, pattern) {
  for (const match of source.matchAll(pattern)) {
    const prefix = match[1] ?? ''
    const namespaceOffset = match.index + prefix.length
    if (isJavaScriptCodePosition(source, namespaceOffset)) return true
  }
  return false
}

/**
 * 从已编译 HTML 中找出真实引用到的构建配置键。
 *
 * 适配器会把源码统一改写成 `globalThis.scada.buildConfig.KEY`（或字符串下标）；
 * 这里只认完整命名空间，避免普通字符串或作者自定义的同名对象造成误注入。
 */
export function requiredBuildConfigKeys(source) {
  const text = String(source ?? '')
  const hasWholeObject = hasCodeMatch(
    text,
    /(^|[^\w$.])globalThis\.scada\.buildConfig(?!\s*(?:\?\.|\.|\[))/g
  )
  if (hasWholeObject) return [...HOST_BUILD_CONFIG_KEYS]
  return HOST_BUILD_CONFIG_KEYS.filter((key) => {
    const escaped = escapePattern(key)
    const pattern = new RegExp(
      `(^|[^\\w$.])globalThis\\.scada\\.buildConfig(?:\\?\\.)?(?:\\.${escaped}\\b|\\[\\s*["']${escaped}["']\\s*\\])`,
      'g'
    )
    return hasCodeMatch(text, pattern)
  })
}

/**
 * 按源码实际引用裁剪并冻结构建配置。
 *
 * `undefined` 不进入快照：作者会在读不到键时得到与 Vite 未定义变量一致的
 * `undefined`，而对象也不会携带一个无法序列化的占位值。值只允许字符串或布尔值。
 */
export function buildConfigurationSnapshot(source, configuration) {
  if (configuration == null) { return Object.freeze({}) }
  if (typeof configuration !== 'object' || Array.isArray(configuration)) { throw new Error('构建配置必须是对象') }
  const snapshot = {}
  for (const key of requiredBuildConfigKeys(source)) {
    const value = configuration[key]
    if (value === undefined) { continue }
    if (typeof value !== 'string' && typeof value !== 'boolean') { throw new Error(`构建配置 ${key} 只能是字符串或布尔值`) }
    snapshot[key] = value
  }
  return Object.freeze(snapshot)
}

/** 判断一个键是否在公开白名单内，供适配器与测试共用。 */
export function isHostBuildConfigKey(key) {
  return HOST_BUILD_CONFIG_KEY_SET.has(key)
}

/** 把宿主 appConfig 映射成 Vite 环境键；绘制层随后会按图元源码再次裁剪。 */
export function hostBuildConfiguration(appConfig) {
  if (appConfig == null || typeof appConfig !== 'object') { throw new Error('宿主 appConfig 必须是对象') }
  return {
    VITE_APP_ID: appConfig.appId,
    VITE_BASE_PATH: appConfig.basePath,
    VITE_API_BASE: appConfig.apiBase,
    VITE_DATA_MODE: appConfig.dataMode,
    VITE_RUNTIME_CONFIG_PATH: appConfig.runtimeConfigPath,
    VITE_APP_TITLE: appConfig.title
  }
}
