import request from '@/config/axios'


// 设备实时数据（单设备）
export const getDeviceData = async (params: any) => {
  return await request.get({ url: '/iot/device-data/getByDeviceId', params })
}


// 设备事件分页（单设备）
export const getDeviceEvent = async (params: any) => {
  return await request.get({ url: '/iot/device-event/getByDeviceId', params })
}


// 设备命令分页（单设备）
export const getDeviceCommand = async (params: any) => {
  return await request.get({ url: '/iot/device-command/getByDeviceId', params })
}

// 设备命令下发（单设备）
export const getDeviceSendCommand = async (data: any) => {
  return await request.post({ url: `/iot/device-command/sendCommand`, data })
}
