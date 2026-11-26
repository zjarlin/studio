// curl ↔ 接口配方：纯函数，不碰网络、不猜业务语义。
// 正向只做「命令行参数 → 方法 / URL / 请求头 / 请求体」的机械翻译；
// 反向（buildCurl）把同一份配方重新渲染成可粘贴、可执行的 curl，供编辑器双向对照。
// 拿不准的部分（语义化命名、字段补全）交给可选的 AI 结构化输出，不在这里编造。

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/
/** 运行时占位符：与 ScadaAssetValidation.kt 的 API_VARIABLE 同一套写法。 */
const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_.-]{0,63})\s*\}\}/g
/** curl 自己会生成的传输头，粘进接口库只会和目标地址打架。 */
const TRANSPORT_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'accept-encoding',
  'transfer-encoding'
])

export class CurlError extends Error {
  constructor(message) {
    super(message)
    this.name = 'CurlError'
  }
}

/** 带值参数：值是下一个 token。 */
const VALUE_FLAGS = new Set([
  '-x',
  '--request',
  '-h',
  '--header',
  '-d',
  '--data',
  '--data-raw',
  '--data-binary',
  '--data-urlencode',
  '--json',
  '-u',
  '--user',
  '--url',
  '-o',
  '--output',
  '-a',
  '--user-agent',
  '--connect-timeout',
  '--max-time',
  '--retry',
  '-b',
  '--cookie'
])
/** 无值开关：认识但不需要出现在接口配方里。 */
const FLAGS = new Set([
  '-s',
  '--silent',
  '-sS',
  '-ss',
  '-k',
  '--insecure',
  '-l',
  '--location',
  '-i',
  '--include',
  '-v',
  '--verbose',
  '--compressed',
  '-g',
  '--globoff',
  '--no-buffer',
  '-n',
  '--fail',
  '-f',
  '--head'
])
const BODY_FLAGS = new Set(['-d', '--data', '--data-raw', '--data-binary', '--data-urlencode', '--json'])

/**
 * 命令行分词：单引号原样、双引号支持反斜杠转义、无引号按空白切分，
 * 末尾反斜杠 + 换行视为续行。返回去掉 `curl` 前缀后的参数表。
 */
export function tokenizeCurl(text) {
  const source = String(text ?? '').replace(/\r\n?/g, '\n')
  const tokens = []
  let index = 0
  let current = ''
  let started = false
  let quote = ''
  while (index < source.length) {
    const char = source[index]
    if (quote === "'") {
      if (char === "'") quote = ''
      else current += char
      started = true
      index += 1
      continue
    }
    if (quote === '"') {
      if (char === '\\' && index + 1 < source.length) {
        const next = source[index + 1]
        // 双引号内只对这几个字符脱转义，其余反斜杠原样保留（与 shell 一致）。
        if (next === '"' || next === '\\' || next === '$' || next === '`' || next === '\n') {
          if (next !== '\n') current += next
          index += 2
          continue
        }
        current += char
        index += 1
        continue
      }
      if (char === '"') quote = ''
      else current += char
      started = true
      index += 1
      continue
    }
    if (char === "'") {
      quote = "'"
      started = true
      index += 1
      continue
    }
    if (char === '"') {
      quote = '"'
      started = true
      index += 1
      continue
    }
    if (char === '\\' && index + 1 < source.length) {
      const next = source[index + 1]
      if (next === '\n') {
        index += 2
        continue
      }
      current += next
      started = true
      index += 2
      continue
    }
    if (char === '#' && !started) {
      // 行首注释整行跳过：用户经常把 `# 取设备点位` 一起贴进来。
      while (index < source.length && source[index] !== '\n') index += 1
      continue
    }
    if (char === ' ' || char === '\t' || char === '\n') {
      if (started) {
        tokens.push(current)
        current = ''
        started = false
      }
      index += 1
      continue
    }
    current += char
    started = true
    index += 1
  }
  if (quote) throw new CurlError('curl 命令里的引号没有闭合')
  if (started) tokens.push(current)
  // 去掉终端的 `$` / `>` 提示符，以及程序名与常见的 PowerShell/CMD 前缀。
  while (tokens.length && /^[\$>]$/.test(tokens[0].trim())) tokens.shift()
  while (tokens.length && /^(?:curl|curl\.exe)$/i.test(tokens[0].trim())) tokens.shift()
  return tokens
}

