import request from '@/config/axios'

// 查询巡检点位分页
export const getPointPage = async (params: PageParam) => {
  return await request.get({ url: '/iot/patrol-point/page', params })
}

// 查询巡检点位详情
export const getPoint = async (id: number) => {
  return await request.get({ url: '/iot/patrol-point/get?id=' + id })
}

// 新增巡检点位
export const createPoint = async (data: any) => {
  return await request.post({ url: '/iot/patrol-point/create', data })
}

// 修改巡检点位
export const updatePoint = async (data: any) => {
  return await request.put({ url: '/iot/patrol-point/update', data })
}

// 删除巡检点位
export const deletePoint = (id: number) => {
  return request.delete({ url: '/iot/patrol-point/delete?id=' + id })
}

// 批量删除巡检点位
export const deletePointList = (ids: number[]) => {
  return request.delete({ url: '/iot/patrol-point/delete-list', params: { ids: ids.join(',') } })
}

// 获得全部巡检点列表
export const getPointAll= async () => {
  return await request.get({ url: '/iot/patrol-point/list-all' })
}