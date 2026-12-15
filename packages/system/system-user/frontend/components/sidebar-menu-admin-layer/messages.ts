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
    'sidebarMenuAdmin.moveToGroup': '移入分组',
    'sidebarMenuAdmin.groupTitle': '移入分组',
    'sidebarMenuAdmin.currentView': '当前视图',
    'sidebarMenuAdmin.targetGroup': '目标分组',
    'sidebarMenuAdmin.rootGroup': '主类目（不分组）',
    'sidebarMenuAdmin.groupMode': '分组方式',
    'sidebarMenuAdmin.createGroup': '新建分组并移入',
    'sidebarMenuAdmin.groupName': '分组名称',
    'sidebarMenuAdmin.groupPath': '路由地址',
    'sidebarMenuAdmin.groupNameRequired': '请填写分组名称',
    'sidebarMenuAdmin.groupPathRequired': '请填写路由地址',
    'sidebarMenuAdmin.groupSelectRequired': '请选择目标分组',
    'sidebarMenuAdmin.groupSaved': '分组已保存',
    'sidebarMenuAdmin.groupSaveFailed': '分组保存失败，请重试',
    'sidebarMenuAdmin.sorted': '菜单顺序已保存',
    'sidebarMenuAdmin.sortFailed': '菜单排序保存失败，请重试'
  },
  en: {
    'sidebarMenuAdmin.edit': 'Edit menu',
    'sidebarMenuAdmin.createSibling': 'New sibling menu',
    'sidebarMenuAdmin.createChild': 'New child menu',
    'sidebarMenuAdmin.moveToGroup': 'Move to group',
    'sidebarMenuAdmin.groupTitle': 'Move to group',
    'sidebarMenuAdmin.currentView': 'Current view',
    'sidebarMenuAdmin.targetGroup': 'Target group',
    'sidebarMenuAdmin.rootGroup': 'Root (no group)',
    'sidebarMenuAdmin.groupMode': 'Group mode',
    'sidebarMenuAdmin.createGroup': 'Create group and move in',
    'sidebarMenuAdmin.groupName': 'Group name',
    'sidebarMenuAdmin.groupPath': 'Route path',
    'sidebarMenuAdmin.groupNameRequired': 'Group name is required',
    'sidebarMenuAdmin.groupPathRequired': 'Route path is required',
    'sidebarMenuAdmin.groupSelectRequired': 'Select a target group',
    'sidebarMenuAdmin.groupSaved': 'Group saved',
    'sidebarMenuAdmin.groupSaveFailed': 'Failed to save group, please retry',
    'sidebarMenuAdmin.sorted': 'Menu order saved',
    'sidebarMenuAdmin.sortFailed': 'Failed to save menu order, please retry'
  }
} as const
