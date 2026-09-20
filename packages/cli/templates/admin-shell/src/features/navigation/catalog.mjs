const created = '2026-01-15 09:30:00'

export const MENU_CATALOG_VERSION = 1

// 页面文件仍是路由来源；这里统一维护默认菜单与路由展示信息。
const catalog = [
  { id: 5, path: '/home', name: '首页', titleKey: 'app.home', icon: 'ep:home-filled', sort: 0 },
  {
    id: 1,
    path: '/system',
    name: '系统管理',
    titleKey: 'app.system',
    icon: 'ep:setting',
    sort: 1,
    type: 1
  },
  {
    id: 2,
    path: '/system/user',
    name: '用户管理',
    titleKey: 'system.user',
    icon: 'ep:user',
    sort: 1,
    parentId: 1,
    permission: 'system:user:query'
  },
  {
    id: 3,
    path: '/system/role',
    name: '角色管理',
    titleKey: 'system.role',
    icon: 'ep:user-filled',
    sort: 2,
    parentId: 1,
    permission: 'system:role:query'
  },
  {
    id: 6,
    path: '/system/menu',
    name: '菜单管理',
    titleKey: 'system.menu',
    icon: 'ep:menu',
    sort: 3,
    parentId: 1,
    permission: 'system:menu:query'
  },
  {
    id: 7,
    path: '/system/dept',
    name: '部门管理',
    titleKey: 'system.dept',
    icon: 'ep:tickets',
    sort: 4,
    parentId: 1,
    permission: 'system:dept:query'
  },
  {
    id: 8,
    path: '/system/post',
    name: '岗位管理',
    titleKey: 'system.post',
    icon: 'ep:document',
    sort: 5,
    parentId: 1,
    permission: 'system:post:query'
  },
  {
    id: 9,
    path: '/system/dict',
    name: '字典管理',
    titleKey: 'system.dict',
    icon: 'ep:grid',
    sort: 6,
    parentId: 1,
    permission: 'system:dict:query'
  },
  {
    id: 10,
    path: '/system/loginlog',
    name: '登录日志',
    titleKey: 'system.loginlog',
    icon: 'ep:document',
    sort: 7,
    parentId: 1,
    permission: 'system:login-log:query'
  },
  {
    id: 11,
    path: '/system/operatelog',
    name: '操作日志',
    titleKey: 'system.operatelog',
    icon: 'ep:document',
    sort: 8,
    parentId: 1,
    permission: 'system:operate-log:query'
  },
  {
    id: 4,
    path: '/infra',
    name: '基础设施',
    titleKey: 'app.infra',
    icon: 'ep:tools',
    sort: 2,
    type: 1
  },
  {
    id: 12,
    path: '/infra/config',
    name: '参数配置',
    titleKey: 'infra.config',
    icon: 'ep:setting',
    sort: 1,
    parentId: 4,
    permission: 'infra:config:query'
  },
  {
    id: 13,
    path: '/infra/file',
    name: '文件管理',
    titleKey: 'infra.file',
    icon: 'ep:folder',
    sort: 2,
    parentId: 4,
    permission: 'infra:file:query'
  },
  {
    id: 14,
    path: '/infra/fileConfig',
    name: '文件配置',
    titleKey: 'infra.fileConfig',
    icon: 'ep:setting',
    sort: 3,
    parentId: 4,
    permission: 'infra:file-config:query'
  },
  {
    id: 15,
    path: '/infra/apiAccessLog',
    name: 'API 访问日志',
    titleKey: 'infra.apiAccessLog',
    icon: 'ep:document',
    sort: 4,
    parentId: 4,
    permission: 'infra:api-access-log:query'
  },
  {
    id: 16,
    path: '/infra/apiErrorLog',
    name: 'API 错误日志',
    titleKey: 'infra.apiErrorLog',
    icon: 'ep:document',
    sort: 5,
    parentId: 4,
    permission: 'infra:api-error-log:query'
  },
  {
    id: 17,
    path: '/examples',
    name: '功能示例',
    titleKey: 'app.examples',
    icon: 'ep:grid',
    sort: 3,
    type: 1
  },
  {
    id: 18,
    path: '/examples/crud',
    name: '普通 CRUD',
    titleKey: 'examples.crud.title',
    icon: 'ep:grid',
    sort: 1,
    parentId: 17
  },
  {
    id: 19,
    path: '/examples/tree-table',
    name: '左树右表',
    titleKey: 'examples.treeTable.title',
    icon: 'ep:tickets',
    sort: 2,
    parentId: 17
  }
]

const parents = new Map(catalog.map((entry) => [entry.id, entry]))

export const pageMetadata = Object.freeze({
  ...Object.fromEntries(
    catalog
      .filter((entry) => entry.type !== 1)
      .map((entry, index) => {
        const parent = parents.get(entry.parentId)
        return [
          entry.path,
          Object.freeze({
            titleKey: entry.titleKey,
            icon: entry.icon,
            order: index,
            ...(parent ? { group: parent.path.slice(1) } : {})
          })
        ]
      })
  ),
  '/system/dict/data': Object.freeze({
    titleKey: 'system.dictData',
    icon: 'ep:grid',
    order: 100,
    group: 'system',
    hidden: true
  })
})

export function createDefaultMenus() {
  return catalog.map((entry) => {
    const parent = parents.get(entry.parentId)
    return {
      id: entry.id,
      name: entry.name,
      permission: entry.permission ?? '',
      type: entry.type ?? 2,
      sort: entry.sort,
      parentId: entry.parentId ?? 0,
      path: parent ? entry.path.slice(parent.path.length + 1) : entry.path,
      icon: entry.icon,
      component: entry.type === 1 ? '' : `${entry.path.slice(1)}/index`,
      status: 1,
      visible: true,
      keepAlive: true,
      alwaysShow: true,
      createTime: created
    }
  })
}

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
      if (!nested.length && (type === 1 || !available.has(path))) {
        return []
      }
      const item = { path, title: row.name, icon: row.icon || 'ep:document' }
      if (nested.length) {
        item.children = nested
      }
      return [item]
    })
  }
  return branch('0', '', new Set())
}
