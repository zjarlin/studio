import request from '@/config/axios'



// 查询设备分类列表
export const getProjectPage = async (params: any) => {
  return await request.get({ url: '/iot/project/page', params })
}

// 查询项目精简列表
export const getProjectSimpleList = async () => {
  return await request.get({ url: '/iot/project/list-simple' })
}


// 查询设备分类详情
export const getProject = async (id: number) => {
  return await request.get({ url: '/iot/project/get?id=' + id })
}

// 新增设备分类
export const createProject= async (data: any) => {
  return await request.post({ url: '/iot/project/create', data })
}

// 修改设备分类
export const updateProject = async (data: any) => {
  return await request.put({ url: '/iot/project/update', data })
}


// 删除设备分类
export const deleteProject = async (id: number) => {
  return await request.delete({ url: '/iot/project/delete?id=' + id })
}

// 批量删除设备分类
export const deleteProjectList = async (ids: number[]) => {
  return await request.delete({ url: '/iot/project/delete-list', params: { ids: ids.join(',') } })
}

// 导出设备分类
export const exportProject = (params) => {
  return request.download({
    url: '/iot/project/export-excel',
    params
  })
}
