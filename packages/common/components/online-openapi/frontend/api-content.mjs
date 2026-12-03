// 接口资产的形状校验：Postman 式的「方法 + URL + 头 + 体」，只存声明、不含凭据。
// 浏览器（保存前与导入前）与 JVM（保存校验）共用同一套规则；
// 与 lib/biz/scada 的 node 沙箱副本保持一致，test/api-content.test.mjs 会对比两份实现。

const API_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'])
const API_HEADER = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/
/** 运行态占位符：URL、请求头、请求体里都可用，由调用方在发送前替换。 */
export const API_PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_.-]{0,63})\s*\}\}/g
const API_FORBIDDEN_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'upgrade',
  'transfer-encoding',
  'expect'
])

/**
 * 校验一份接口资产内容；不合法时抛出带中文原因的错误。
 * @param {Record<string, unknown>} content
 */
export function validateApiContent(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('接口内容应为对象')
  const allowed = new Set(['method', 'url', 'headers', 'body', 'description', 'transport', 'params', 'data', 'responseType', 'requestType', 'logic', 'folderId'])
  if (Object.keys(content).some((key) => !allowed.has(key))) throw new Error('接口内容包含未支持字段')
  if (!API_METHODS.has(content.method)) throw new Error('接口方法只支持 GET、POST、PUT、PATCH、DELETE 或 HEAD')
  if (typeof content.url !== 'string' || !content.url.trim() || content.url.length > 2048) {
    throw new Error('接口地址需要 1 至 2048 个字符')
  }
  // 调用逻辑（TypeScript）与「方法 + URL」并存：接口仍然先发自己的请求，
  // 逻辑负责把响应加工成变量表，必要时再链式调用别的接口。
  if ('logic' in content) validateApiLogic(content.logic)
  const transport = content.transport ?? 'external'
  if (!['external', 'host'].includes(transport)) throw new Error('接口 transport 只支持 external 或 host')
  if (transport === 'host') {
    validateHostApiContent(content)
    return true
  }
  if ('params' in content || 'data' in content || 'responseType' in content || 'requestType' in content) throw new Error('外部接口不支持宿主 params/data/responseType/requestType 声明')
  const sample = content.url.replace(API_PLACEHOLDER, 'x')
  let url
  try {
    url = new URL(sample)
  } catch {
    throw new Error('接口地址格式不正确')
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.hash) {
    throw new Error('接口地址必须是无凭据、无片段的 HTTP(S) URL')
  }
  if (content.headers != null) {
    if (typeof content.headers !== 'object' || Array.isArray(content.headers)) throw new Error('接口请求头应为对象')
    const entries = Object.entries(content.headers)
    if (entries.length > 32) throw new Error('接口请求头最多 32 项')
    for (const [name, value] of entries) {
      if (!API_HEADER.test(name) || API_FORBIDDEN_HEADERS.has(name.toLowerCase())) {
        throw new Error(`接口请求头名称不合法：${name}`)
      }
      if (typeof value !== 'string' || value.length > 2000 || /[\r\n]/.test(value)) {
        throw new Error(`接口请求头 ${name} 的值不合法`)
      }
    }
  }
  if (content.body != null) {
    if (typeof content.body !== 'string' || content.body.length > 65536) throw new Error('接口请求体不能超过 64 KiB')
    if (['GET', 'HEAD'].includes(content.method) && content.body.trim()) throw new Error('GET/HEAD 接口不能配置请求体')
  }
  if (content.description != null) {
    if (typeof content.description !== 'string' || content.description.length > 200) throw new Error('接口说明不能超过 200 个字符')
  }
  return true
}

/**
 * 调用逻辑的形状：只存 TypeScript 源码，不存凭据、不存运行结果。
 * 与 logic.mjs 的 parseApiLogic 同一套上限；两份实现必须逐字一致（有对照测试）。
 */
export function validateApiLogic(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('调用逻辑应为对象')
  if (Object.keys(value).some((key) => !['language', 'source'].includes(key))) throw new Error('调用逻辑包含未支持字段')
  if (value.language !== 'ts') throw new Error('调用逻辑只支持 TypeScript')
  const source = typeof value.source === 'string' ? value.source.trim() : ''
  if (!source) throw new Error('调用逻辑源码不能为空')
  if (source.length > 16384) throw new Error('调用逻辑不能超过 16384 个字符')
}

/** 宿主声明只保存纯 JSON 参数模板，不接受作者覆盖认证、租户或客户端配置。 */
export function validateHostApiContent(content) {
  if ('requestType' in content && !['json', 'multipart'].includes(content.requestType)) throw new Error('宿主请求只支持 json 或 multipart')
  if (content.requestType === 'multipart' && (content.method !== 'POST' || 'data' in content || content.responseType === 'blob')) throw new Error('multipart只支持POST且不能配置data模板或blob响应')
  if ('responseType' in content && !['json', 'blob'].includes(content.responseType)) throw new Error('宿主响应只支持 json 或 blob')
  if (content.responseType === 'blob' && content.method !== 'GET') throw new Error('下载接口只支持 GET')
  const sample = content.url.replace(API_PLACEHOLDER, 'x')
  const path = sample.split('?')[0]
  if (!sample.startsWith('/') || sample.startsWith('//') || /[\\\s#\x00-\x1f]/.test(sample) ||
      /%(?:2f|5c|2e|25|00)/i.test(path) || path.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('宿主接口必须使用安全的根相对路径')
  }
  if ('headers' in content || 'body' in content) throw new Error('宿主接口不能配置请求头或原始请求体')
  if (['GET', 'HEAD'].includes(content.method) && 'data' in content) throw new Error('GET/HEAD 接口不能配置请求体')
  if (content.description != null && (typeof content.description !== 'string' || content.description.length > 200)) throw new Error('接口说明不能超过 200 个字符')
  const check = (item, depth = 0) => {
    if (depth > 16) throw new Error('接口参数模板层级过深')
    if (item === null || ['string', 'boolean'].includes(typeof item) || (typeof item === 'number' && Number.isFinite(item))) return
    if (!item || typeof item !== 'object' || (!Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item)))) throw new Error('接口参数模板必须是 JSON')
    for (const [key, value] of Object.entries(item)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('接口参数模板包含保留字段')
      check(value, depth + 1)
    }
  }
  for (const key of ['params', 'data']) {
    if (!(key in content)) continue
    check(content[key])
    if (JSON.stringify(content[key]).length > 65536) throw new Error('接口参数模板不能超过 64 KiB')
  }
}
