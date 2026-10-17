// 前端插件内核：注册、热更新、资产解析与订阅。冲突 fail fast，不静默覆盖。
// 插件按菜单粒度划分；故障上报与维修任务这类有机交集业务合并为一个插件。

import { validatePluginDescriptor, validatePluginSet } from './validate.mjs'

const plugins = new Map()
const listeners = new Set()

/** 由内容推导修订号：内容变化即换修订号，用于资产与插件的热更新判断。 */
export function contentRevision(value) {
  const text = JSON.stringify(value ?? null)
  let hash = 5381
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0
  }
  return `r${hash.toString(16)}`
}

/** 宿主订阅插件变化；返回释放函数。 */
export function subscribeKernel(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function notifyKernel() {
  for (const listener of listeners) listener()
}

/**
 * 插件是否参与装配。
 *
 * `enabled: false` 表示插件已装载但停用：仍出现在已装载集合里（便于诊断与热更新对比），
 * 但不贡献任何资产，因此它的菜单、页面与接口都不会被解析到。
 */
export function isPluginEnabled(id) {
  return plugins.get(id)?.enabled !== false
}

/** 参与装配的插件标识，按标识排序。 */
export function enabledPluginIds() {
  return registeredPluginIds().filter(isPluginEnabled)
}

/** 已装载插件标识，按标识排序。 */
export function registeredPluginIds() {
  return [...plugins.keys()].sort()
}

/** 读取插件描述。 */
export function pluginDescriptor(id) {
  return plugins.get(id)
}

/** 全部已装载插件，按标识排序。 */
export function listPlugins() {
  return registeredPluginIds().map((id) => plugins.get(id))
}

/** 按 `kind + key` 定位资产归属。 */
export function pluginOfAsset(kind, key) {
  for (const id of enabledPluginIds()) {
    if (plugins.get(id).assets.some((asset) => asset.kind === kind && asset.key === key)) {
      return id
    }
  }
  return undefined
}

/** 解析单条资产，返回资产本身与归属插件。 */
export function resolveAsset(kind, key) {
  const pluginId = pluginOfAsset(kind, key)
  if (!pluginId) return undefined
  const asset = plugins.get(pluginId).assets.find((entry) => entry.kind === kind && entry.key === key)
  return { pluginId, asset }
}

/**
 * 解析某一类全部资产（装配视图）：只统计启用插件。
 *
 * 停用插件的资产不进入装配，因此菜单、页面与接口都不会被解析到。
 */
export function resolveAssets(kind) {
  return collectAssets(kind, enabledPluginIds())
}

/**
 * 解析某一类全部资产（诊断视图）：包含停用插件。
 *
 * 用于快照对照与「为什么某个分支没出现」的排查，不参与运行期装配。
 */
export function resolveAllAssets(kind) {
  return collectAssets(kind, registeredPluginIds())
}

function collectAssets(kind, ids) {
  const resolved = []
  for (const id of ids) {
    for (const asset of plugins.get(id).assets) {
      if (asset.kind === kind) resolved.push({ pluginId: id, asset })
    }
  }
  return resolved
}

/** 注册单个插件：同修订号重复注册视为无变更。 */
export function registerPlugin(descriptor) {
  const errors = validatePluginDescriptor(descriptor)
  if (errors.length > 0) {
    throw new Error(`插件校验失败：${errors.join('；')}`)
  }
  const existing = plugins.get(descriptor.id)
  if (existing?.revision === descriptor.revision) return 'unchanged'
  if (existing) {
    const conflict = assetConflictWithin(descriptor)
    if (conflict) throw new Error(conflict)
    plugins.set(descriptor.id, descriptor)
    notifyKernel()
    return 'updated'
  }
  const conflict = assetConflictWithin(descriptor)
  if (conflict) throw new Error(conflict)
  plugins.set(descriptor.id, descriptor)
  notifyKernel()
  return 'installed'
}

/**
 * 资产冲突检查：在全部已装载插件范围内进行，不受 `enabled` 影响。
 *
 * 停用只决定资产是否参与装配，不改变归属语义——同一资产仍只能由一个插件声明，
 * 否则重新启用时会变成两个插件的争用。这里的口径与 `validatePluginSet` 保持一致。
 */
function assetConflictWithin(descriptor) {
  for (const asset of descriptor.assets) {
    for (const id of registeredPluginIds()) {
      if (id === descriptor.id) continue
      if (plugins.get(id).assets.some((entry) => entry.kind === asset.kind && entry.key === asset.key)) {
        return `资产 ${asset.kind}/${asset.key.replace(/^\/+/, '')} 已由插件 ${id} 声明`
      }
    }
  }
  return undefined
}

/** 卸载插件；仍被其他插件依赖时拒绝卸载。 */
export function unregisterPlugin(id) {
  if (!plugins.has(id)) return false
  const dependents = registeredPluginIds()
    .filter((candidate) => candidate !== id)
    .filter((candidate) => (plugins.get(candidate).requires ?? []).includes(id))
  if (dependents.length > 0) {
    throw new Error(`插件 ${id} 仍被依赖，不能卸载：${dependents.join('、')}`)
  }
  plugins.delete(id)
  notifyKernel()
  return true
}

/**
 * 以期望集合整体热更新。
 *
 * 先整体校验再提交：任一条目非法、依赖缺失或资产冲突时目录保持原状并返回 errors。
 */
export function applyPluginSet(descriptors) {
  const errors = validatePluginSet(descriptors)
  const dependents = removalDependents(descriptors)
  errors.push(...dependents)
  if (errors.length > 0) {
    return { ok: false, errors, added: [], updated: [], removed: [], unchanged: [] }
  }
  const next = new Map(descriptors.map((descriptor) => [descriptor.id, descriptor]))
  const added = []
  const updated = []
  const unchanged = []
  for (const descriptor of descriptors) {
    const existing = plugins.get(descriptor.id)
    if (!existing) added.push(descriptor.id)
    else if (existing.revision !== descriptor.revision) updated.push(descriptor.id)
    else unchanged.push(descriptor.id)
  }
  const removed = registeredPluginIds().filter((id) => !next.has(id))
  plugins.clear()
  for (const descriptor of descriptors) plugins.set(descriptor.id, descriptor)
  notifyKernel()
  return {
    ok: true,
    errors: [],
    added: added.sort(),
    updated: updated.sort(),
    removed,
    unchanged: unchanged.sort()
  }
}

function removalDependents(descriptors) {
  const nextIds = new Set(descriptors.map((descriptor) => descriptor.id))
  const errors = []
  for (const id of registeredPluginIds()) {
    if (nextIds.has(id)) continue
    const dependents = descriptors
      .filter((descriptor) => (descriptor.requires ?? []).includes(id))
      .map((descriptor) => descriptor.id)
      .sort()
    if (dependents.length > 0) {
      errors.push(`插件 ${id} 仍被依赖，不能卸载：${dependents.join('、')}`)
    }
  }
  return errors
}

/** 清空内核状态，仅用于测试与宿主销毁。 */
export function clearKernel() {
  plugins.clear()
  notifyKernel()
}

export { isPluginEnabled as requireEnabled }
