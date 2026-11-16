import request from '@ui-kit/http'
import type { EntityId } from '@iot-workorder/api/iot/equipment/types'

/* export interface RoleVO {
  id: number
  name: string
} */

/* export interface UpdateStatusReqVO {
  id: number
  status: number
} */

//  各状态设备数量统计
export const getStatusCount = async (params: { categoryId?: EntityId | null } = {}) => {
  const categoryId = params.categoryId
  if (categoryId === undefined || categoryId === null || categoryId === '') {
    return await request.get({ url: '/iot/home/statusCount' })
  }

  // 首页统计不支持分类，复用设备分页的分类与状态筛选，仅读取总数。
  const counts = await Promise.all(
    [undefined, 'ONLINE', 'OFFLINE', 'HEARTBEAT_LOST', 'DATA_ABNORMAL'].map(async (deviceStatus) => {
      const page = await request.get({
        url: '/iot/device/page',
        params: { categoryId, deviceStatus, pageNo: 1, pageSize: 1 }
      })
      return Number(page.total)
    })
  )
  const [total, state1, state2, state3, state4] = counts
  return { total, state0: Math.max(0, total - state1 - state2 - state3 - state4), state1, state2, state3, state4 }
}

// 查询设备列表
export const getEquipmentPage = async (params: any) => {
  return await request.get({ url: '/iot/device/page', params })
}

// 获取设备的精简信息列表
export const getSimpleDeviceList = async () => {
  return await request.get({ url: `/iot/device/simple-list?` })
}

// 查询设备详情
export const getEquipment = async (id: EntityId) => {
  return await request.get({ url: '/iot/device/get?id=' + id })
}

// 新增设备
export const createEquipment = async (data: any) => {
  return await request.post({ url: '/iot/device/create', data })
}

// 修改设备
export const updateEquipment = async (data: any) => {
  return await request.put({ url: '/iot/device/update', data })
}


// 删除设备
export const deleteEquipment = async (id: EntityId) => {
  return await request.delete({ url: '/iot/device/delete?id=' + id })
}

// 批量删除设备
export const deleteEquipmentList = async (ids: EntityId[]) => {
  return await request.delete({ url: '/iot/device/delete-list', params: { ids: ids.join(',') } })
}

// 导出设备
export const exportEquipment = (params) => {
  return request.download({
    url: '/iot/device/export-excel',
    params
  })
}
