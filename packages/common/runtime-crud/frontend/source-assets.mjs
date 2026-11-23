// 源码图元沙箱的适配层：把「五条固定资源接口」接到 RuntimeCrudService 契约上。
//
// 沙箱里没有宿主容器，但**不该**因此给控制器留一条「自己发请求」的后门：
// 控制器只认服务契约，沙箱只是换一份实现——这就是这份文件存在的全部理由。
// 作者仍然不能提供 URL：所有调用都必须落在下面五条登记过的能力上。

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

/**
 * 资源标识只接受「裸值」，这里**只校验、不编码**。
 *
 * 编码是 `hostApiRequest` 的职责：它把 `{{resource}}` 这类占位符按
 * `encodeURIComponent` 编一次再交给请求客户端（平台契约，见
 * `online-openapi/test/host-api.test.mjs` 的「占位符只编码一次」）。
 * 早先这里先编码、再让占位符编码一次，得到 `%25E8…`；`validateHostPath`
 * 把 `%25` 判成本身就是转义分隔符，于是整个 CRUD 图元在预览里直接报
 * 「宿主接口路径不能包含转义分隔符或目录穿越」，metadata 一条都发不出去。
 *
 * 挡住 `/`、`%`（传已编码值是调用方口径错误）、控制字符与 `.` / `..`，
 * 保证它永远只占 URL 的一个路径段，作者无法用它做路径穿越或注入查询串。
 */
function assertResource(code) {
  if (typeof code !== 'string' || !code || code.length > 128 || /[\\/%\x00-\x1f\x7f]/.test(code)
    || ['.', '..'].includes(code)) {
    throw new Error('资源必须是单一、未编码的路径段')
  }
  return code
}

/**
 * 用「按 code 调用登记能力」的函数构造一份 `RuntimeCrudService`。
 *
 * `invokeApi(code, variables)` 由宿主提供（图元里是 `scada.invokeApi`）。
 * 返回的对象形状与 `shared/index.ts` 里的抽象类一致，所以控制器、页面、
 * 权限判断、cleanRow、并发代数全部原样复用，没有第二套 CRUD 实现。
 */
export function createRuntimeCrudSourceService(invokeApi, signal) {
  if (typeof invokeApi !== 'function') throw new Error('源码图元缺少invokeApi能力')
  const call = async (action, code, variables) => {
    signal?.throwIfAborted()
    const result = await invokeApi(`runtime_crud_${action}`, { resource: assertResource(code), ...variables })
    signal?.throwIfAborted()
    if (action === 'metadata') assertDictionaries(result?.option)
    return result
  }
  return {
    // 沙箱的页面是装配给定的，不提供资源选择；返回空清单即可。
    async listResources() { return [] },
    metadata: (code) => call('metadata', code, {}),
    page: (code, params) => call('page', code, { params: params ?? {} }),
    async create(code, data) { await call('create', code, { data: data ?? {} }) },
    async update(code, data) { await call('update', code, { data: data ?? {} }) },
    async remove(code, id) { await call('delete', code, { params: { id } }) },
    // 资源定义就是 `runtime_resource` 这条资源的一行：读走 page，写走 update。
    async definition(code) {
      const page = await call('page', 'runtime_resource', { params: { code, pageNo: 1, pageSize: 1 } })
      return page?.list?.[0] ?? {}
    },
    async saveDefinition(code, definition) {
      await call('update', 'runtime_resource', { data: { code, definition: JSON.stringify(definition) } })
    }
  }
}
