// 分栏浏览的纯逻辑：栏位怎么由「选中路径」推导出来、方向键怎么移动。
// 组件只负责渲染与焦点，所有「选中了谁」的判断都留在这里，方便脱离 DOM 做单测。
//
// 路径 = 从根到最深处选中的 id 序列（`['symbols', 'valve', 'ball-valve']`）。
// id 只需在同级唯一：解析是逐层按 id 查找，不同分支可以复用同名 id。

const isNode = (node) => Boolean(node) && typeof node.id === 'string'

function normalizeItems(items) {
  return Array.isArray(items) ? items.filter(isNode) : []
}

function childrenOf(node) {
  return normalizeItems(node && node.children)
}

/**
 * 能不能展开下一栏。
 * 默认看子节点：空数组或没有 children 都算叶子（宿主从接口拿到的空列表不该多出一栏空列表）。
 * 但「用户自己新建的目录」一开始必然没有子节点，宿主用 `expandable: true` 明确声明，
 * 否则新建的那一刻就点不进去，也就没法往里再建东西。
 */
export function isExpandable(node) {
  if (!isNode(node)) return false
  if (typeof node.expandable === 'boolean') return node.expandable
  return childrenOf(node).length > 0
}

function nodeAt(level, id) {
  return level.find((item) => item.id === id) ?? null
}

function firstEnabledIndex(list) {
  return list.findIndex((item) => !item.disabled)
}

function lastEnabledIndex(list) {
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (!list[index].disabled) return index
  }
  return -1
}

/**
 * 丢掉路径里解析不到尾巴。
 * 元数据被删、权限收回、宿主刚换了数据源时，旧路径的尾段必须自动消失，
 * 否则界面会显示一栏空列表，还说不清是哪一层断的。
 */
export function resolvePath(items, path) {
  const resolved = []
  let level = normalizeItems(items)
  for (const id of Array.isArray(path) ? path : []) {
    const node = nodeAt(level, id)
    if (!node) break
    resolved.push(node.id)
    level = childrenOf(node)
  }
  return resolved
}

/**
 * 渲染用的栏位。
 * 第 0 栏永远是根节点；之后每一栏是「上一栏选中节点的子节点」。
 * 选中的是叶子时不追加空栏，最后一栏就是它自己。
 */
export function buildColumns(items, path) {
  const resolved = resolvePath(items, path)
  const columns = [
    { depth: 0, parentId: null, selectedId: resolved[0] ?? null, items: normalizeItems(items) }
  ]
  for (let depth = 0; depth < resolved.length; depth += 1) {
    const parent = nodeAt(columns[depth].items, resolved[depth])
    if (!isExpandable(parent)) break
    const children = childrenOf(parent)
    columns.push({
      depth: depth + 1,
      parentId: parent.id,
      selectedId: resolved[depth + 1] ?? null,
      items: children
    })
  }
  return columns
}

/** 在第 depth 栏里选中 id：保留祖先，丢掉这一层之后的所有旧选择。 */
export function selectAt(items, path, depth, id) {
  const ancestors = resolvePath(items, path).slice(0, Math.max(0, depth))
  return resolvePath(items, [...ancestors, id])
}

/** 上下键：跳过 disabled，到头停在原处；原选中项已经不在列表里时返回 null。 */
export function moveSelection(items, currentId, delta) {
  const list = normalizeItems(items)
  if (!list.length || !delta) return currentId ?? null
  const start = list.findIndex((item) => item.id === currentId)
  const from = start < 0 ? (delta > 0 ? -1 : list.length) : start
  for (let index = from + delta; index >= 0 && index < list.length; index += delta) {
    if (!list[index].disabled) return list[index].id
  }
  return start < 0 ? null : list[start].id
}

/** Home / End：本栏第一个 / 最后一个可选项。 */
export function edgeSelection(items, edge) {
  const list = normalizeItems(items)
  const index = edge === 'last' ? lastEnabledIndex(list) : firstEnabledIndex(list)
  return index < 0 ? null : list[index].id
}

/** 右方向键：进入选中节点的下一层；没有子节点时返回 null。 */
export function descendSelection(items, currentId) {
  const node = nodeAt(normalizeItems(items), currentId)
  return childrenOf(node).find((child) => !child.disabled)?.id ?? null
}

/** 宿主需要的选中链（面包屑、详情面板、面包屑式标题）。 */
export function selectedNodes(items, path) {
  const nodes = []
  let level = normalizeItems(items)
  for (const id of resolvePath(items, path)) {
    const node = nodeAt(level, id)
    nodes.push(node)
    level = childrenOf(node)
  }
  return nodes
}
