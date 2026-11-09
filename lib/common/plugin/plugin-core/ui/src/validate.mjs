// 前端插件清单校验：返回中文错误列表，空数组表示合法。纯函数，不执行插件代码。

const ASSET_KINDS = ['menu', 'page', 'widget', 'api', 'theme', 'branding', 'panel', 'command']

/** 校验单个前端插件描述。 */
export function validatePluginDescriptor(descriptor) {
  const errors = []
  const id = descriptor?.id
  if (!id || typeof id !== 'string') {
    errors.push('插件缺少标识')
  }
  if (!descriptor?.name || typeof descriptor.name !== 'string') {
    errors.push(`插件 ${id ?? ''} 缺少名称`)
  }
  if (!descriptor?.version || typeof descriptor.version !== 'string') {
    errors.push(`插件 ${id ?? ''} 缺少版本`)
  }
  if (!descriptor?.revision || typeof descriptor.revision !== 'string') {
    errors.push(`插件 ${id ?? ''} 缺少修订号`)
  }
  const assets = descriptor?.assets
  if (!Array.isArray(assets)) {
    errors.push(`插件 ${id ?? ''} 缺少资产列表`)
    return errors
  }
  const seen = new Set()
  for (const asset of assets) {
    if (!ASSET_KINDS.includes(asset?.kind)) {
      errors.push(`插件 ${id} 的资产种类不合法：${asset?.kind ?? ''}`)
      continue
    }
    if (!asset.key || typeof asset.key !== 'string') {
      errors.push(`插件 ${id} 的 ${asset.kind} 资产缺少标识`)
      continue
    }
    if (!asset.revision || typeof asset.revision !== 'string') {
      errors.push(`插件 ${id} 的 ${asset.kind}/${asset.key} 资产缺少修订号`)
    }
    const identity = `${asset.kind}/${asset.key}`
    if (seen.has(identity)) {
      errors.push(`插件 ${id} 内资产重复：${identity}`)
    }
    seen.add(identity)
  }
  if (descriptor?.requires !== undefined && !Array.isArray(descriptor.requires)) {
    errors.push(`插件 ${id} 的依赖必须是数组`)
  }
  return errors
}

/**
 * 检测插件依赖环，返回中文错误列表。
 *
 * 与 JVM 侧 `PluginManifest.kt` 的环检测同一口径：依赖必须能拓扑排序，
 * 否则「按依赖顺序装载」没有定义——此前前端只校验依赖是否存在，
 * 环形依赖会被装载成功，与契约里「先整体校验（必填、依赖、环、资产冲突）」不一致。
 */
export function detectDependencyCycle(descriptors) {
  const dependencies = new Map(
    (descriptors ?? []).map((descriptor) => [descriptor?.id, descriptor?.requires ?? []])
  )
  const errors = []
  const visiting = new Set()
  const visited = new Set()
  const reported = new Set()

  const visit = (id, path) => {
    if (visited.has(id)) return
    if (visiting.has(id)) {
      // 只报一次：同一环从不同入口会被重复发现。
      const start = path.indexOf(id)
      const cycle = [...path.slice(start < 0 ? 0 : start), id]
      const signature = [...cycle].sort().join('|')
      if (!reported.has(signature)) {
        reported.add(signature)
        errors.push(`插件存在循环依赖：${cycle.join(' -> ')}`)
      }
      return
    }
    visiting.add(id)
    for (const dependency of dependencies.get(id) ?? []) {
      // 依赖不存在的插件交给调用方按「缺少依赖」报错，这里不重复报。
      if (!dependencies.has(dependency)) continue
      visit(dependency, [...path, id])
    }
    visiting.delete(id)
    visited.add(id)
  }

  for (const id of dependencies.keys()) {
    visit(id, [])
  }
  return errors
}

/** 校验一批插件描述及其资产归属冲突。 */
export function validatePluginSet(descriptors) {
  const errors = []
  const ids = new Set()
  for (const descriptor of descriptors) {
    errors.push(...validatePluginDescriptor(descriptor))
    if (ids.has(descriptor?.id)) {
      errors.push(`插件标识重复：${descriptor.id}`)
    }
    ids.add(descriptor?.id)
  }
  const known = new Set(descriptors.map((descriptor) => descriptor?.id).filter(Boolean))
  for (const descriptor of descriptors) {
    for (const dependency of descriptor?.requires ?? []) {
      if (!known.has(dependency)) {
        errors.push(`插件 ${descriptor.id} 缺少依赖：${dependency}`)
      }
    }
  }
  errors.push(...detectDependencyCycle(descriptors))
  const owners = new Map()
  for (const descriptor of descriptors) {
    for (const asset of descriptor?.assets ?? []) {
      const identity = `${asset?.kind}/${asset?.key}`
      const owner = owners.get(identity)
      if (owner && owner !== descriptor.id) {
        errors.push(`资产重复：${identity} 由 ${owner} 与 ${descriptor.id} 同时声明`)
        continue
      }
      owners.set(identity, descriptor.id)
    }
  }
  return errors
}
