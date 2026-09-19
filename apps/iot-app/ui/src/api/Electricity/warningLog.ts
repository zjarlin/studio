import request from '@/config/axios'


// 水电表预警记录
export const getPageByFamily = async (params: any) => {
  return await request.get({ url: '/iot/device-alarm/pageByFamily', params })
}


// 导出
export const exportFamily = (params) => {
  return request.download({
    url: '/iot/device-alarm/export-excel-family',
    params
  })
}