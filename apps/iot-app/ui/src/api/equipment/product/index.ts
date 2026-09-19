import request from '@/config/axios'
import type { EntityId } from '@/api/types'

export interface ProductPageParams extends PageParam {
  categoryId?: string | number
  name?: string
  model?: string
  manufacturer?: string
  driverBindStatus?: string | number
}

// 查询设备列表
export const getProductPage = async (params: ProductPageParams) => {
  return await request.get({ url: '/iot/product/page', params })
}

// 查询设备详情
export const getProductName = async (id: EntityId) => {
  return await request.get({ url: '/iot/product-category/get-parent?id=' + id })
}
// 查询设备详情
export const getProduct = async (id: EntityId) => {
  return await request.get({ url: '/iot/product/get?id=' + id })
}

// 新增设备
export const createProduct = async (data: any) => {
  return await request.post({ url: '/iot/product/create', data })
}

// 修改设备
export const updateProduct = async (data: any) => {
  return await request.put({ url: '/iot/product/update', data })
}


// 删除设备
export const deleteProduct = async (id: EntityId) => {
  return await request.delete({ url: '/iot/product/delete?id=' + id })
}

// 批量删除设备
export const deleteProductList = async (ids: EntityId[]) => {
  return await request.delete({ url: '/iot/product/delete-list', params: { ids: ids.join(',') } })
}

// 导入设备
export const ImportProduct = () => {
  return request.download({
    url: '/system/user/get-import-template',
  })
}

// 导出设备
export const exportProduct = (params) => {
  return request.download({
    url: '/iot/device/export-excel',
    params
  })
}
