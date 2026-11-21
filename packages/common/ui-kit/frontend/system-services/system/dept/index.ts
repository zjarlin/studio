import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export interface DeptVO {
  id: number
  name: string
  parentId: number
  status: number
  sort: number
  leaderUserId: number
  phone: string
  email: string
  createTime: Date
}

// 查询部门（精简)列表

// 查询部门列表

// 查询部门分页

// 查询部门详情

// 新增部门

// 修改部门

// 删除部门

// 批量删除部门

/**
 * createDeptApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createDeptApi(transport: SystemTransport) {
  const request = transport

  const getSimpleDeptList = (): Promise<DeptVO[]> => {
    return request.get({ url: '/system/dept/simple-list' })
  }

  const getDeptList = (params: any) => {
    return request.get({ url: '/system/dept/list', params })
  }

  const getDeptPage = async (params: SystemPageParam) => {
    return await request.get({ url: '/system/dept/list', params })
  }

  const getDept = (id: number) => {
    return request.get({ url: '/system/dept/get?id=' + id })
  }

  const createDept = (data: DeptVO) => {
    return request.post({ url: '/system/dept/create', data })
  }

  const updateDept = (data: DeptVO) => {
    return request.put({ url: '/system/dept/update', data })
  }

  const deleteDept = async (id: number) => {
    return await request.delete({ url: '/system/dept/delete?id=' + id })
  }

  const deleteDeptList = async (ids: number[]) => {
    return await request.delete({ url: '/system/dept/delete-list', params: { ids: ids.join(',') } })
  }

  return {
    getSimpleDeptList,
    getDeptList,
    getDeptPage,
    getDept,
    createDept,
    updateDept,
    deleteDept,
    deleteDeptList,
  }
}
