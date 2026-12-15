export function definePlugin(plugin) {
  if (!plugin?.name || typeof plugin.apply !== 'function') {
    throw new TypeError('插件必须声明 name 和 apply')
  }
  return plugin
}

function validateActions({ scopedActions, scopedOperator, entry }) {
  if (scopedActions === undefined) { return }
  if (scopedOperator !== true || !entry.backend) {
    throw Error('声明 scopedActions 必须启用 scopedOperator 并提供后端入口')
  }
  if (!Array.isArray(scopedActions) || !scopedActions.length || scopedActions.length > 64) {
    throw Error('scopedActions 应包含 1 至 64 项操作')
  }
  const codes = new Set()
  const requests = new Set()
  for (const action of scopedActions) {
    if (!action || typeof action !== 'object' || Array.isArray(action) ||
        Object.keys(action).some(key => !['code', 'name', 'requests'].includes(key))) {
      throw Error('插件操作只允许 code、name 和 requests 字段')
    }
    const { code, name } = action
    if (typeof code !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(code) || codes.has(code)) {
      throw Error('插件操作码无效或重复')
    }
    codes.add(code)
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 64) {
      throw Error(`操作 ${code} 的名称应为 1 至 64 个字符`)
    }
    if (!Array.isArray(action.requests) || !action.requests.length || action.requests.length > 128) {
      throw Error(`操作 ${code} 需要声明 1 至 128 个请求`)
    }
    for (const request of action.requests) {
      if (typeof request !== 'string' || request.length > 256 ||
          !/^(?:POST|PUT|PATCH|DELETE) (?!\/api\/plugins(?:\/|$))(?:\/[\w-]+)+$/.test(request) || requests.has(request)) {
        throw Error(`操作 ${code} 的请求无效或重复，应为方法和精确路径，例如 POST /iot/alerts/acknowledge`)
      }
      requests.add(request)
    }
  }
}

export function defineManifest(input) {
  const validId = id => typeof id === 'string' && id.length <= 128 && /^std-plugin-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
  if (input?.schemaVersion !== 1 || input.hostApi !== 1 || !validId(input.id) ||
    (input.scopedOperator !== undefined && typeof input.scopedOperator !== 'boolean') ||
    !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(input.version) ||
    !input.name?.trim() || !input.publisher?.trim() || !input.entry || !Object.keys(input.entry).length ||
    'builtIn' in input || 'hostManaged' in input || 'migrations' in input) {
    throw new Error('无效的插件清单')
  }
  for (const [side, file] of Object.entries(input.entry)) {
    if (!['backend', 'frontend'].includes(side) || !file.startsWith(`${side}/`) || !/^[\w./-]+\.mjs$/.test(file) ||
        file.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('无效的插件入口')
    }
  }
  validateActions(input)
  const seen = new Set([input.id])
  for (const list of [input.requires ?? [], input.optional ?? []]) {
    if (!Array.isArray(list) || list.length > 64) throw new Error('无效的依赖列表')
    for (const id of list) {
      if (!validId(id) || seen.has(id)) throw new Error(`无效或重复的依赖：${id}`)
      seen.add(id)
    }
  }
  return input
}
