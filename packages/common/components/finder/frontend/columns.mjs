// 分栏浏览的纯逻辑：栏位怎么由「选中路径」推导出来、方向键怎么移动。
// 组件只负责渲染与焦点，所有「选中了谁」的判断都留在这里，方便脱离 DOM 做单测。
//
// 路径 = 从根到最深处选中的 id 序列（`['symbols', 'valve', 'ball-valve']`）。
// id 只需在同级唯一：解析是逐层按 id 查找，不同分支可以复用同名 id。

/**
 * 每页条数：一栏一屏大约放得下 18–20 行（行高 30px、1000px 高的内容区）。
 * 取 16 让常见视口下整栏刚好不需要纵向滚动，栏底还能放下分页条。
 */
export const FINDER_PAGE_SIZE = 16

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

/**
 * 「向上」：回到上一级目录 —— 截掉路径末段。
 *
 * 分栏横向铺开，钻到深层后左侧父栏滚出屏幕；没有这个入口就回不去（Win 资源管理器的「向上」语义）。
 * 已在根栏（空路径或只有根）时返回空路径。
 */
export function upPath(items, path) {
  const resolved = resolvePath(items, path)
  return resolved.length > 1 ? resolved.slice(0, -1) : []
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

/**
 * Finder 的删除快捷键：macOS 是 Cmd+Delete（浏览器键值为 Backspace），Windows 是 Delete。
 *
 * 只认这两个组合，不接受 Ctrl/Alt/Shift 混用；宿主收到 `delete` 事件后再做权限判断与二次确认。
 */
export function isDeleteShortcut(event) {
  if (!event || event.repeat || event.ctrlKey || event.altKey || event.shiftKey) return false
  if (event.metaKey) return event.key === 'Backspace' || event.key === 'Delete'
  return event.key === 'Delete'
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

/**
 * 一栏的分页切片。
 *
 * 为什么分栏也要分页：图元库 579 条、模型素材 99 条，一栏就是几万像素高。
 * 分栏的纵向滚动条虽然在，但那一栏只有 220px 宽 —— 滚动条本身就把能读的行裁掉一截，
 * 而且用户很难判断「我在这一层的第几屏」。分页把「这一层有多少、我在第几屏」直接写在
 * 栏底，和右侧卡片矩阵的分页条是同一个心智模型。
 *
 * 分页边界落在**本栏渲染顺序**上（`buildColumns` 给出的顺序），不按分组各自分页：
 * 每页条数会随分组大小浮动，页码也就不再是「第几屏」。
 *
 * @param items 本栏节点（已按宿主给的出现顺序排好）
 * @param page 期望页码，从 1 开始；越界与非数字都收敛到合法页
 * @param size 每页条数；非法值回落到 `FINDER_PAGE_SIZE`
 */
export function pageSlice(items, page, size = FINDER_PAGE_SIZE) {
  const list = normalizeItems(items)
  const perPage = Number.isInteger(size) && size > 0 ? size : FINDER_PAGE_SIZE
  const total = list.length
  const pageCount = Math.max(1, Math.ceil(total / perPage))
  const wanted = Number.isFinite(page) ? Math.trunc(page) : 1
  const current = Math.min(Math.max(1, wanted), pageCount)
  const start = (current - 1) * perPage
  return {
    items: list.slice(start, start + perPage),
    page: current,
    pageCount,
    total,
    /** 本页第一条在整个列表里的序号（1 起）；空列表为 0。 */
    start: total === 0 ? 0 : start + 1,
    end: Math.min(start + perPage, total)
  }
}

/**
 * 某条目的页序号；不在列表里返回 0。
 *
 * 宿主用它做「选中项不在当前页时先翻过去」：`revealSelected` 之类的高亮逻辑
 * 必须先把目标页翻出来，否则查询 DOM 只会静默什么都不做。
 */
export function pageOf(items, id, size = FINDER_PAGE_SIZE) {
  const list = normalizeItems(items)
  const index = list.findIndex((item) => item.id === id)
  if (index < 0) return 0
  const perPage = Number.isInteger(size) && size > 0 ? size : FINDER_PAGE_SIZE
  return Math.floor(index / perPage) + 1
}
