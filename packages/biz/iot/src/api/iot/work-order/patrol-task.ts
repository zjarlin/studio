import request from '@ui-kit/http'

// 查询巡检任务分页
export const getTaskPage = async (params: PageParam) => {
  return await request.get({ url: '/iot/patrol-task/page', params })
}

// 查询巡检任务详情
export const getTask = async (id: number) => {
  return await request.get({ url: '/iot/patrol-task/get?id=' + id })
}

// 新增巡检任务
export const createTask = async (data: any) => {
  return await request.post({ url: '/iot/patrol-task/create', data })
}

// 修改巡检任务
export const updateTask = async (data: any) => {
  return await request.put({ url: '/iot/patrol-task/update', data })
}

// 删除巡检任务
export const deleteTask = (id: number) => {
  return request.delete({ url: '/iot/patrol-task/delete?id=' + id })
}

// 批量删除巡检任务
export const deleteTaskList = (ids: number[]) => {
  return request.delete({ url: '/iot/patrol-task/delete-list', params: { ids: ids.join(',') } })
}
export interface PatrolTaskDetail {
  id: string
  orderNo: string | null
  planName: string | null
  routeName: string | null
  createTime: string
  planTime: string | null
  deadlineTime: string | null
  handleTime: string | null
  handlerName: string | null
  handlerMobile: string | null
  statusName: string | null
  workOrderStatus: string | null
  handleContent: string | null
  points: Array<{ id: string; pointName: string; pointNo: string | null; locationName: string }>
}

// 任务编号保持字符串，兼容数据库 Long 编号。
export const getTaskDetail = (id: string): Promise<PatrolTaskDetail> =>
  request.get({ url: '/iot/patrol-task/detail', params: { id } })
