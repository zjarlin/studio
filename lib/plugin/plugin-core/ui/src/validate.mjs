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
