function flattenMenus(menus, parentId = 0, visited = new Set()) {
  const rows = []
  for (const menu of menus) {
    const id = String(menu.id)
    if (visited.has(id)) {
      continue
    }
    visited.add(id)
    rows.push({ ...menu, parentId: menu.parentId ?? parentId })
    rows.push(...flattenMenus(menu.children ?? [], menu.id, visited))
  }
  return rows
}

function resolvePath(parentPath, path) {
  const value = String(path ?? '').trim()
  if (
    !value ||
    value.includes('://') ||
    value.split('/').some((part) => ['.', '..'].includes(part))
  ) {
    return ''
  }
  const absolute = value.startsWith('/') ? value : `${parentPath}/${value}`
  return absolute.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/'
}

export function buildNavigation(menus, availablePaths) {
  const available = new Set(availablePaths)
  const children = new Map()
  for (const row of flattenMenus(menus)) {
    const parentId = String(row.parentId)
    const siblings = children.get(parentId) ?? []
    siblings.push(row)
    children.set(parentId, siblings)
  }
  const branch = (parentId, parentPath, ancestors) => {
    const siblings = [...(children.get(parentId) ?? [])]
    siblings.sort((left, right) => Number(left.sort ?? 0) - Number(right.sort ?? 0))
    return siblings.flatMap((row) => {
      const id = String(row.id)
      const enabled = row.status == null || Number(row.status) === 1
      const visible = ![false, 0, 'false', '0'].includes(row.visible)
      const type = Number(row.type ?? 2)
      if (!enabled || !visible || ![1, 2].includes(type) || ancestors.has(id)) {
        return []
      }
      const path = resolvePath(parentPath, row.path)
      if (!path) {
        return []
      }
      const nested = branch(id, path, new Set([...ancestors, id]))
      const navigationPath = path
      if (!nested.length && (type === 1 || !available.has(navigationPath))) {
        return []
      }
      const item = { path: navigationPath, title: row.name, icon: row.icon || 'ep:document' }
      if (nested.length) {
        item.children = nested
      }
      return [item]
    })
  }
  return branch('0', '', new Set())
}

// 计算当前账号可访问的路由集合。目录菜单只贡献子级；叶子只使用生效菜单路径登记。
// 未加载菜单时返回 null；已加载的空列表表示没有页面授权。
export function collectAccessiblePaths(menus, availablePaths) {
  if (!Array.isArray(menus)) {
    return null
  }
  const available = new Set(availablePaths)
  const accessible = new Set()
  const walk = (rows, parentPath, ancestors) => {
    for (const row of rows ?? []) {
      const id = String(row.id)
      if (ancestors.has(id)) {
        continue
      }
      const enabled = row.status == null || Number(row.status) === 1
      if (!enabled || Number(row.type) === 3) {
        continue
      }
      const path = resolvePath(parentPath, row.path)
      const children = row.children ?? []
      const nextAncestors = new Set([...ancestors, id])
      if (children.length) {
        walk(children, path, nextAncestors)
        continue
      }
      for (const candidate of [path]) {
        if (candidate && available.has(candidate)) {
          accessible.add(candidate)
        }
      }
    }
  }
  walk(menus, '', new Set())
  return accessible
}

// 菜单 keepAlive 默认为 true；返回 keepAlive 显式为 false 的叶子路径，需要禁用缓存。
export function collectNoCachePaths(menus, availablePaths) {
  const available = new Set(availablePaths ?? [])
  const result = new Set()
  const walk = (rows, parentPath) => {
    for (const row of rows ?? []) {
      const type = Number(row.type ?? 2)
      const path = resolvePath(parentPath, row.path)
      const children = row.children ?? []
      if (children.length) {
        walk(children, path)
        continue
      }
      if (type !== 1 && row.keepAlive === false) {
        for (const candidate of [path]) {
          if (candidate && (available.size === 0 || available.has(candidate))) {
            result.add(candidate)
          }
        }
      }
    }
  }
  walk(menus, '')
  return result
}
