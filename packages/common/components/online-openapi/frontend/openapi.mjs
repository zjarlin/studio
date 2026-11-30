// OpenAPI → 接口资产草稿：只做「标准 OpenAPI 3 / Swagger 2 的 paths 映射」，不猜业务语义。
// 纯函数，不碰网络；已存在的标识由调用方决定跳过或改名，这里只保证本批次内不重复。
//
// 只接受 JSON 文档。YAML 需要一个完整的 YAML 解析器（缩进、锚点、多行标量），
// 自己写子集会静默解析错，所以直接提示用户导出 JSON——OpenAPI 的 JSON 与 YAML 等价。

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head']
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/
/**
 * 一次导入的条数上限。
 *
 * 500 是**导入**的保护：一份粘贴错的文件（比如把整个 Swagger Hub 导出丢进来）不该
 * 在浏览器里跑几千次 `PUT /resource`。后端同步（`openapi-sync.mjs`）要放宽它 ——
 * 那边的文档由本应用的路由表生成（当前 570 条 operation），而「建几条」由配额与
 * 用户在同步对话框里的勾选决定，不由这个数决定。
 */
const MAX_OPERATIONS = 500
/** 放宽后的硬顶：再大就不是「一份文档」而是「一份目录」了。 */
const MAX_OPERATIONS_LIMIT = 5000

export class OpenApiError extends Error {
  constructor(message) {
    super(message)
    this.name = 'OpenApiError'
  }
}

const clone = (value) => JSON.parse(JSON.stringify(value))

/** 文本 → 文档对象；YAML 直接给出可执行的改用 JSON 的提示。 */
export function parseOpenApiDocument(text) {
  const source = String(text ?? '').trim()
  if (!source) throw new OpenApiError('OpenAPI 内容为空')
  if (!source.startsWith('{')) {
    throw new OpenApiError(
      '只支持 OpenAPI 的 JSON 文档（.json）。YAML 与 JSON 等价，请在 Swagger/Postman 里导出为 JSON 后再导入'
    )
  }
  let document
  try {
    document = JSON.parse(source)
  } catch (cause) {
    throw new OpenApiError('OpenAPI JSON 解析失败：' + (cause instanceof Error ? cause.message : String(cause)))
  }
  if (!document || typeof document !== 'object') throw new OpenApiError('OpenAPI 顶层必须是对象')
  if (typeof document.openapi !== 'string' && typeof document.swagger !== 'string') {
    throw new OpenApiError('缺少 openapi 或 swagger 版本字段，不像是 OpenAPI 文档')
  }
  if (!document.paths || typeof document.paths !== 'object') {
    throw new OpenApiError('OpenAPI 文档缺少 paths')
  }
  return document
}

function slug(text, fallback) {
  const normalized = String(text ?? '')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
  const candidate = normalized || fallback
  return /^[0-9]/.test(candidate) ? 'api_' + candidate : candidate
}

function uniqueCode(base, taken) {
  let code = base.slice(0, 80)
  if (!IDENTIFIER.test(code)) code = 'api_' + code.replace(/[^A-Za-z0-9_]/g, '_')
  if (!IDENTIFIER.test(code)) code = 'api_import'
  let index = 2
  let candidate = code
  while (taken.has(candidate)) {
    const suffix = '_' + index
    candidate = code.slice(0, 80 - suffix.length) + suffix
    index += 1
  }
  taken.add(candidate)
  return candidate
}

/** 服务器基地址：优先参数覆盖，其次 servers[0].url / Swagger 2 的 scheme+host+basePath。 */
export function openApiBaseUrl(document, override = '') {
  const custom = String(override ?? '').trim()
  if (custom) return custom.replace(/\/+$/, '')
  const servers = Array.isArray(document?.servers) ? document.servers : []
  const serverUrl = typeof servers[0]?.url === 'string' ? servers[0].url.trim() : ''
  if (serverUrl) return serverUrl.replace(/\/+$/, '')
  if (typeof document?.host === 'string') {
    const scheme = Array.isArray(document.schemes) && document.schemes[0] ? document.schemes[0] : 'https'
    const basePath = typeof document.basePath === 'string' ? document.basePath : ''
    return `${scheme}://${document.host}${basePath}`.replace(/\/+$/, '')
  }
  return ''
}

function resolveRef(document, value) {
  if (!value || typeof value !== 'object') return value
  if (typeof value.$ref !== 'string') return value
  const match = /^#\/components\/(schemas|requestBodies|parameters)\/(.+)$/.exec(value.$ref)
  if (!match) return value
  const bucket = match[1]
  const name = match[2].replace(/~1/g, '/').replace(/~0/g, '~')
  return document.components?.[bucket]?.[name] ?? value
}

/** 请求体示例：只在真的能确定一个对象时给，不编造字段。 */
function bodySample(document, operation) {
  const raw = resolveRef(document, operation.requestBody)
  const content = raw?.content && typeof raw.content === 'object' ? raw.content : undefined
  if (!content) return ''
  const entry =
    content['application/json'] ??
    Object.values(content).find((item) => item && typeof item === 'object')
  const example = entry?.example ?? entry?.schema?.example
  if (example !== undefined) return JSON.stringify(example, null, 2)
  const properties = resolveRef(document, entry?.schema)?.properties
  if (!properties || typeof properties !== 'object') return ''
  const sample = {}
  for (const [key, schemaValue] of Object.entries(properties).slice(0, 20)) {
    const schema = resolveRef(document, schemaValue) ?? {}
    const value = schema.example
    if (value !== undefined) sample[key] = value
    else if (schema.enum?.length) sample[key] = schema.enum[0]
    else if (schema.type === 'number' || schema.type === 'integer') sample[key] = 0
    else if (schema.type === 'boolean') sample[key] = false
    else sample[key] = ''
  }
  return JSON.stringify(sample, null, 2)
}