function base64(text) {
  // 只处理 Latin-1 可表达的凭据；其它字符需要明确的编码约定，不能悄悄猜。
  // eslint-disable-next-line no-control-regex
  if (/[^\u0000-\u00ff]/.test(text)) {
    throw new CurlError('-u 凭据包含非 ASCII 字符，请改用 -H "Authorization: Basic ..."')
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let output = ''
  for (let i = 0; i < text.length; i += 3) {
    const a = text.charCodeAt(i)
    const b = text.charCodeAt(i + 1)
    const c = text.charCodeAt(i + 2)
    const triple = (a << 16) | ((b || 0) << 8) | (c || 0)
    output += alphabet[(triple >> 18) & 63] + alphabet[(triple >> 12) & 63]
    output += Number.isNaN(b) ? '=' : alphabet[(triple >> 6) & 63]
    output += Number.isNaN(c) ? '=' : alphabet[triple & 63]
  }
  return output
}

/** URL 合法性：与后端保存校验同一口径（占位符先替换成安全字符）。 */
function normalizeUrl(raw) {
  const text = String(raw ?? '').trim()
  if (!text) throw new CurlError('没有找到接口地址：curl 里需要有 http(s):// 开头的 URL')
  if (text.length > 2048) throw new CurlError('接口地址超过 2048 个字符')
  const sample = text.replace(PLACEHOLDER, 'x')
  let url
  try {
    url = new URL(sample)
  } catch {
    throw new CurlError('接口地址格式不正确：' + text)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new CurlError('只支持 http / https 接口地址')
  }
  if (!url.host || url.username || url.password) {
    throw new CurlError('接口地址不能带凭据，也不能缺少主机名')
  }
  return text
}

function looksJson(text) {
  const value = String(text ?? '').trim()
  if (!value.startsWith('{') && !value.startsWith('[')) return false
  try {
    JSON.parse(value)
    return true
  } catch {
    return false
  }
}

/**
 * curl 文本 → 接口配方。`-d` 多段按 `&` 拼接；`--json` 覆盖
 * Content-Type 并让多段直接相连（与 curl 自己的行为一致）。
 */
export function parseCurl(text) {
  const tokens = tokenizeCurl(text)
  if (!tokens.length) throw new CurlError('没有识别到 curl 参数，请粘贴完整的 curl 命令')

  let method = ''
  let url = ''
  let userAgent = ''
  let useGet = false
  let jsonBody = false
  const headers = new Map()
  const bodyParts = []

  const setHeader = (name, value) => {
    const key = name.trim()
    if (!key) return
    if (TRANSPORT_HEADERS.has(key.toLowerCase())) return
    // 同名（忽略大小写）以最后一次为准，保留最后一次的写法。
    for (const existing of headers.keys()) {
      if (existing.toLowerCase() === key.toLowerCase()) headers.delete(existing)
    }
    headers.set(key, value)
  }

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    let flag = token
    let inlineValue
    // 支持 `--header=Name: value` 与 `-HName: value` 两种紧凑写法。
    if (token.startsWith('--') && token.includes('=')) {
      const at = token.indexOf('=')
      flag = token.slice(0, at)
      inlineValue = token.slice(at + 1)
    } else if (/^-[A-Za-z]./.test(token) && VALUE_FLAGS.has(token.slice(0, 2))) {
      flag = token.slice(0, 2)
      inlineValue = token.slice(2)
    }

    if (flag === '-G' || flag === '--get') {
      useGet = true
      continue
    }
    if (flag === '-X' || flag === '--request' || flag === '--method') {
      const value = inlineValue ?? tokens[++index]
      if (!value) throw new CurlError('-X 后面缺少请求方法')
      method = value.trim().toUpperCase()
      continue
    }
    if (flag === '-H' || flag === '--header') {
      const value = inlineValue ?? tokens[++index]
      if (value === undefined) throw new CurlError('-H 后面缺少请求头')
      const at = value.indexOf(':')
      if (at <= 0) throw new CurlError(`请求头缺少名称或冒号：${value}`)
      setHeader(value.slice(0, at), value.slice(at + 1).trim())
      continue
    }
    if (flag === '-u' || flag === '--user') {
      const value = inlineValue ?? tokens[++index]
      if (!value) throw new CurlError('-u 后面缺少账号:密码')
      setHeader('Authorization', 'Basic ' + base64(value))
      continue
    }
    if (flag === '-A' || flag === '--user-agent') {
      userAgent = (inlineValue ?? tokens[++index] ?? '').trim()
      continue
    }
    if (flag === '--url') {
      url = inlineValue ?? tokens[++index] ?? url
      continue
    }
    if (BODY_FLAGS.has(flag)) {
      const value = inlineValue ?? tokens[++index]
      if (value === undefined) throw new CurlError(`${flag} 后面缺少请求体`)
      if (flag === '--json') jsonBody = true
      bodyParts.push(value)
      continue
    }
    if (flag === '-o' || flag === '--output' || flag === '--connect-timeout' || flag === '--max-time' ||
        flag === '--retry' || flag === '-b' || flag === '--cookie') {
      index += 1
      continue
    }
    if (FLAGS.has(flag)) {
      if (flag === '--head' || flag === '-I') method = method || 'HEAD'
      continue
    }
    if (flag.startsWith('-')) {
      // 未知开关：要么带值要么不带值，不能把它的值误当成 URL。
      if (VALUE_FLAGS.has(flag)) index += 1
      continue
    }
    if (!url) url = token
  }

  if (userAgent) setHeader('User-Agent', userAgent)
  if (!url) throw new CurlError('没有找到接口地址：curl 里需要有 http(s):// 开头的 URL')

  let body = bodyParts.length ? (jsonBody ? bodyParts.join('') : bodyParts.join('&')) : ''
  if (useGet) {
    if (body) {
      url += (url.includes('?') ? '&' : '?') + body
      body = ''
    }
  }

  const upper = method || (body ? 'POST' : 'GET')
  if (!HTTP_METHODS.includes(upper)) {
    throw new CurlError(`不支持的请求方法：${upper}（只支持 ${HTTP_METHODS.join('、')}）`)
  }
  if (upper === 'GET' || upper === 'HEAD') body = ''

  const normalized = normalizeUrl(url)
  if (body) {
    const hasType = [...headers.keys()].some((name) => name.toLowerCase() === 'content-type')
    if (!hasType) {
      setHeader('Content-Type', looksJson(body) ? 'application/json' : 'application/x-www-form-urlencoded')
    }
  }

  return {
    method: upper,
    url: normalized,
    headers: Object.fromEntries(headers),
    body
  }
}

