import pages from './pages.json'

/**
 * 系统域（领域服务支撑）的运行期资源。
 *
 * 页面定义沿用 `pages.json` 的 Avue option（写侧走 `option.writePath` 指向领域端点），
 * 数据由壳的系统服务提供 —— 这些表不在 `runtime_resource` 里，也没有表名。
 * 菜单是本壳的统一入口；`runtime_resource` 里若有同名有效登记，则由登记自己的 menu 优先。
 *
 * 登录日志 / 操作日志不在这里：它们不是领域资源，也没有 CRUD 页面。
 * 壳内唯一的日志入口是 `frontend/plugins/operation-log` 的「日志管理」页，
 * 按分类 tab 查 `/api/operation-logs/*`（`/runtime-crud` 那条路已删除）。
 */
export type PageKind = keyof typeof pages

const menus: Readonly<Record<PageKind, Record<string, unknown>>> = {
  dept: { name: '部门管理', path: 'dept', parentPath: '/system/organization', parentName: '组织权限', icon: 'user', sort: 10, visible: true },
  role: { name: '角色管理', path: 'role', parentPath: '/system/organization', parentName: '组织权限', icon: 'user', sort: 20, visible: true },
  post: { name: '岗位管理', path: 'post', parentPath: '/system/organization', parentName: '组织权限', icon: 'postcard', sort: 30, visible: true },
  tenant: { name: '租户管理', path: 'tenant', parentPath: '/system/organization', parentName: '组织权限', icon: 'office-building', sort: 40, visible: true },
  tenant_package: { name: '租户套餐', path: 'tenant-package', parentPath: '/system/organization', parentName: '组织权限', icon: 'grid', sort: 50, visible: true },
}

/** 日志资源的历史编码，只在清登记表残留时用，不再有任何页面/接口。 */
export const LOG_RESOURCE_CODES: readonly string[] = ['system_login_log', 'system_operate_log']

export type DomainResource = {
  readonly kind: PageKind
  readonly code: string
  readonly label: string
  readonly menu: Record<string, unknown>
  readonly resource: (typeof pages)[PageKind]
}

export const domainResources: readonly DomainResource[] = (Object.keys(pages) as PageKind[]).map(kind => {
  const resource = pages[kind]
  return {
    kind,
    code: resource.code,
    label: resource.option.title ?? resource.code,
    menu: menus[kind],
    resource,
  }
})

export function domainResourceOf(code: string): DomainResource | undefined {
  return domainResources.find(item => item.code === code)
}

/** 运行期 CRUD 的 `metadata` 形状：壳的领域资源只读元数据固定走领域写路径。 */
export function domainMetadataOf(item: DomainResource): Record<string, unknown> {
  const option = item.resource.option as Record<string, unknown>
  const writePath = option.writePath as Record<string, unknown> | undefined
  return {
    code: item.code,
    menu: item.menu,
    option: { ...option, rowKey: option.rowKey ?? 'id' },
    metadataEditable: false,
    permissions: {
      read: true,
      create: writePath?.create !== undefined,
      update: writePath?.update !== undefined,
      delete: writePath?.remove !== undefined,
    },
  }
}