/**
 * 可选查询参数里哪些必须做成占位符。
 *
 * OpenAPI 把「不传也能返回 200」的参数标成可选，但组态要的是「某台设备、某个物模型」，
 * `assembly/latest?id=` 少了 id 只会返回空数组。所以除 required 外，把能唯一定位资源的
 * 参数也做成 `{{name}}`：以 id 结尾（id/deviceId/productId…）、code、key、component。
 * 分页、关键词、时间这类过滤器仍然留在 URL 之外，避免每个接口都强迫调用方填一堆值。
 */
const LOCATING_QUERY = /(^id$|Id$|^code$|^key$|^component$)/

function parameters(document, pathItem, operation) {
  // 路径级与操作级参数都要算：路径级常见于 /devices/{id}/points 这类公共参数。
  const pathLevel = Array.isArray(pathItem.parameters) ? pathItem.parameters : []
  const fromOperation = Array.isArray(operation.parameters) ? operation.parameters : []
  const all = [...pathLevel, ...fromOperation].map((item) => resolveRef(document, item))
  const headers = {}
  const query = []
  for (const parameter of all) {
    if (!parameter || typeof parameter !== 'object') continue
    const name = String(parameter.name ?? '')
    if (!name) continue
    if (parameter.in === 'header' && typeof parameter.example === 'string') headers[name] = parameter.example
    if (parameter.in !== 'query') continue
    if (parameter.required === true || LOCATING_QUERY.test(name)) query.push(name)
  }
  return { headers, query }
}

/**
 * 文档 → 接口资产草稿。
 *
 * - 标识优先用 operationId，其次 method + path；同批次自动去重；
 * - URL = baseUrl + path，必需的 query 参数以 {{name}} 占位（运行时从动作 value 取值）；
 * - 请求体只写 OpenAPI 里给出的 example，不编造字段。
 */
export function openApiOperations(document, options = {}) {
  // `pathsOnly`：文档里的 `servers[0].url` 是**宿主**的部署前缀（`/admin-api`），
  // 而宿主接口资产存的是「前缀之后」的路径 —— 前缀由宿主请求客户端的 baseURL 补。
  // 用它而不是 `baseUrl: ''`：后者在 `openApiBaseUrl` 里与「没传」同义，会回落
  // 到 `servers[0]`，于是每条 URL 都多一段 `/admin-api`（症状是运维在资产里看到
  // 一个前端从来不这么写的地址，而请求仍然能通）。
  const baseUrl = options.pathsOnly === true ? '' : openApiBaseUrl(document, options.baseUrl)
  const maxOperations = Number.isInteger(options.maxOperations) && options.maxOperations > 0
    ? Math.min(options.maxOperations, MAX_OPERATIONS_LIMIT)
    : MAX_OPERATIONS
  const taken = new Set()
  const result = []
  for (const [path, pathItem] of Object.entries(document.paths ?? {})) {
    if (!pathItem || typeof pathItem !== 'object') continue
    for (const method of METHODS) {
      const operation = pathItem[method]
      if (!operation || typeof operation !== 'object') continue
      if (result.length >= maxOperations) {
        throw new OpenApiError(`一次最多导入 ${maxOperations} 个接口`)
      }
      const upper = method.toUpperCase()
      const { headers, query } = parameters(document, pathItem, operation)
      const suffix = query.length
        ? '?' + query.map((name) => `${name}={{${slug(name, 'param')}}}`).join('&')
        : ''
      // 路径参数 {id} 一律改成 {{id}}：与查询参数共用同一套运行时插值，
      // 缺值时后端直接报「接口变量缺失」，而不是把 {id} 当字面量发给对方。
      const url = (baseUrl || '') + path.replace(/\{([A-Za-z_][A-Za-z0-9_.-]{0,63})\}/g, '{{$1}}') + suffix
      const code = uniqueCode(slug(operation.operationId, `${method}_${path}`), taken)
      const name = String(operation.summary ?? operation.operationId ?? `${upper} ${path}`).trim().slice(0, 80)
      result.push({
        code,
        name: name || `${upper} ${path}`,
        method: upper,
        url,
        description: String(operation.description ?? '').trim().slice(0, 500),
        ...(Object.keys(headers).length ? { headers } : {}),
        ...(bodySample(document, operation) ? { body: bodySample(document, operation) } : {})
      })
    }
  }
  if (!result.length) throw new OpenApiError('文档里没有可导入的接口（paths 下没有 GET/POST/PUT/PATCH/DELETE/HEAD）')
  return result
}

/** 草稿 → 资产 content；复用后端同一份协议校验前的形状，不额外加字段。 */
export function openApiContent(draft) {
  const content = {
    method: draft.method,
    url: draft.url
  }
  if (draft.headers && Object.keys(draft.headers).length) content.headers = clone(draft.headers)
  if (draft.body) content.body = draft.body
  if (draft.description) content.description = draft.description
  return content
}
