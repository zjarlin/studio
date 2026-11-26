import { analyzeAssetReferences, validateResource } from './assets.mjs'

const kinds = { views: 'SCREEN', variables: 'VARIABLE', functions: 'FUNCTION', scripts: 'SCRIPT', flows: 'FLOW', dashboards: 'DASHBOARD', symbols: 'SYMBOL', controls: 'CONTROL_LOGIC', apis: 'API' }
const moduleOf = (asset) => Object.keys(kinds).find((key) => kinds[key] === asset.kind)
const bindingKey = (deviceId, key) => JSON.stringify([deviceId, key])

function matchingAsset(asset, target) {
  return target.find((candidate) => asset.kind === 'SCREEN'
    ? candidate.kind === 'SCREEN' && (candidate.code === asset.code || candidate.name === asset.name)
    : candidate.kind !== 'SCREEN' && candidate.code === asset.code)
}

function reusable(asset, target) {
  if (!target || target.kind !== asset.kind) return false
  if (asset.kind === 'VARIABLE') return asset.content.type === target.content.type
  if (asset.kind === 'FUNCTION') {
    return asset.content.returns === target.content.returns && asset.content.params.length === target.content.params.length
  }
  if (asset.kind === 'SYMBOL') return JSON.stringify(asset.content) === JSON.stringify(target.content)
  return false
}

function deviceBindings(asset) {
  if (asset.kind === 'VARIABLE' && asset.content.source === 'DEVICE') return [asset.content]
  if (asset.kind === 'FLOW') return (asset.content.nodes ?? [])
    .filter((node) => node.type === 'DEVICE_READ' || node.type === 'DEVICE_WRITE')
    .map((node) => node.config ?? {})
  if (asset.kind === 'DASHBOARD') return (asset.content.widgets ?? [])
    .map((widget) => widget.binding).filter((binding) => binding?.deviceId && !binding.variableId)
  if (asset.kind !== 'SCREEN') return []
  return [...(asset.content.scadaDrawing?.nodes ?? []), ...(asset.content.scadaDrawing?.shapes ?? [])]
    .map((node) => node.binding).filter((binding) => binding?.deviceId && !binding.variableId)
}

function mergedLayout(target, created) {
  const layout = structuredClone(target.layout)
  if (!created.some((asset) => asset.kind === 'SCREEN')) return layout
  const views = [...target.assets, ...created].filter((asset) => asset.kind === 'SCREEN')
  if (!views.some((asset) => asset.code === layout.start)) layout.start = views[0]?.code ?? ''
  layout.navigation ??= { mode: 'over', type: 'inline' }
  layout.navigation.items ??= []
  const linked = (items, code) => items.some((item) => item.view === code || linked(item.children ?? [], code))
  for (const asset of created.filter((item) => item.kind === 'SCREEN')) {
    if (!linked(layout.navigation.items, asset.code)) {
      layout.navigation.items.push({ icon: 'dashboard', view: asset.code, text: asset.name, link: '' })
    }
  }
  return layout
}

