const actions = Object.freeze({ metadata: 'get', page: 'get', create: 'post', update: 'put', delete: 'delete' })

/** 只声明五条固定资源接口；宿主按路径参数编码resource，不接受作者提供URL。 */
export const RUNTIME_CRUD_SOURCE_APIS = Object.freeze(Object.entries(actions).map(([action, method]) => Object.freeze({
  kind: 'API', code: `runtime_crud_${action}`, name: `Runtime CRUD ${action}`,
  content: Object.freeze({ transport: 'host', method: method.toUpperCase(), url: `/runtime-crud/{{resource}}/${action}`,
    ...(['page', 'delete'].includes(action) ? { params: '{{params}}' } : {}),
    ...(['create', 'update'].includes(action) ? { data: '{{data}}' } : {}) })
})))

function assertDictionaries(option) {
  const pending = [{ value: option, path: 'option' }]
  while (pending.length) {
    const { value, path } = pending.pop()
    if (!value || typeof value !== 'object') continue
    for (const [key, entry] of Object.entries(value)) {
      if (key === 'dicUrl' && entry) throw new Error(`动态字典尚未登记API映射：${path}.dicUrl`)
      if (entry && typeof entry === 'object') pending.push({ value: entry, path: `${path}.${key}` })
    }
  }
}

/** 将原controller与install请求形状接到显式能力；不改控制器、权限或请求结果。 */
export function createRuntimeCrudSourceRequest(invokeApi) {
  if (typeof invokeApi !== 'function') throw new Error('源码图元缺少invokeApi能力')
  const send = async (method, config) => {
    if (!config || typeof config !== 'object' || Object.keys(config).some(key => !['url', 'params', 'data', 'mode', 'signal'].includes(key))) throw new Error('源码CRUD请求只允许固定接口参数')
    const match = typeof config.url === 'string' && /^\/runtime-crud\/([^/?#]+)\/(metadata|page|create|update|delete)$/.exec(config.url)
    if (!match || actions[match[2]] !== method) throw new Error('源码CRUD接口或动态字典未登记API映射')
    let resource
    try { resource = decodeURIComponent(match[1]) } catch { throw new Error('资源编码无效') }
    if (!resource || resource.length > 128 || /[\\/%\x00-\x1f\x7f]/.test(resource) || ['.', '..'].includes(resource) || encodeURIComponent(resource) !== match[1]) throw new Error('资源必须是编码后的单一路径参数')
    config.signal?.throwIfAborted()
    const action = match[2]
    const variables = { resource,
      ...(['page', 'delete'].includes(action) ? { params: config.params ?? {} } : {}),
      ...(['create', 'update'].includes(action) ? { data: config.data ?? {} } : {}) }
    const result = await invokeApi(`runtime_crud_${action}`, variables)
    config.signal?.throwIfAborted()
    if (action === 'metadata') assertDictionaries(result?.option)
    return result
  }
  return Object.freeze(Object.fromEntries(['get', 'post', 'put', 'delete'].map(method => [method, config => send(method, config)])))
}
