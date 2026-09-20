import request from '@/config/axios'


// 用电统计分页
export const getfamilyPage = async (params: any) => {
  return await request.get({ url: '/iot/device-data-statistics/familyPage', params })
}

// 导出
export const exportFamily = (params) => {
  return request.download({
    url: 'iot/device-data-statistics/export-excel-family',
    params
  })
}