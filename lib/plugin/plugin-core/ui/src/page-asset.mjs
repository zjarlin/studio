// 页面资产：拖拽搭建的画布文档与内核页面资产互转，并强制后端接口是已声明资产。
// 内核只做映射与校验，不访问网络、不认识业务语义。

import { contentRevision, resolveAsset } from './registry.mjs'
import { resolveSourceApi } from './api-sources.mjs'

/** 把设计器画布文档转成内核页面资产（node 树）。 */
export function pageAssetFromScene(scene, { key, title, route, order = 100, revision } = {}) {
  const errors = []
  if (!key) errors.push('页面资产缺少标识')
  if (!title) errors.push(`页面 ${key ?? ''} 缺少标题`)
  if (!route) errors.push(`页面 ${key ?? ''} 缺少路由`)
  const nodes = scene?.nodes
  if (!Array.isArray(nodes)) errors.push(`页面 ${key ?? ''} 缺少节点列表`)
  if (errors.length > 0) {
    throw new Error(`页面资产转换失败：${errors.join('；')}`)
  }
  const seen = new Set()
  const payloadNodes = nodes.map((node) => {
    if (!node?.id) {
      errors.push(`页面 ${key} 存在缺少标识的节点`)
      return undefined
    }
    if (seen.has(node.id)) errors.push(`页面 ${key} 的节点标识重复：${node.id}`)
    seen.add(node.id)
    if (!node.symbol) errors.push(`页面 ${key} 的节点 ${node.id} 缺少控件`)
    return {
      id: node.id,
      widget: node.symbol,
      config: node.config ?? {},
      children: [],
      position: {
        x: Number.isFinite(node.x) ? node.x : 0,
        y: Number.isFinite(node.y) ? node.y : 0,
        scale: Number.isFinite(node.scale) ? node.scale : 1,
        rotation: Number.isFinite(node.rotation) ? node.rotation : 0
      },
      label: node.label ?? ''
    }
  }).filter(Boolean)
  if (errors.length > 0) {
    throw new Error(`页面资产转换失败：${errors.join('；')}`)
  }
  const payload = { title, route, order, nodes: payloadNodes }
  return {
    kind: 'page',
    key,
    revision: revision ?? contentRevision(payload),
    payload
  }
}

/** 把内核页面资产还原成设计器画布文档，保证往返不丢结构。 */
export function sceneFromPageAsset(page) {
  const payload = page?.payload ?? {}
  return {
    nodes: (payload.nodes ?? []).map((node) => ({
      id: node.id,
      symbol: node.widget,
      x: node.position?.x ?? 0,
      y: node.position?.y ?? 0,
      scale: node.position?.scale ?? 1,
      rotation: node.position?.rotation ?? 0,
      label: node.label ?? '',
      config: node.config ?? {}
    }))
  }
}

/** 收集页面节点的后端接口绑定：控件声明来源到接口资产的映射。 */
export function pageApiBindings(page) {
  const payload = page?.payload ?? {}
  const bindings = []
  const errors = []
  walk(payload.nodes ?? [], (node) => {
    const widget = node.widget ? resolveAsset('widget', node.widget) : undefined
    if (!widget) {
      errors.push(`页面 ${page?.key ?? ''} 的节点 ${node.id} 引用了未装载控件：${node.widget ?? ''}`)
      return
    }
    // 控件用自己的取数用途声明是否参与接口绑定：分类树取 tree，列表/按钮/表单取 list。
    // 未声明用途的控件（例如查询条件条）只做筛选交互，取数由宿主驱动，不绑定接口。
    const purpose = widget.asset.payload?.sourcePurpose
    if (!purpose) {
      return
    }
    const source = node.config?.source
    if (source === undefined || source === null || source === '') {
      return
    }
    // 来源到接口由接口资产自己声明（`payload.sources`），内核只查索引。
    const api = resolveSourceApi(source, purpose)
    if (!api) {
      errors.push(`页面 ${page?.key ?? ''} 的节点 ${node.id} 需要来源 ${source}（${purpose}）的接口，但没有插件声明该接口资产`)
      return
    }
    bindings.push({ nodeId: node.id, widget: node.widget, source, purpose, api })
  })
  return { bindings: dedupe(bindings), errors }
}

/** 校验页面资产：控件已装载，且每个绑定接口都有插件声明。 */
export function validatePageAsset(page) {
  const errors = []
  const { bindings, errors: bindingErrors } = pageApiBindings(page)
  errors.push(...bindingErrors)
  for (const binding of bindings) {
    if (!resolveAsset('api', binding.api)) {
      errors.push(`页面 ${page?.key ?? ''} 的节点 ${binding.nodeId} 需要接口 ${binding.api}，但没有插件声明该 API 资产`)
    }
  }
  return errors
}

function walk(nodes, visit) {
  for (const node of nodes) {
    visit(node)
    if (Array.isArray(node.children) && node.children.length > 0) {
      walk(node.children, visit)
    }
  }
}

function dedupe(bindings) {
  const seen = new Set()
  return bindings.filter((binding) => {
    const identity = `${binding.nodeId}/${binding.api}`
    if (seen.has(identity)) return false
    seen.add(identity)
    return true
  })
}
