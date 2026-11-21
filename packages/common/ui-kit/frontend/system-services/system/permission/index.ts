import type { SystemTransport } from '../../transport.ts'

export interface PermissionAssignUserRoleReqVO {
  userId: number
  roleIds: number[]
}

export interface PermissionAssignRoleMenuReqVO {
  roleId: number
  menuIds: number[]
}

export interface PermissionAssignRoleDataScopeReqVO {
  roleId: number
  dataScope: number
  dataScopeDeptIds: number[]
}

// 查询角色拥有的菜单权限

// 赋予角色菜单权限

// 赋予角色数据权限

// 查询用户拥有的角色数组

// 赋予用户角色

/**
 * createPermissionApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createPermissionApi(transport: SystemTransport) {
  const request = transport

  const getRoleMenuList = async (roleId: number) => {
    return await request.get({ url: '/system/permission/list-role-menus?roleId=' + roleId })
  }

  const assignRoleMenu = async (data: PermissionAssignRoleMenuReqVO) => {
    return await request.post({ url: '/system/permission/assign-role-menu', data })
  }

  const assignRoleDataScope = async (data: PermissionAssignRoleDataScopeReqVO) => {
    return await request.post({ url: '/system/permission/assign-role-data-scope', data })
  }

  const getUserRoleList = async (userId: number) => {
    return await request.get({ url: '/system/permission/list-user-roles?userId=' + userId })
  }

  const assignUserRole = async (data: PermissionAssignUserRoleReqVO) => {
    return await request.post({ url: '/system/permission/assign-user-role', data })
  }

  return {
    getRoleMenuList,
    assignRoleMenu,
    assignRoleDataScope,
    getUserRoleList,
    assignUserRole,
  }
}
