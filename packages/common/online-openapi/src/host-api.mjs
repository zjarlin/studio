import { API_PLACEHOLDER, validateApiContent } from './api-content.mjs'

/** 宿主路径不能改变请求客户端的 origin/baseURL，也不能穿越已声明路径。 */
export function validateHostPath(url) {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//') || /[\\\s#\x00-\x1f]/.test(url)) {
    throw new Error('宿主接口必须使用安全的根相对路径')
  }
  const path = url.split('?')[0]
  if (/%(?:2f|5c|2e|25|00)/i.test(path) || path.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('宿主接口路径不能包含转义分隔符或目录穿越')
  }
  return url
}

/** 请求桥只接收有界 JSON；原型、函数、循环引用和凭据配置不能穿过变量边界。 */
export function validateApiVariables(value) {
  let nodes = 0
  const visit = (item, depth) => {
    if (++nodes > 10000 || depth > 16) throw new Error('接口变量结构过大')
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return
    if (typeof item === 'number' && Number.isFinite(item)) return
    if (Array.isArray(item)) { item.forEach((entry) => visit(entry, depth + 1)); return }
    if (!item || typeof item !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(item))) throw new Error('接口变量必须是 JSON')
    for (const [key, entry] of Object.entries(item)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('接口变量包含保留字段')
      visit(entry, depth + 1)
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('接口变量必须是 JSON 对象')
  visit(value, 0)
  if (JSON.stringify(value).length > 65536) throw new Error('接口变量不能超过 64 KiB')
  return value
}

function variable(variables, key) {
  if (!Object.hasOwn(variables, key)) throw new Error(`接口变量缺失：${key}`)
  return variables[key]
}
function template(value, variables) {
  if (Array.isArray(value)) return value.map((item) => template(item, variables))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, template(item, variables)]))
  if (typeof value !== 'string') return value
  const match = /^\{\{\s*([A-Za-z_][A-Za-z0-9_.-]{0,63})\s*\}\}$/.exec(value)
  if (match) return variable(variables, match[1])
  return value.replace(API_PLACEHOLDER, (_, key) => scalar(variable(variables, key)))
}
function scalar(value) {
  if (!['string', 'number', 'boolean'].includes(typeof value)) throw new Error('路径或字符串占位符只接受标量')
  return String(value)
}

/** 仅构造已保存声明允许的 URL、params、data，绝不把 variables 展开成客户端配置。 */
export function hostApiRequest(content, variables = {}) {
  validateApiContent(content)
  if (content.transport !== 'host') throw new Error('不是宿主接口资产')
  validateApiVariables(variables)
  const url = validateHostPath(content.url.replace(API_PLACEHOLDER, (_, key) => encodeURIComponent(scalar(variable(variables, key)))))
  const params = content.params === undefined ? undefined : template(content.params, variables)
  if (params !== undefined && (!params || typeof params !== 'object' || Array.isArray(params))) throw new Error('接口 params 必须解析为 JSON 对象')
  const data = content.data === undefined ? undefined : template(content.data, variables)
  return { method: content.method.toLowerCase(), url, ...(params === undefined ? {} : { params }), ...(data === undefined ? {} : { data }) }
}
