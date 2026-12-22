import type { PageAction, PageMenu } from '@zjarlin/plugin-sdk/frontend'
import type { ResourceDefinition } from './data.ts'
import type { ResourceSummary } from './resources.ts'
import { normalizeActions } from '../shared/actions.ts'

export type LowCodePageDescriptor = {
  code: string
  id: string
  title: string
  icon?: string
  kind: 'crud' | 'tree-table'
  source: string
  menu?: PageMenu
  actions?: readonly PageAction[]
  page: {
    type: 'crud' | 'tree-table'
    title: string
    readOnly?: boolean
    tree?: { resource: string; labelProp: string; valueProp: string; parentProp: string; title?: string }
    table?: { resource: string; linkProp: string }
  }
}

const parentSegmentNames: Record<string, string> = {
  system: '系统管理',
  infra: '基础设施',
  biz: '业务管理',
  iot: '物联网',
  log: '日志管理',
  ops: '运维管理',
  assets: '资产管理',
  messages: '消息管理',
  message: '消息管理',
  mail: '邮件管理',
  sms: '短信管理',
  notify: '站内信管理',
  organization: 'RBAC',
  tenant: '租户管理',
}

function normalizePath(value: string | undefined): string | undefined {
  if (!value) { return undefined }
  const normalized = value.trim().replace(/\/+/g, '/').replace(/\/$/, '')
  if (!normalized || normalized === '/') { return undefined }
  return normalized.startsWith('/') ? normalized : `/${normalized}`
}

function parentNamesOf(menu: Record<string, unknown>, parentPath: string | undefined): readonly string[] | undefined {
  const declared = menu.parentName
  if (Array.isArray(declared)) {
    const names = declared
      .filter((item): item is string => typeof item === 'string')
      .map(item => item.trim())
      .filter(Boolean)
    if (names.length) { return names }
  } else if (typeof declared === 'string' && declared.trim()) {
    return [declared.trim()]
  }
  if (!parentPath) { return undefined }
  const names = parentPath.split('/').filter(Boolean).map(segment => parentSegmentNames[segment] ?? segment)
  return names.length ? names : undefined
}

function fullMenuPath(parentPath: string | undefined, menuPath: string | undefined, fallbackId: string): string | undefined {
  const explicit = menuPath?.trim()
  if (explicit?.startsWith('/')) { return explicit }
  if (parentPath) { return `${parentPath}/${explicit || fallbackId}`.replace(/\/+/g, '/') }
  return explicit || undefined
}

function pageMenuOf(menu: Record<string, unknown>, code: string): PageMenu {
  const parentPath = normalizePath(typeof menu.parentPath === 'string' ? menu.parentPath : undefined)
  const menuPath = typeof menu.path === 'string' && menu.path.trim() ? menu.path.trim() : undefined
  const parentNames = parentNamesOf(menu, parentPath)
  const path = fullMenuPath(parentPath, menuPath, `lc_${code}`)
  return {
    ...(parentNames ? { parentName: parentNames.length === 1 ? parentNames[0] : parentNames } : {}),
    ...(path ? { path } : {}),
    order: Number(menu.sort ?? menu.order ?? 100),
    hidden: menu.visible === false,
    ...(typeof menu.permission === 'string' ? { permission: menu.permission } : {}),
  }
}


function customActionsOf(definition: Record<string, unknown>): PageAction[] {
  return normalizeActions(definition.actions).map((action) => ({
    id: action.id,
    name: action.name,
    permission: action.permission,
    ...(action.icon ? { icon: action.icon } : {}),
    ...(action.order !== undefined ? { order: action.order } : {}),
    ...(action.hidden !== undefined ? { hidden: action.hidden } : {}),
  }))
}

export function pageDescriptorOf(resource: ResourceSummary): LowCodePageDescriptor | undefined {
  const definition = resource.definition as ResourceDefinition
  const rawPage = definition.page
  const hasPage = rawPage !== undefined && rawPage !== null && typeof rawPage === 'object'
  const menu = (definition.menu ?? {}) as Record<string, unknown>
  if (!hasPage && menu.visible === false) { return undefined }
  if (!hasPage && !menu.path && !menu.name) { return undefined }
  // rawPage 可能为空（纯菜单资源），按空对象继续取默认值。
  const page = (rawPage ?? {}) as Record<string, unknown>
  const type = hasPage && page.type === 'tree-table' ? 'tree-table' : 'crud'
  if (type === 'tree-table') {
    const tree = (page.tree ?? {}) as Record<string, unknown>
    const pageTable = (page.table ?? {}) as Record<string, unknown>
    if (typeof tree.resource !== 'string' || !tree.resource) { return undefined }
    const tableResource = typeof pageTable.resource === 'string' && pageTable.resource
      ? pageTable.resource : resource.code
    const linkProp = typeof pageTable.linkProp === 'string' && pageTable.linkProp
      ? pageTable.linkProp : 'departmentId'
    const actions = customActionsOf(definition as Record<string, unknown>)
    return {
      code: resource.code,
      id: `lc_${resource.code}`,
      title: String(page.title ?? menu.name ?? resource.name),
      icon: typeof menu.icon === 'string' ? menu.icon : 'share',
      kind: 'tree-table',
      source: resource.source,
      menu: pageMenuOf(menu, resource.code),
      ...(actions.length ? { actions } : {}),
      page: {
        type: 'tree-table',
        title: String(page.title ?? menu.name ?? resource.name),
        readOnly: page.readOnly === true || (definition.permissions?.create === '' && definition.permissions?.update === '' && definition.permissions?.delete === ''),
        tree: {
          resource: String(tree.resource),
          labelProp: typeof tree.labelProp === 'string' ? tree.labelProp : 'name',
          valueProp: typeof tree.valueProp === 'string' ? tree.valueProp : 'id',
          parentProp: typeof tree.parentProp === 'string' ? tree.parentProp : 'parentId',
          ...(typeof tree.title === 'string' ? { title: tree.title } : {}),
        },
        table: { resource: tableResource, linkProp },
      },
    }
  }
  const permissions = definition.permissions ?? {}
  const actions: PageAction[] = []
  if (permissions.create !== '') actions.push({ id: 'create', name: '新增', ...(permissions.create ? { permission: permissions.create } : {}) })
  if (permissions.update !== '') actions.push({ id: 'update', name: '编辑', ...(permissions.update ? { permission: permissions.update } : {}) })
  if (permissions.delete !== '') actions.push({ id: 'delete', name: '删除', ...(permissions.delete ? { permission: permissions.delete } : {}) })
  actions.push(...customActionsOf(definition as Record<string, unknown>))
  return {
    code: resource.code,
    id: `lc_${resource.code}`,
    title: String(page.title ?? menu.name ?? resource.name),
    icon: typeof menu.icon === 'string' ? menu.icon : 'grid',
    kind: 'crud',
    source: resource.source,
    menu: pageMenuOf(menu, resource.code),
    actions,
    page: {
      type: 'crud',
      title: String(page.title ?? menu.name ?? resource.name),
      readOnly: page.readOnly === true,
    },
  }
}

export function pageDescriptorsOf(resources: readonly ResourceSummary[]): LowCodePageDescriptor[] {
  return resources.map(pageDescriptorOf).filter((item): item is LowCodePageDescriptor => item !== undefined)
}
