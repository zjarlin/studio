import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export interface TenantPackageVO {
  id: number
  name: string
  status: number
  remark: string
  creator: string
  updater: string
  updateTime: string
  /**
   * 菜单编号数组。元素是**十进制字符串**（`system_menu.id` 是 `BIGINT`，读接口按字符串
   * 下发，`el-tree` 的 `node-key` 也按字符串比较）。写回时同样提交字符串。
   */
  menuIds: string[]
  createTime: Date
}

// 查询租户套餐列表

// 获得租户

// 新增租户套餐

// 修改租户套餐

// 删除租户套餐

// 批量删除租户套餐

// 获取租户套餐精简信息列表

/**
 * createTenantPackageApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createTenantPackageApi(transport: SystemTransport) {
  const request = transport

  const getTenantPackagePage = (params: SystemPageParam) => {
    return request.get({ url: '/system/tenant-package/page', params })
  }

  const getTenantPackage = (id: number) => {
    return request.get({ url: '/system/tenant-package/get?id=' + id })
  }

  const createTenantPackage = (data: TenantPackageVO) => {
    return request.post({ url: '/system/tenant-package/create', data })
  }

  const updateTenantPackage = (data: TenantPackageVO) => {
    return request.put({ url: '/system/tenant-package/update', data })
  }

  const deleteTenantPackage = (id: number) => {
    return request.delete({ url: '/system/tenant-package/delete?id=' + id })
  }

  const deleteTenantPackageList = (ids: number[]) => {
    return request.delete({ url: '/system/tenant-package/delete-list', params: { ids: ids.join(',') } })
  }

  const getTenantPackageList = () => {
    return request.get({ url: '/system/tenant-package/simple-list' })
  }

  return {
    getTenantPackagePage,
    getTenantPackage,
    createTenantPackage,
    updateTenantPackage,
    deleteTenantPackage,
    deleteTenantPackageList,
    getTenantPackageList,
  }
}
