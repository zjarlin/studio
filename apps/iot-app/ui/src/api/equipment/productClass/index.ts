import request from '@/config/axios'
import type { EntityId } from '@/api/types'

export type ProductClassTreeDropType = 'before' | 'after' | 'inner'

interface TreeSortReqVO {
  sourceId: EntityId
  targetId: EntityId
  dropType: ProductClassTreeDropType
}

interface TreeChangeParentReqVO {
  nodeId: EntityId
  parentId?: EntityId | null
}

const filterProductClassList = (list: any[], params?: any) => {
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



// 查询产品分类列表
export const getSimpleMenusList = async () => {
  return await request.get({ url: '/iot/product-category/list-all-simple' })
}

// 查询产品分类树列表
export const getProductClassTree = async (params?: { keyword?: string }) => {
  return await request.get({ url: '/iot/product-category/tree', params })
}

// 查询产品分类列表
export const getProductClassPage = async (params: any) => {
  try {
    return await request.get({ url: '/iot/product-category/list', params })
  } catch (error) {
    const list = await getSimpleMenusList()
    return filterProductClassList(list, params)
  }
}
// 查询设备分类列表
export const getCategoryClass = async (params: any) => {
  return await request.get({ url: '/iot/product-category/list-all-simple', params })
}

// 查询产品分类详情
export const getProductClass = async (id: EntityId) => {
  return await request.get({ url: '/iot/product-category/get?id=' + id })
}

// 新增产品分类
export const createProductClass = async (data: any) => {
  return await request.post({ url: '/iot/product-category/create', data })
}

// 修改产品分类
export const updateProductClass = async (data: any) => {
  return await request.put({ url: '/iot/product-category/update', data })
}

// 拖拽排序产品分类
export const moveProductClass = async (data: TreeSortReqVO) => {
  return await request.put({ url: '/iot/product-category/move', data })
}

// 修改产品分类父级
export const changeParentProductClass = async (data: TreeChangeParentReqVO) => {
  return await request.put({ url: '/iot/product-category/change-parent', data })
}


// 删除产品分类
export const deleteProductClass = async (id: EntityId) => {
  return await request.delete({ url: '/iot/product-category/delete?id=' + id })
}

// 批量删除产品分类
export const deleteProductClassList = async (ids: EntityId[]) => {
  return await request.delete({ url: '/iot/product-category/delete-list', params: { ids: ids.join(',') } })
}

// 导出产品分类
export const exportProductClass = (params) => {
  return request.download({
    url: '/iot/product-category/export-excel',
    params
  })
}
