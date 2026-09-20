import request from '@/config/axios'


// 查询水用能信息
export const getmonthEnergy = async (params: any) => {
  return await request.get({ url: '/iot/device-data-statistics/monthEnergy', params })
}

// 查询电用能信息
export const getdayEnergy = async (params: any) => {
  return await request.get({ url: '/iot/device-data-statistics/dayEnergy', params })
}

// 查询点参量
// export const getByDeviceId = async (params: any) => {
//   return await request.get({ url: '/iot/device-data/getByDeviceId', params })
// }
export const getByDeviceId = async (params: any) => {
  return await request.get({ url: '/iot/device-data/getByElectricId', params })
}