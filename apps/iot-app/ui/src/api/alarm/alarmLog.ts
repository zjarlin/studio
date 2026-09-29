import request from '@/config/axios'


// 查询告警分页
export const getAlarmPage = async (params: PageParam) => {
  return await request.get({ url: '/iot/device-alarm/page', params })
}

// 查询告警详情
export const getAlarm = async (id: number) => {
  return await request.get({ url: '/iot/device-alarm/get?id=' + id })
}

// 新增告警
export const createAlarm = async (data: any) => {
  return await request.post({ url: '/iot/device-alarm/create', data })
}

// 修改告警
export const updateAlarm = async (data: any) => {
  return await request.put({ url: '/iot/device-alarm/update', data })
}


// 删除告警
export const deleteAlarm = async (id: number) => {
  return await request.delete({ url: '/iot/device-alarm/delete?id=' + id })
}

// 批量删除告警
export const deleteAlarmList = async (ids: number[]) => {
  return await request.delete({ url: '/iot/device-alarm/delete-list', params: { ids: ids.join(',') } })
}

// 导出告警
export const exportAlarm = (params) => {
  return request.download({
    url: '/iot/device-alarm/export-excel',
    params
  })
}
