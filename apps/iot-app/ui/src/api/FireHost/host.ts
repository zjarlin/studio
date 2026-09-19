import request from '@/config/axios'


// 查询主机分页
export const getHostPageApi = async (params: any) => {
  return await request.get({ url: '/iot/device/getFirefightingDeviceList', params })
}

// 查询主机分页
export const getHostApi = async (params: any) => {
  return await request.get({ url: '/iot/device/getFirefightingDevice', params })
}

// 新增主机
export const addHostApi = async (data: any) => {
  return await request.post({ url: '/iot/device-point/create', data })
}

// 修改主机
export const updateHostApi = async (data: any) => {
  return await request.put({ url: '/iot/device-point/update', data })
}

// 删除主机点位
export const delHostApi = async (id: number) => {
  return await request.delete({ url: '/iot/device-point/delete?id=' + id })
}

// 新-查询主机信息
export const getHostInfoApi = async (id: number) => {
  return await request.get({ url: '/iot/device/getFirefightingDevice?id=' + id })
}