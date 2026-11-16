import request from '@ui-kit/http'
import type { EntityId } from '@iot-workorder/api/iot/equipment/types'

interface TreeSortReqVO {
  sourceId: EntityId
  targetId: EntityId
  dropType:string
}

export const DEVICE_CATEGORY_TYPE_OPTIONS = [
  { label: '文件夹', value: 'FOLDER' },
  { label: '品牌', value: 'BRAND' }
]

export const normalizeDeviceCategoryType = (type?: any) => {
  const rawType = type?.code ?? type?.value ?? type?.name ?? type
  const normalizedType = String(rawType || '').trim()
  return normalizedType || 'FOLDER'
}

export const getDeviceCategoryTypeLabel = (type?: any) => {
  const normalizedType = normalizeDeviceCategoryType(type)
  return DEVICE_CATEGORY_TYPE_OPTIONS.find((item) => item.value === normalizedType)?.label || '文件夹'
}

const filterDeviceCategoryList = (list: any[], params?: any) => {
  if (!params) {
    return list
  }
  return list.filter((item) => {
    if (params.name && !String(item.name || '').includes(params.name)) {
      return false
    }
    if (params.status !== '' && params.status !== undefined && params.status !== null) {
      if (String(item.status) !== String(params.status)) {
        return false
      }
    }
    if (params.type && normalizeDeviceCategoryType(item.type) !== normalizeDeviceCategoryType(params.type)) {
      return false
    }
    if (Array.isArray(params.createTime) && params.createTime.length === 2) {
      const createTime = Number(item.createTime)
      const startTime = new Date(params.createTime[0]).getTime()
      const endTime = new Date(params.createTime[1]).getTime()
      if (!Number.isNaN(createTime) && (createTime < startTime || createTime > endTime)) {
        return false
      }
    }
    return true
  })
}

// 查询设备分类分页
export const getDeviceCategoryPage = async (params: any) => {
  // try {
  //   return await request.get({ url: '/iot/device-category/list', params })
  // } catch (error) {
    const list = await getDeviceCategorySimpleList()
    return filterDeviceCategoryList(list, params)
  // }
}

// 查询设备分类
export const getDeviceCategoryList = async (params?: any) => {
  try {
    return await request.get({ url: '/iot/device-category/simple-list', params })
  } catch {
    return await request.get({ url: '/iot/device-category/getDeviCecategoryList', params })
  }
}

// 查询设备分类树列表
export const getDeviceCategoryTree = async (params?: { keyword?: string }) => {
  try {
    return await request.get({ url: '/iot/device-category/tree', params })
  } catch {
    return await request.get({ url: '/iot/device-category/tree-list', params })
  }
}

// 查询全部设备分类列表
export const getDeviceCategorySimpleList = async () => {
  try {
    return await request.get({ url: '/iot/device-category/simple-list' })
  } catch {
    return await request.get({ url: '/iot/device-category/getDeviCecategoryList' })
  }
}

// 查询设备分类详情
export const getDeviceCategory = async (id: EntityId) => {
  return await request.get({ url: '/iot/device-category/get?id=' + id })
}

// 新增设备分类
export const createDeviceCategory = async (data: any) => {
  return await request.post({ url: '/iot/device-category/create', data })
}

// 修改设备分类
export const updateDeviceCategory = async (data: any) => {
  return await request.put({ url: '/iot/device-category/update', data })
}

// 拖拽排序设备分类
export const moveDeviceCategory = async (data: TreeSortReqVO) => {
  return await request.put({ url: '/iot/device-category/move', data })
}


// 删除设备分类
export const deleteDeviceCategory = async (id: EntityId) => {
  return await request.delete({ url: '/iot/device-category/delete?id=' + id })
}

// 批量删除设备分类
export const deleteDeviceCategoryList = async (ids: EntityId[]) => {
  return await request.delete({ url: '/iot/device-category/delete-list', params: { ids: ids.join(',') } })
}

// 导出设备分类
export const exportDeviceCategory = (params) => {
  return request.download({
    url: '/iot/device-category/export-excel',
    params
  })
}

// 获取设备分类面包屑
export const getDeviceClassBreadcrumb = async (id: EntityId) => {
  return await request.get({ url: '/iot/device-category/breadcrumb?nodeId=' + id })
}
