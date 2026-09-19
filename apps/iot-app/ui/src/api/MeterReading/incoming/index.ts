import request from '@/config/axios'



// 查询告警列表
export const getAlarm = async (params: any) => {
  return await request.get({ url: '/iot/device-alarm/page',params })
}

// 查询历史曲线图
export const getHistory = async (params: any) => {
  return await request.get({ url: '/iot/device-data-history/getdeviceDataHistoryChart',params })
}

// 查询实时数据
export const getByCabinetId = async (params: any) => {
  return await request.get({ url: '/iot/device-data/getByCabinetId',params })
}