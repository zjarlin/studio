import request from '@/config/axios'


// 类
export const getClassPage = async (id) => {
  return await request.get({ url: '/iot/threshold-config/getDeviceType?projectId='+ id })
}

// 分页
export const getPage = async (params) => {
  return await request.get({ url: '/iot/threshold-config/page', params })
}

// 新增
export const add = async (data: any) => {
  return await request.post({ url: '/iot/threshold-config/create', data })
}

// 删除
export const remove = async (id: string|number) => {
  return await request.delete({ url: '/iot/threshold-config/delete?id=' + id })
}

// 批量删除
export const removeAll = async (ids: any) => {
  return await request.delete({ url: '/iot/threshold-config/delete-list?ids=' + ids })
}

// 阈值配置获取
export const getConfig = async (params: any) => {
  return await request.get({ url: '/iot/threshold-config/getConfig', params })
}

// 阈值配置保存
export const setSave = async (data: any) => {
  return await request.put({ url: '/iot/threshold-config/save', data })
}