function resolvePath(parentPath, path) {
  const value = String(path ?? '').trim()
  if (!value || value.includes('://') || value.startsWith('//') || value.split('/').some((part) => ['.', '..'].includes(part))) return ''
  const absolute = value.startsWith('/') ? value : `${parentPath}/${value}`
  return absolute.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/'
}

// 权限接口的树和菜单管理的扁平记录共用同一层级解析，停用父级不会放行子级。
function menuTree(menus) {
  const records = new Map()
  const collect = (items, parentId = 0) => {
    for (const row of items ?? []) {
      const id = String(row.id)
      if (records.has(id)) continue
      records.set(id, { ...row, parentId: row.parentId ?? parentId })
      collect(row.children, row.id)
    }
  }
  collect(menus)
  const children = new Map()
  for (const row of records.values()) {
    const key = String(row.parentId)
    const siblings = children.get(key) ?? []
    siblings.push(row)
    children.set(key, siblings)
  }
  const branch = (parentId, parentPath, visited) => {
    const siblings = [...(children.get(parentId) ?? [])].sort((a, b) => Number(a.sort ?? 0) - Number(b.sort ?? 0))
    return siblings.flatMap((row) => {
      const id = String(row.id)
      const path = resolvePath(parentPath, row.path)
      if (visited.has(id) || !path || Number(row.status ?? 1) !== 1 || Number(row.type ?? 2) === 3) return []
      return [{ row, path, children: branch(id, path, new Set([...visited, id])) }]
    })
  }
  return branch('0', '', new Set())
}

export function buildNavigation(menus, availablePaths) {
  const available = new Set(availablePaths)
  const branch = (entries) => entries.flatMap(({ row, path, children }) => {
    if ([false, 0, 'false', '0'].includes(row.visible)) return []
    const nested = branch(children)
    if (!nested.length && (Number(row.type) === 1 || !available.has(path))) return []
    return [{ path, title: row.name, icon: row.icon || 'ep:document', ...(nested.length ? { children: nested } : {}) }]
  })
  return branch(menuTree(menus))
}

function pageEntries(menus) {
  const flatten = (entries) => entries.flatMap((entry) => [entry, ...flatten(entry.children)])
  return flatten(menuTree(menus)).filter(({ row }) => Number(row.type ?? 2) !== 1)
}

// 未加载是 null，空授权是空集合；不按组件文件名猜测可访问路径。
export function collectAccessiblePaths(menus, availablePaths) {
  if (!Array.isArray(menus)) return null
  const available = new Set(availablePaths)
  return new Set(pageEntries(menus).filter(({ path }) => available.has(path)).map(({ path }) => path))
}

export function collectNoCachePaths(menus, availablePaths) {
  const available = new Set(availablePaths ?? [])
  return new Set(pageEntries(menus).filter(({ row, path }) =>
    row.keepAlive === false && (available.size === 0 || available.has(path))
  ).map(({ path }) => path))
}
