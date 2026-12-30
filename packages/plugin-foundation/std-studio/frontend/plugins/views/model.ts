import { resolvePagePath, type Entry } from '../../kernel/registry'
import { parentChainOfPath } from '../layout/menu'

export type RoleRef = { code: string; name: string }

export type ViewOverride = {
  viewId: string
  name?: string | null
  icon?: string | null
  sort?: number | null
  hidden?: boolean | null
  permission?: string | null
}

export type ViewTreeNode = {
  key: string
  id?: string
  name: string
  icon: string
  order: number
  permission: string
  componentPath: string
  componentName: string
  visible: boolean
  directory: boolean
  overridden: boolean
  children?: ViewTreeNode[]
}

/** 把管理员在「视图管理」里的覆盖值合进注册表条目（名称/图标/排序/导航栏显示/权限标识）。 */
export function applyViewOverrides(entries: readonly Entry[], overrides: Readonly<Record<string, ViewOverride>>): Entry[] {
  return entries.map((entry) => {
    const item = overrides[entry.id]
    if (!item) return entry
    const menu = { ...(entry.menu ?? {}) }
    if (typeof item.sort === 'number') menu.order = item.sort
    // `null` 表示「读不到该列」：保留声明值；空串才是「清空权限」。
    if (typeof item.hidden === 'boolean') menu.hidden = item.hidden
    if (typeof item.permission === 'string') {
      const permission = item.permission.trim()
      if (permission) menu.permission = permission
      else delete menu.permission
    } else if (item.permission === null) {
      delete menu.permission
    }
    return {
      ...entry,
      ...(item.name !== undefined && item.name !== null && item.name.trim() !== '' ? { title: item.name } : {}),
      ...(item.icon !== undefined && item.icon !== null
        ? { icon: item.icon.trim() === '' ? undefined : item.icon }
        : {}),
      menu,
    }
  })
}

/** 非管理员按角色被授予的视图编码过滤；null / undefined 表示未配置（不限制）。 */
export function filterViewPermissions(entries: readonly Entry[], allowed: readonly string[] | null | undefined): Entry[] {
  if (allowed === null || allowed === undefined) return [...entries]
  const allow = new Set(allowed)
  return entries.filter((entry) => allow.has(entry.id))
}

function parentNamesOf(entry: Entry): string[] {
  const declared = entry.menu?.parentName
  if (Array.isArray(declared)) {
    const names = declared.map((name) => String(name).trim()).filter(Boolean)
    if (names.length > 0) return names
  }
  if (typeof declared === 'string' && declared.trim() !== '') {
    const parent = entry.menu?.parent
    if (parent) {
      const chain = parentChainOfPath(parent)
      return chain.length > 0 ? chain : [declared.trim()]
    }
    return [declared.trim()]
  }
  const parent = entry.menu?.parent
  if (!parent) return []
  return parentChainOfPath(parent)
}

/** 按菜单层级把视图（含目录）组织成树；目录行没有 id，仅用于展示与勾选联动。 */
export function viewTreeOf(entries: readonly Entry[], overrides: Readonly<Record<string, ViewOverride>>): ViewTreeNode[] {
  const roots: ViewTreeNode[] = []
  for (const raw of entries) {
    if (raw.slot !== undefined) continue
    const entry = applyViewOverrides([raw], overrides)[0]!
    const order = entry.menu?.order ?? 0
    let level = roots
    let prefix = ''
    for (const name of parentNamesOf(entry)) {
      prefix = `${prefix}/${name}`
      const key = `dir:${prefix}`
      let dir = level.find((item) => item.directory && item.key === key)
      if (!dir) {
        dir = {
          key, name, icon: '', order, permission: '', componentPath: '', componentName: '',
          visible: true, directory: true, overridden: false, children: [],
        }
        level.push(dir)
      }
      dir.order = Math.min(dir.order, order)
      level = dir.children!
    }
    level.push({
      key: entry.id,
      id: entry.id,
      name: entry.title,
      icon: entry.icon ?? '',
      order,
      permission: entry.menu?.permission ?? '',
      componentPath: resolvePagePath(entry),
      componentName: entry.id,
      visible: entry.menu?.hidden !== true,
      directory: false,
      overridden: overrides[entry.id] !== undefined,
    })
  }
  const sort = (nodes: ViewTreeNode[]) => {
    nodes.sort((left, right) => left.order - right.order || left.name.localeCompare(right.name, 'zh-CN') || left.key.localeCompare(right.key))
    for (const node of nodes) if (node.children?.length) sort(node.children)
  }
  sort(roots)
  return roots
}

/** 按视图名称过滤树：命中节点的祖先保留；目录名命中时保留其整棵子树。 */
export function filterViewTree(nodes: readonly ViewTreeNode[], keyword: string): ViewTreeNode[] {
  const text = keyword.trim().toLowerCase()
  if (!text) return nodes as ViewTreeNode[]
  const walk = (items: readonly ViewTreeNode[]): ViewTreeNode[] => items.flatMap((item) => {
    if (item.directory && item.name.toLowerCase().includes(text)) return [item]
    const children = item.children ? walk(item.children) : undefined
    if (item.name.toLowerCase().includes(text)) return [item]
    if (children?.length) return [{ ...item, children }]
    return []
  })
  return walk(nodes)
}

export function pageIdsOf(nodes: readonly ViewTreeNode[]): string[] {
  const ids: string[] = []
  const walk = (items: readonly ViewTreeNode[]) => {
    for (const item of items) {
      if (!item.directory && item.id) ids.push(item.id)
      if (item.children) walk(item.children)
    }
  }
  walk(nodes)
  return ids
}
