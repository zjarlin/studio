import request from '@/config/axios'


// 查询设备列表
export const getThingModelPage = async (params: any) => {
  return await request.get({ url: '/iot/thing-model/page', params })
}

// 查询设备详情
export const getThingModel = async (id: number) => {
  return await request.get({ url: '/iot/thing-model/get?id=' + id })
}

// 新增设备
export const createThingModel = async (data: any) => {
  return await request.post({ url: '/iot/thing-model/create', data })
}

// 修改设备
export const updateThingModel = async (data: any) => {
  return await request.put({ url: '/iot/thing-model/update', data })
}


// 删除设备
export const deleteThingModel = async (id: number) => {
  return await request.delete({ url: '/iot/thing-model/delete?id=' + id })
}

// 批量删除设备
export const deleteThingModelList = async (ids: number[]) => {
  return await request.delete({ url: '/iot/thing-model/delete-list', params: { ids: ids.join(',') } })
}

// 导出设备
export const exportThingModel = (params) => {
  return request.download({
    url: '/iot/thing-model/export-excel',
    params
  })
}
