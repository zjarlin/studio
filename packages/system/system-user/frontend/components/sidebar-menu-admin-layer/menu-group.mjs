/**
 * 把运行期资源的 `definition` 文本改成挂在 `parentPath` 目录下。
 *
 * 运行期资源的上级**不是** `system_menu.parent_id`：它写在
 * `definition.menu.parentPath` 里，值是目录的**绝对路径**（与 `v-meta` 的
 * `parent: '/infra'` 同一个概念）。导航装配时按路径找目录行，找不到就按路径
 * 逐段补占位目录并告警 —— 所以传空值等于摘掉 `parentPath`（回到顶层）。
 *
 * 只改 `menu.parentPath`，其余字段（列、权限、排序、图标）原样保留：
 * 这里不是元数据编辑器，没有理由替管理员重排任何东西。
 */
export function applyGroupToDefinition(definitionText, parentPath) {
  const text = String(definitionText ?? '').trim()
  if (text === '') throw new Error('资源定义为空')
  let document
  try {
    document = JSON.parse(text)
  } catch {
    throw new Error('资源定义不是合法 JSON')
  }
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    throw new Error('资源定义不是对象')
  }
  const menu = document.menu && typeof document.menu === 'object' && !Array.isArray(document.menu)
    ? { ...document.menu }
    : {}
  // 旧键 `parent`（中文名）在写侧被后端 400 拒绝，这里顺手清掉：
  // 不清的话「移入分组」会给一份存不进去的定义。
  delete menu.parent
  const path = String(parentPath ?? '').trim()
  if (path === '') delete menu.parentPath
  else menu.parentPath = path
  return JSON.stringify({ ...document, menu }, null, 0)
}

/**
 * 菜单行的**绝对路径**（目录用）：逐级拼 `parentId` 链上的 `path`。
 *
 * 与 `@zjarlin/navigation/resource-menus.mjs` 的 `indexDirectoryPaths()`
 * 是同一判据（同样的 `joinPath` 语义：绝对段直接用、相对段拼前缀、拒绝协议与
 * `/` 或缺段），因为「登记里的 parentPath」必须能与「目录行的绝对路径」对上 ——
 * 两处各写一份拼法，拼出来的字符串只要差一个尾斜杠就对不上，而症状是
 * 「分组保存成功、侧栏没动」。
 *
 * 行按 `id` 索引；父级缺失或成环时按顶层处理（宁可少拼一层，也不在这里抛错）。
 */
export function absoluteMenuPath(rowsById, row) {
  const segments = []
  const visited = new Set()
  let current = row
  while (current) {
    const id = String(current.id)
    if (visited.has(id)) break
    visited.add(id)
    const segment = String(current.path ?? '').trim()
    if (segment !== '') segments.unshift(segment.replace(/^\/+|\/+$/g, ''))
    const parentId = current.parentId
    current = parentId === undefined || parentId === null || String(parentId) === '0'
      ? undefined
      : rowsById.get(String(parentId))
  }
  const path = segments.filter((part) => part !== '').join('/')
  return path === '' ? '' : `/${path}`
}

/**
 * 目录编号 → 目录行的绝对路径。
 *
 * 分组提交时，系统菜单写 `parent_id`（编号），运行期资源写
 * `menu.parentPath`（绝对路径）；两者必须由同一份行集合推导，否则
 * 「选的是这个目录、写的却是另一个地址」。
 */
export function groupPathOf(rows, groupId) {
  const byId = new Map(rows.map((row) => [String(row.id), row]))
  const row = byId.get(String(groupId))
  return row ? absoluteMenuPath(byId, row) : ''
}

/**
 * 候选目录树：扁平菜单行 → `{ id, name, path, children }`。
 *
 * 只收 `type = 1`（目录）。页面行不能当分组容器 —— 后端 `change-parent` 会接受
 * 任何行当父级，但把页面挂到页面下会让面包屑与侧栏层级同时坏掉。
 */
export function directoryTreeOf(rows) {
  const byId = new Map(rows.map((row) => [String(row.id), row]))
  const directories = rows
    .filter((row) => Number(row.type) === 1)
    .map((row) => ({ id: row.id, name: String(row.name ?? ''), path: absoluteMenuPath(byId, row) }))
  const ids = new Set(directories.map((node) => String(node.id)))
  const nodes = new Map(directories.map((node) => [String(node.id), { ...node, children: [] }]))
  const roots = []
  for (const node of nodes.values()) {
    const row = byId.get(String(node.id))
    const parentId = row?.parentId
    // 父级不是目录（例如挂在页面下）时提升为根：否则这一支在候选树里彻底消失。
    const parent = parentId === undefined || parentId === null || String(parentId) === '0'
      ? undefined
      : nodes.get(String(parentId))
    if (parent === undefined) roots.push(node)
    else parent.children.push(node)
  }
  const prune = (node) => {
    if (node.children.length === 0) delete node.children
    else node.children.forEach(prune)
    return node
  }
  roots.forEach(prune)
  return roots
}
