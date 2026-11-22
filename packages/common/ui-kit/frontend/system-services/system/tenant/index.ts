import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export interface TenantVO {
  id: number
  name: string
  contactName: string
  contactMobile: string
  status: number
  domain: string
  packageId: number
  username: string
  password: string
  expireTime: Date
  accountCount: number
  createTime: Date
}

export interface TenantPageReqVO extends SystemPageParam {
  name?: string
  contactName?: string
  contactMobile?: string
  status?: number
  createTime?: Date[]
}

export interface TenantExportReqVO {
  name?: string
  contactName?: string
  contactMobile?: string
  status?: number
  createTime?: Date[]
}

// 查询租户列表

// 查询租户详情

// 获取租户精简信息列表

// 新增租户

// 修改租户

// 删除租户

// 批量删除租户

// 导出租户

/**
 * createTenantApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createTenantApi(transport: SystemTransport) {
  const request = transport

  const getTenantPage = (params: TenantPageReqVO) => {
    return request.get({ url: '/system/tenant/page', params })
  }

  const getTenant = (id: number) => {
    return request.get({ url: '/system/tenant/get?id=' + id })
  }

  const getTenantList = () => {
    return request.get({ url: '/system/tenant/simple-list' })
  }

  const createTenant = (data: TenantVO) => {
    return request.post({ url: '/system/tenant/create', data })
  }

  const updateTenant = (data: TenantVO) => {
    return request.put({ url: '/system/tenant/update', data })
  }

  const deleteTenant = (id: number) => {
    return request.delete({ url: '/system/tenant/delete?id=' + id })
  }

  const deleteTenantList = (ids: number[]) => {
    return request.delete({ url: '/system/tenant/delete-list', params: { ids: ids.join(',') } })
  }

  const exportTenant = (params: TenantExportReqVO) => {
    return request.download({ url: '/system/tenant/export-excel', params })
  }

  return {
    getTenantPage,
    getTenant,
    getTenantList,
    createTenant,
    updateTenant,
    deleteTenant,
    deleteTenantList,
    exportTenant,
  }
}
