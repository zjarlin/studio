// 插件注册表：图元/插件注册、注销与解析；冲突 fail fast，不静默覆盖。
// 与 validate 配套：注册前先校验，非法插件直接抛错。

import { validateCanvasPlugin } from './validate.mjs'

const plugins = new Map()
const listeners = new Set()
const leases = new Map()

/** 宿主订阅注册变化，卸载后释放订阅。 */
export function subscribeRegistry(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function notifyRegistry() {
  for (const listener of listeners) listener()
}

/** 多个编辑器共用插件实例；最后一个使用者卸载时才释放本 API 安装的插件。 */
export function acquirePlugins(list) {
  const acquired = []
  try {
    for (const plugin of list) {
      const existing = plugins.get(plugin.id)
      if (existing && existing !== plugin) throw new Error(`插件标识已注册：${plugin.id}`)
      if (!existing) registerPlugins(plugin)
      const lease = leases.get(plugin) ?? { count: 0, owned: !existing }
      lease.count++
      leases.set(plugin, lease)
      acquired.push([plugin, lease])
    }
  } catch (error) {
    try {
      release(acquired)
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], '插件装配失败且回滚时发生错误', {
        cause: error
      })
    }
    throw error
  }
  let released = false
  return () => {
    if (released) return
    released = true
    release(acquired)
  }
}

function release(acquired) {
  const errors = []
  for (const [plugin, lease] of [...acquired].reverse()) {
    if (leases.get(plugin) !== lease) continue
    if (--lease.count !== 0) continue
    leases.delete(plugin)
    if (lease.owned && plugins.get(plugin.id) === plugin) {
      try {
        unregisterPlugin(plugin.id)
      } catch (error) {
        errors.push(error)
      }
    }
  }
  if (errors.length) throw new AggregateError(errors, '释放画布插件时发生错误')
}
const symbolsByCode = new Map()
const eventsByCode = new Map()
const propertiesByCode = new Map()

function removePlugin(plugin, invokeDispose) {
  try {
    if (invokeDispose) {
      plugin.dispose?.()
    }
  } finally {
    for (const symbol of plugin.symbols) {
      symbolsByCode.delete(symbol.id)
      eventsByCode.delete(symbol.id)
      propertiesByCode.delete(symbol.id)
    }
    plugins.delete(plugin.id)
    notifyRegistry()
  }
}

/** 注册插件包：id 冲突或图元 code 冲突直接抛错（对齐 RuleFactCatalog 策略）。 */
export function registerPlugins(list) {
  const incoming = Array.isArray(list) ? list : [list]
  const incomingPluginIds = new Set()
  const incomingSymbolIds = new Set()
  for (const plugin of incoming) {
    if (!plugin?.id) {
      throw new Error('插件缺少 id')
    }
    if (plugins.has(plugin.id)) {
      throw new Error(`插件标识已注册：${plugin.id}`)
    }
    if (incomingPluginIds.has(plugin.id)) {
      throw new Error(`插件标识重复：${plugin.id}`)
    }
    incomingPluginIds.add(plugin.id)
    const errors = validateCanvasPlugin(plugin)
    if (errors.length > 0) {
      throw new Error(`插件 ${plugin.id} 校验失败：${errors.join('；')}`)
    }
    for (const symbol of plugin.symbols) {
      if (symbolsByCode.has(symbol.id)) {
        throw new Error(`图元标识已注册：${symbol.id}`)
      }
      if (incomingSymbolIds.has(symbol.id)) {
        throw new Error(`图元标识重复：${symbol.id}`)
      }
      incomingSymbolIds.add(symbol.id)
    }
  }

  const installed = []
  try {
    for (const plugin of incoming) {
      plugins.set(plugin.id, plugin)
      for (const symbol of plugin.symbols) {
        symbolsByCode.set(symbol.id, symbol)
        eventsByCode.set(symbol.id, symbol.events ?? [])
        propertiesByCode.set(symbol.id, symbol.properties ?? [])
      }
      installed.push(plugin)
      plugin.setup?.()
    }
  } catch (error) {
    const rollbackErrors = []
    for (const plugin of installed.reverse()) {
      try {
        removePlugin(plugin, true)
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError)
      }
    }
    if (rollbackErrors.length) {
      throw new AggregateError([error, ...rollbackErrors], '插件装配失败且回滚时发生错误', {
        cause: error
      })
    }
    throw error
  }
  notifyRegistry()
  return plugins.size
}

/** 注销插件包：移除其全部图元与贡献。 */
export function unregisterPlugin(id) {
  const plugin = plugins.get(id)
  if (!plugin) {
    return false
  }
  leases.delete(plugin)
  removePlugin(plugin, true)
  return true
}

export function resolveSymbol(code) {
  return symbolsByCode.get(code)
}

export function resolveEvents(code) {
  return eventsByCode.get(code) ?? []
}

export function resolveProperties(code) {
  return propertiesByCode.get(code) ?? []
}

/** 汇总指定界面插槽的组件贡献，保持插件注册顺序。 */
export function resolveSlots(slot) {
  const components = []
  for (const plugin of plugins.values()) {
    components.push(...(plugin.slots?.[slot] ?? []))
  }
  return components
}

/** 已注册图元标识列表，供调色板与测试使用。 */
export function registeredSymbolCodes() {
  return [...symbolsByCode.keys()]
}

/** 清空注册表，供测试隔离。 */
export function clearRegistry() {
  const errors = []
  for (const plugin of [...plugins.values()].reverse()) {
    try {
      removePlugin(plugin, true)
    } catch (error) {
      errors.push(error)
    }
  }
  leases.clear()
  if (errors.length) throw new AggregateError(errors, '清空画布插件时发生错误')
}
