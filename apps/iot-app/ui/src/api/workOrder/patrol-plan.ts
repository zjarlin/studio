import request from '@/config/axios'

// 查询巡检计划分页
export const getPlanPage = async (params: PageParam) => {
  return await request.get({ url: '/iot/patrol-plan/page', params })
}

// 查询巡检计划详情
export const getPlan = async (id: number) => {
  return await request.get({ url: '/iot/patrol-plan/get?id=' + id })
}

// 新增巡检计划
export const createPlan = async (data: any) => {
  return await request.post({ url: '/iot/patrol-plan/create', data })
}

// 修改巡检计划
export const updatePlan = async (data: any) => {
  return await request.put({ url: '/iot/patrol-plan/update', data })
}

// 删除巡检计划
export const deletePlan = (id: number) => {
  return request.delete({ url: '/iot/patrol-plan/delete?id=' + id })
}

// 批量删除巡检计划
export const deletePlanList = (ids: number[]) => {
  return request.delete({ url: '/iot/patrol-plan/delete-list', params: { ids: ids.join(',') } })
}