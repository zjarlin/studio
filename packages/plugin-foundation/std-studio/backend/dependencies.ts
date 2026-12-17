interface PluginMarketManifest {
  id: string
  version?: string
  requires?: readonly string[]
  optional?: readonly string[]
}

// 无版本条目来自编译期注册。外部目录只接受三段正式版，忽略预发布版。
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/

export function latestReleases(entries: readonly PluginMarketManifest[]) {
  const releases = new Map<string, PluginMarketManifest>()
  for (const entry of entries) {
    const version = entry.version
    if (version !== undefined && !stable.test(version)) {
      continue
    }
    const previous = releases.get(entry.id)
    if (previous?.version && version && compareStable(previous.version, version) >= 0) {
      continue
    }
    releases.set(entry.id, entry)
  }
  return releases.values()
}

export function compareStable(left: string, right: string) {
  const a = left.split('+')[0]!.split('.')
  const b = right.split('+')[0]!.split('.')
  for (const [index, part] of a.entries()) {
    const other = b[index]!
    if (part !== other) {
      return part.length - other.length || (part > other ? 1 : -1)
    }
  }
  return 0
}

// 先检查完整依赖图，再执行任何装载动作，避免环前面的分支已产生副作用。
export function installationOrder(id: string, catalog: ReadonlyMap<string, Pick<PluginMarketManifest, 'requires' | 'optional'>>) {
  const ordered = new Set<string>()
  const path = new Set<string>()
  function visit(current: string) {
    if (ordered.has(current)) {
      return
    }
    if (path.has(current)) {
      throw new Error(`插件循环依赖：${[...path, current].join(' -> ')}`)
    }
    path.add(current)
    const manifest = catalog.get(current)
    for (const dependency of manifest?.requires ?? []) {
      if (manifest?.optional?.includes(dependency)) {
        throw new Error(`${current} 同时声明必需和可选依赖：${dependency}`)
      }
      visit(dependency)
    }
    path.delete(current)
    ordered.add(current)
  }
  visit(id)
  return [...ordered]
}