/** 从已授权的两份租户资产计算引入计划；不执行用户脚本、不分配身份、不写入租户。 */
export function planAssetImport(source, target, input, targetDevices) {
  if (!Array.isArray(input.modules) || !input.modules.length || input.modules.some((key) => !Object.hasOwn(kinds, key))) {
    throw new Error('请选择画面、变量、函数、脚本、流程、大屏、项目图库或接口资产')
  }
  const selectedKinds = new Set(input.modules.map((key) => kinds[key]))
  const roots = source.assets.filter((asset) => selectedKinds.has(asset.kind)).map((asset) => asset.id)
  const byId = new Map(source.assets.map((asset) => [asset.id, asset]))
  const reuseIds = new Set(input.reuseIds ?? [])
  const analysis = analyzeAssetReferences(source.assets)
  const dependencies = new Map()
  for (const { sourceId, targetId } of analysis.references) {
    if (!dependencies.has(sourceId)) dependencies.set(sourceId, [])
    dependencies.get(sourceId).push(targetId)
  }
  const pending = [...roots]
  const visited = new Set()
  const assets = []
  const items = []
  const conflicts = []
  const conflict = (asset, reason) => conflicts.push({ module: moduleOf(asset), key: asset.code, name: asset.name, reason })
  for (let index = 0; index < pending.length; index++) {
    const asset = byId.get(pending[index])
    if (visited.has(asset.id)) continue
    visited.add(asset.id)
    const match = matchingAsset(asset, target.assets)
    const canReuse = reusable(asset, match)
    const reuse = reuseIds.has(asset.id) && canReuse
    items.push({ id: asset.id, code: asset.code, name: asset.name, kind: asset.kind,
      dependency: !roots.includes(asset.id), action: reuse ? 'REUSE' : 'CREATE',
      reusable: canReuse, targetId: match?.id ?? null })
    if (reuse) continue
    if (match) conflict(asset, canReuse ? '标识已存在，请明确选择复用目标资产' : '当前租户已存在同标识、同名画面或不兼容资产')
    if (reuseIds.has(asset.id) && !canReuse) conflict(asset, '该资产不能复用：类型、参数数量或返回类型不一致')
    for (const issue of analysis.issues.filter((issue) => issue.assetId === asset.id)) conflict(asset, issue.message)
    assets.push(structuredClone(asset))
    pending.push(...(dependencies.get(asset.id) ?? []))
  }
  const generalConflict = (reason) => conflicts.push({ module: 'assets', key: '', name: '', reason })
  if ([...reuseIds].some((id) => !byId.has(id))) generalConflict('复用选择已失效，请重新预览')

  const mappings = new Map()
  for (const mapping of input.bindings ?? []) {
    const key = bindingKey(mapping.sourceDeviceId, mapping.sourceKey)
    if (mappings.has(key)) generalConflict('设备点位映射重复')
    mappings.set(key, mapping)
  }
  const bindings = new Map()
  for (const asset of assets) {
    for (const binding of deviceBindings(asset)) {
      const sourceKey = asset.kind === 'FLOW' ? binding.propertyKey : binding.key
      if (!sourceKey) {
        conflict(asset, '设备节点缺少点位标识')
        continue
      }
      const key = bindingKey(binding.deviceId, sourceKey)
      const mapping = mappings.get(key)
      if (!bindings.has(key)) {
        bindings.set(key, { sourceDeviceId: binding.deviceId, sourceKey,
          deviceId: mapping?.deviceId ?? '', key: mapping?.key ?? '', assets: [] })
      }
      bindings.get(key).assets.push(asset.name)
      if (!mapping?.deviceId || !mapping.key) {
        conflict(asset, `请选择目标设备点位：${sourceKey}`)
      } else if (!targetDevices.includes(mapping.deviceId)) {
        conflict(asset, '目标设备不存在或不属于当前租户')
      } else {
        binding.deviceId = mapping.deviceId
        if (asset.kind === 'FLOW') binding.propertyKey = mapping.key
        else binding.key = mapping.key
      }
    }
  }
  const resources = target.assets.concat(assets)
  for (const asset of assets.filter((asset) => asset.kind !== 'SCREEN' && asset.kind !== 'FLOW')) {
    try { validateResource(asset, resources) } catch (error) { conflict(asset, error.message) }
  }
  if (target.assets.concat(assets).filter((asset) => asset.kind === 'CONTROL_LOGIC').length > 200) generalConflict('一个租户最多保存 200 个控制逻辑')
  const counts = Object.fromEntries(Object.entries(kinds).map(([key, kind]) => [key, assets.filter((asset) => asset.kind === kind).length]))
  if (counts.views + target.assets.filter((asset) => asset.kind === 'SCREEN').length > 500) generalConflict('引入后画面超过 500 个')
  if (counts.dashboards + target.assets.filter((asset) => asset.kind === 'DASHBOARD').length > 200) generalConflict('引入后大屏超过 200 个')
  if (counts.symbols + target.assets.filter((asset) => asset.kind === 'SYMBOL').length > 500) generalConflict('引入后项目图元超过 500 个')
  if (counts.apis + target.assets.filter((asset) => asset.kind === 'API').length > 500) generalConflict('引入后接口资产超过 500 个')
  const targetVariables = target.assets.filter((asset) => asset.kind === 'VARIABLE' || asset.kind === 'FUNCTION').length
  if (counts.variables + counts.functions + targetVariables > 1000) generalConflict('引入后变量与函数超过 1000 个')
  return { assets, items, conflicts, bindings: [...bindings.values()], accepted: counts, layout: mergedLayout(target, assets) }
}
