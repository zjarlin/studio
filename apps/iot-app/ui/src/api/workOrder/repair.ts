import request from '@/config/axios'

// 查询维修任务分页
export const getRepairPage = async (params: PageParam) => {
  return await request.get({ url: '/iot-repair-task/page', params })
}

// 查询维修任务详情
export const getRepair = async (id: number) => {
  return await request.get({ url: '/iot-repair-task/get?id=' + id })
}

// 新增维修任务
export const createRepair = async (data: any) => {
  return await request.post({ url: '/iot-repair-task/create', data })
}

// 修改维修任务
export const updateRepair = async (data: any) => {
  return await request.put({ url: '/iot-repair-task/update', data })
}

// 删除维修任务
export const deleteRepair = (id: number) => {
  return request.delete({ url: '/iot-repair-task/delete?id=' + id })
}

// 批量删除维修任务
export const deleteRepairList = (ids: number[]) => {
  return request.delete({ url: '/iot-repair-task/delete-list', params: { ids: ids.join(',') } })
}