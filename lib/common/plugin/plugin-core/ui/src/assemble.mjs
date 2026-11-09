// 页面组装：拖拽搭建的页面是资产，控件来自插件，后端接口按 widget 绑定解析。
// 内核只做组装与校验，不解释控件内部语义；缺失控件必须报错而不是渲染半成品。

import { resolveAllAssets, resolveAsset, resolveAssets } from './registry.mjs'

/** 可拖拽搭建的控件目录，供设计器面板使用。 */
export function widgetCatalog() {
  return resolveAssets('widget')
    .map((entry) => ({
      key: entry.asset.key,
      pluginId: entry.pluginId,
      name: entry.asset.payload?.name ?? entry.asset.key,
      component: entry.asset.payload?.component,
      element: entry.asset.payload?.element
    }))
    .sort((left, right) => left.key.localeCompare(right.key))
}

/** 组装单个页面；控件缺失或节点结构非法时抛出中文错误。 */
export function assemblePage(entry) {
  const errors = []
  const pluginId = entry?.pluginId ?? resolveAsset('page', entry?.key)?.pluginId ?? ''
  const payload = entry?.asset?.payload ?? entry?.payload ?? {}
  const key = entry?.asset?.key ?? entry?.key
  if (!key) errors.push('页面缺少标识')
  if (!payload.title) errors.push(`页面 ${key ?? ''} 缺少标题`)
  if (!payload.route) errors.push(`页面 ${key ?? ''} 缺少路由`)
  if (!Array.isArray(payload.nodes)) {
    errors.push(`页面 ${key ?? ''} 缺少节点列表`)
  }
  if (errors.length > 0) {
    throw new Error(`页面装配失败：${errors.join('；')}`)
  }
  const nodes = assembleNodes(payload.nodes, key, errors, new Set())
  if (errors.length > 0) {
    throw new Error(`页面装配失败：${errors.join('；')}`)
  }
  return {
    pluginId,
    key,
    title: payload.title,
    route: payload.route,
    order: Number.isFinite(payload.order) ? payload.order : 100,
    // 页面是否铺满宿主内容区：大屏/画布这类宿主页面形态需要全幅布局，
    // 由资产显式声明，运行器据此选择容器样式。
    ...(typeof payload.fill === 'boolean' ? { fill: payload.fill } : {}),
    nodes
  }
}

function assembleNodes(nodes, pageKey, errors, seenNodeIds) {
  return nodes.map((node) => {
    if (!node?.id) {
      errors.push(`页面 ${pageKey} 存在缺少标识的节点`)
      return undefined
    }
    if (seenNodeIds.has(node.id)) {
      errors.push(`页面 ${pageKey} 的节点标识重复：${node.id}`)
    }
    seenNodeIds.add(node.id)
    if (!node.widget) {
      errors.push(`页面 ${pageKey} 的节点 ${node.id} 缺少控件`)
    }
    const widget = node.widget ? resolveAsset('widget', node.widget) : undefined
    if (node.widget && !widget) {
      errors.push(`页面 ${pageKey} 的节点 ${node.id} 引用了未装载控件：${node.widget}`)
    }
    const children = Array.isArray(node.children)
      ? assembleNodes(node.children, pageKey, errors, seenNodeIds)
      : []
    return {
      id: node.id,
      widget: node.widget,
      widgetName: widget?.asset?.payload?.name ?? node.widget,
      config: node.config ?? {},
      children
    }
  }).filter(Boolean)
}

/**
 * 组装菜单树：按 parent 嵌套，order 稳定排序。
 *
 * 过滤规则与后端授权口径一致，两种「父级不可用」语义不同：
 * - 停用（status=0）按祖先链继承，任一祖先停用则整棵子树不参与装配；
 * - 隐藏（visible=false）只影响自身展示，父级被过滤时子菜单提升为根，避免子树消失。
 *
 * 插件级 `enabled` 与菜单级 `status` 是两件事：插件停用则资产根本不参与装配（缺省行为）；
 * 诊断时传 `includeDisabled` 会把两个维度一起放开，用于与完整快照逐行对照。
 */
export function composeMenuTree({ includeHidden = false, includeDisabled = false } = {}) {
  const source = includeDisabled ? resolveAllAssets('menu') : resolveAssets('menu')
  const allEntries = source
    .map(({ pluginId, asset }) => ({ pluginId, key: asset.key, ...asset.payload }))
  const byKey = new Map(allEntries.map((entry) => [entry.key, entry]))
  const disabledByAncestor = (entry) => {
    const visited = new Set()
    let current = entry
    while (current && !visited.has(current.key)) {
      visited.add(current.key)
      if (current.status === 0) return true
      current = current.parent ? byKey.get(current.parent) : undefined
    }
    return false
  }
  const entries = allEntries
    .filter((entry) => includeDisabled || !disabledByAncestor(entry))
    .filter((entry) => includeHidden || entry.visible !== false)
  const known = new Set(entries.map((entry) => entry.key))
  const byParent = new Map()
  for (const entry of entries) {
    const parent = entry.parent && known.has(entry.parent) ? entry.parent : ''
    if (!byParent.has(parent)) byParent.set(parent, [])
    byParent.get(parent).push(entry)
  }
  const sortEntries = (list) =>
    list.sort((left, right) => (left.order ?? 100) - (right.order ?? 100) || left.key.localeCompare(right.key))
  const build = (parent) =>
    sortEntries(byParent.get(parent) ?? []).map((entry) => ({
      ...entry,
      children: build(entry.key)
    }))
  return build('')
}

/** 组装路由与菜单：页面与菜单资产统一投影成宿主可注册的入口。 */
export function assembleRoutes() {
  const routes = []
  for (const entry of resolveAssets('page')) {
    const payload = entry.asset.payload ?? {}
    if (!payload.route || !payload.title) continue
    routes.push({
      name: entry.asset.key,
      path: payload.route,
      title: payload.title,
      order: Number.isFinite(payload.order) ? payload.order : 100,
      pluginId: entry.pluginId,
      source: 'page'
    })
  }
  for (const entry of resolveAssets('menu')) {
    const payload = entry.asset.payload ?? {}
    if (!payload.title) continue
    routes.push({
      name: entry.asset.key,
      path: payload.route ?? '',
      title: payload.title,
      icon: payload.icon,
      parent: payload.parent,
      order: Number.isFinite(payload.order) ? payload.order : 100,
      pluginId: entry.pluginId,
      source: 'menu'
    })
  }
  return routes.sort((left, right) =>
    left.order - right.order || left.name.localeCompare(right.name)
  )
}
