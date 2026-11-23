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
    'sidebarMenuAdmin.createGroup': '新建分组并移入',
    'sidebarMenuAdmin.groupTitle': '移入分组',
    'sidebarMenuAdmin.groupRoot': '主类目（不分组）',
    'sidebarMenuAdmin.groupCreate': '新建分组',
    'sidebarMenuAdmin.groupName': '分组名称',
    'sidebarMenuAdmin.groupPath': '路由地址',
    'sidebarMenuAdmin.groupPathHint': '只要一段相对地址，如 maintenance；它决定这个分组下页面的 URL 前缀',
    'sidebarMenuAdmin.groupEmpty': '还没有分组，先新建一个',
    'sidebarMenuAdmin.groupMissing': '当前分组不在列表里',
    'sidebarMenuAdmin.groupMoved': '已移入分组',
    'sidebarMenuAdmin.groupCreated': '已新建分组并移入',
    'sidebarMenuAdmin.groupFailed': '分组保存失败，请重试',
    'sidebarMenuAdmin.groupLoadFailed': '分组列表加载失败，请重试',
    'sidebarMenuAdmin.groupNameRequired': '请填写分组名称',
    'sidebarMenuAdmin.groupPathRequired': '请填写路由地址',
    'sidebarMenuAdmin.groupPathInvalid': '路由地址不能以 / 开头，也不能包含 ? # \\',
    'sidebarMenuAdmin.groupNoPermission': '当前账号没有修改该页面的权限',
    'sidebarMenuAdmin.sorted': '菜单顺序已保存',
    'sidebarMenuAdmin.sortFailed': '菜单排序保存失败，请重试'
  },
  en: {
    'sidebarMenuAdmin.edit': 'Edit menu',
    'sidebarMenuAdmin.createSibling': 'New sibling menu',
    'sidebarMenuAdmin.createChild': 'New child menu',
    'sidebarMenuAdmin.moveToGroup': 'Move into group',
    'sidebarMenuAdmin.createGroup': 'New group and move in',
    'sidebarMenuAdmin.groupTitle': 'Move into group',
    'sidebarMenuAdmin.groupRoot': 'Top level (no group)',
    'sidebarMenuAdmin.groupCreate': 'New group',
    'sidebarMenuAdmin.groupName': 'Group name',
    'sidebarMenuAdmin.groupPath': 'Route segment',
    'sidebarMenuAdmin.groupPathHint': 'A single relative segment such as maintenance; it prefixes the URLs under this group',
    'sidebarMenuAdmin.groupEmpty': 'No group yet — create one first',
    'sidebarMenuAdmin.groupMissing': 'The current group is not in the list',
    'sidebarMenuAdmin.groupMoved': 'Moved into group',
    'sidebarMenuAdmin.groupCreated': 'Group created and entry moved in',
    'sidebarMenuAdmin.groupFailed': 'Failed to save the group, please retry',
    'sidebarMenuAdmin.groupLoadFailed': 'Failed to load groups, please retry',
    'sidebarMenuAdmin.groupNameRequired': 'Group name is required',
    'sidebarMenuAdmin.groupPathRequired': 'Route segment is required',
    'sidebarMenuAdmin.groupPathInvalid': 'Route segment must not start with / or contain ? # \\',
    'sidebarMenuAdmin.groupNoPermission': 'This account cannot modify that page',
    'sidebarMenuAdmin.sorted': 'Menu order saved',
    'sidebarMenuAdmin.sortFailed': 'Failed to save menu order, please retry'
  }
} as const
