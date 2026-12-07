import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export interface RoleVO {
  id: number
  name: string
  code: string
  sort: number
  status: number
  type: number
  dataScope: number
  /** 部门编号是 `bigint`，读接口按**字符串**下发（与 `dept.id` 同一口径）。 */
  dataScopeDeptIds: string[]
  createTime: Date
}

export interface UpdateStatusReqVO {
  id: number
  status: number
}

// 查询角色列表

// 查询角色（精简)列表

// 查询角色详情

// 新增角色

// 修改角色

// 修改角色状态

// 删除角色

// 批量删除角色

// 导出角色

/**
 * createRoleApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createRoleApi(transport: SystemTransport) {
  const request = transport

  const getRolePage = async (params: SystemPageParam) => {
    return await request.get({ url: '/system/role/page', params })
  }

  const getSimpleRoleList = async (): Promise<RoleVO[]> => {
    return await request.get({ url: '/system/role/simple-list' })
  }

  const getRole = async (id: number) => {
    return await request.get({ url: '/system/role/get?id=' + id })
  }

  const createRole = async (data: RoleVO) => {
    return await request.post({ url: '/system/role/create', data })
  }

  const updateRole = async (data: RoleVO) => {
    return await request.put({ url: '/system/role/update', data })
  }

  const updateRoleStatus = async (data: UpdateStatusReqVO) => {
    return await request.put({ url: '/system/role/update-status', data })
  }

  const deleteRole = async (id: number) => {
    return await request.delete({ url: '/system/role/delete?id=' + id })
  }

  const deleteRoleList = async (ids: number[]) => {
    return await request.delete({ url: '/system/role/delete-list', params: { ids: ids.join(',') } })
  }

  const exportRole = (params: Record<string, unknown>) => {
    return request.download({
      url: '/system/role/export-excel',
      params
    })
  }

  return {
    getRolePage,
    getSimpleRoleList,
    getRole,
    createRole,
    updateRole,
    updateRoleStatus,
    deleteRole,
    deleteRoleList,
    exportRole,
  }
}
