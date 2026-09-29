import request from '@/config/axios'

// 查询巡检路线分页
export const getLinePage = async (params: PageParam) => {
  return await request.get({ url: '/iot/patrol-route/page', params })
}

// 获取巡检路线列表
export const getLineList = async () => {
  return await request.get({ url: '/iot/patrol-route/simple-list' })
}

// 查询巡检路线详情
export const getLine = async (id: number) => {
  return await request.get({ url: '/iot/patrol-route/get?id=' + id })
}

// 新增巡检路线
export const createLine = async (data: any) => {
  return await request.post({ url: '/iot/patrol-route/create', data })
}

// 修改巡检路线
export const updateLine = async (data: any) => {
  return await request.put({ url: '/iot/patrol-route/update', data })
}

// 删除巡检路线
export const deleteLine = (id: number) => {
  return request.delete({ url: '/iot/patrol-route/delete?id=' + id })
}

// 批量删除巡检路线
export const deleteLineList = (ids: number[]) => {
  return request.delete({ url: '/iot/patrol-route/delete-list', params: { ids: ids.join(',') } })
}

// 获得巡检路线已选巡检点
export const getPoints = async (id: number) => {
  return await request.get({ url: '/iot/patrol-route/point/list?routeId=' + id })
}

// 更新巡检路线巡检点
export const updatePoints = async (data: any) => {
  return await request.put({ url: '/iot/patrol-route/point/update', data })
}