function slug(text, fallback) {
  const normalized = String(text ?? '')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
  const candidate = normalized || fallback
  const fixed = /^[0-9]/.test(candidate) ? 'api_' + candidate : candidate
  return fixed.slice(0, 80)
}

/** 从原始 URL 文本取路径段，保留 `{{name}}` 占位符（解析对象会把它换成 x）。 */
function pathSegments(url) {
  const text = String(url ?? '').replace(/#.*$/, '').replace(/\?.*$/, '')
  const withoutScheme = text.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/]*/, '')
  return withoutScheme.split('/').filter(Boolean)
}

function hostOf(url) {
  const match = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/([^/:?#]+)/.exec(String(url ?? ''))
  return match ? match[1] : ''
}

/** 由 URL 末段猜一个可读标识；末段是占位符或纯数字时往前再取一段。 */
function codeFromUrl(url) {
  const segments = pathSegments(url)
  const meaningful = segments
    .slice()
    .reverse()
    .find((segment) => !PLACEHOLDER.test(segment) && !/^[0-9]+$/.test(segment))
  PLACEHOLDER.lastIndex = 0
  if (!meaningful) {
    const host = hostOf(url)
    return host ? slug(host.split('.').slice(-2, -1)[0] ?? '', '') : ''
  }
  return slug(meaningful, '')
}

/**
 * 解析结果 → 接口草稿。`fallbackCode` 由调用方结合已有标识去重后传入，
 * 这里只保证形状与长度，不查重。
 */
export function curlDraft(parsed, options = {}) {
  const method = String(parsed?.method ?? 'GET').toUpperCase()
  const url = String(parsed?.url ?? '')
  const fallback = options.fallbackCode ?? 'api_import'
  let code = codeFromUrl(url) || fallback
  if (!IDENTIFIER.test(code)) code = slug(code, fallback)
  if (!IDENTIFIER.test(code)) code = 'api_import'
  const path = pathSegments(url).length ? '/' + pathSegments(url).join('/') : '/'
  const fallbackName = `${method} ${path}`.trim().slice(0, 80)
  return {
    code,
    name: fallbackName || method,
    method,
    url,
    description: '',
    headers: { ...(parsed?.headers ?? {}) },
    body: String(parsed?.body ?? '')
  }
}

/* ------------------------- 接口配方 → curl（反向） ------------------------- */

/**
 * 导出 curl 时默认打码的请求头。
 * 口径与 `packages/common/infra-backend/openapi-workbench` 的 `isSensitiveHeader` 一致：
 * 两处都是「给人看的 curl 文本」，凭据不该出现在工单、截图和聊天记录里。
 * 判定只看头名，不看值：值可能本来就写成 `{{token}}`，替换掉反而更难排查。
 */
const SENSITIVE_HEADER = /(?:^|[-_])(?:authorization|cookie)(?:$|[-_])/
export function isSensitiveHeader(name) {
  const normalized = String(name ?? '').trim().toLowerCase()
  if (SENSITIVE_HEADER.test(normalized)) return true
  return normalized.includes('token') || normalized.includes('api-key') || normalized.includes('apikey')
}

/** POSIX shell 单引号转义：单引号本身要写成 `'\''`，其余字符原样。 */
function shellQuote(text) {
  return `'${String(text ?? '').replace(/'/g, "'\\''")}'`
}

/**
 * 接口配方 → curl 命令。与 `parseCurl` 互为逆运算（往返一致性见 `test/curl.test.mjs`）：
 * 同一份「方法 + URL + 头 + 体」既能粘进命令行，也能从命令行粘回来。
 *
 * - 方法一律显式写 `--request`，不依赖 curl 的「有请求体就 POST」推断；
 * - URL 与每个请求头、请求体都用单引号包起来，`{{name}}` 占位符原样保留；
 * - GET/HEAD 不输出请求体（与 `parseCurl` 丢掉 GET 请求体、与后端校验同一口径）；
 * - `maskSecrets` 为真时，`Authorization` / `Cookie` / 含 `token`、`api-key` 的头值替换成 `***`。
 *
 * @param {{ method?: string, url?: string, headers?: Record<string, unknown>, body?: string }} content
 * @param {{ maskSecrets?: boolean }} [options]
 * @returns {string}
 */
export function buildCurl(content, options = {}) {
  const method = String(content?.method ?? 'GET').trim().toUpperCase()
  if (!HTTP_METHODS.includes(method)) {
    throw new CurlError(`不支持的请求方法：${method}（只支持 ${HTTP_METHODS.join('、')}）`)
  }
  const url = String(content?.url ?? '').trim()
  if (!url) throw new CurlError('没有接口地址：接口配方里需要有 URL')
  const mask = options.maskSecrets === true
  const lines = [`curl --request ${method} ${shellQuote(url)}`]
  const headers = content?.headers
  if (headers && typeof headers === 'object' && !Array.isArray(headers)) {
    for (const [rawName, rawValue] of Object.entries(headers)) {
      const name = String(rawName ?? '').trim()
      // 空头名等于没有这个头：与 content() 落库前 `filter(header => header.name.trim())` 对齐。
      if (!name) continue
      const value = mask && isSensitiveHeader(name) ? '***' : String(rawValue ?? '')
      lines.push(`  --header ${shellQuote(`${name}: ${value}`)}`)
    }
  }
  const body = typeof content?.body === 'string' ? content.body : ''
  if (body.trim() && method !== 'GET' && method !== 'HEAD') {
    lines.push(`  --data-raw ${shellQuote(body)}`)
  }
  return lines.join(' \\\n')
}
