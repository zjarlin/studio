import request from '@ui-kit/http'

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
// 路线点位是路线实体的 routePointIds 关联字段，统一走路线 CRUD，避免维护第二套端点。
export const getPoints = async (id: number) => {
  const route = await getLine(id)
  return (route?.routePoints ?? []) as any[]
}

// 更新巡检路线巡检点
// 写操作同样走路线 CRUD 的 routePointIds，后端按关联关系整体替换。
export const updatePoints = async (data: { routeId: number; pointIds: number[] }) => {
  return await request.put({
    url: '/iot/patrol-route/update',
    data: { id: data.routeId, routePointIds: data.pointIds }
  })
}