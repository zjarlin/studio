/** 把请求选项拆成路径、查询参数与请求体，策略层与演示适配器共用。 */
export function parseRequest(options) {
  const [path, query = ''] = options.url.split('?')
  const params = {}
  for (const [key, value] of new URLSearchParams(query)) {
    params[key] = key in params ? [].concat(params[key], value) : value
  }
  return { path, params: { ...params, ...options.params }, data: options.data ?? {} }
}
