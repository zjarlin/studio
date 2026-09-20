import request from '@/config/axios'
import type { EntityId } from '@/api/types'

/* export interface RoleVO {
  id: number
  name: string
} */

/* export interface UpdateStatusReqVO {
  id: number
  status: number
} */

//  各状态设备数量统计
export const getStatusCount = async (params: any) => {
  return await request.get({ url: '/iot/device/statusCount', params })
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
