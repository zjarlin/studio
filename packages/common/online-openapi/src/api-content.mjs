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
  const allowed = new Set(['method', 'url', 'headers', 'body', 'description'])
  if (Object.keys(content).some((key) => !allowed.has(key))) throw new Error('接口内容包含未支持字段')
  if (!API_METHODS.has(content.method)) throw new Error('接口方法只支持 GET、POST、PUT、PATCH、DELETE 或 HEAD')
  if (typeof content.url !== 'string' || !content.url.trim() || content.url.length > 2048) {
    throw new Error('接口地址需要 1 至 2048 个字符')
  }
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
