/**
 * 侧栏菜单快捷管理的局部词条。
 *
 * 与 `system-tenant` 的 `TenantSelect` 同一套写法：`createTranslator()` 先查宿主词条，
 * 查不到才回落到这里。这样「菜单」这类系统域文案跟着实现走，
 * 不会被塞进 `@ui-kit` 的公共词表让所有宿主都背着。
 */
export const sidebarMenuAdminMessages = {
  'zh-CN': {
    'sidebarMenuAdmin.edit': '编辑菜单',
    'sidebarMenuAdmin.createSibling': '新建同级菜单',
    'sidebarMenuAdmin.createChild': '新建子菜单',
    'sidebarMenuAdmin.sorted': '菜单顺序已保存',
    'sidebarMenuAdmin.sortFailed': '菜单排序保存失败，请重试'
  },
  en: {
    'sidebarMenuAdmin.edit': 'Edit menu',
    'sidebarMenuAdmin.createSibling': 'New sibling menu',
    'sidebarMenuAdmin.createChild': 'New child menu',
    'sidebarMenuAdmin.sorted': 'Menu order saved',
    'sidebarMenuAdmin.sortFailed': 'Failed to save menu order, please retry'
  }
} as const
