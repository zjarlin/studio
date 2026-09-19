import request from '@/config/axios'


// 查询火警分页
export const getFireAlarmPageApi = async (params: any) => {
  return await request.get({ url: '/iot/firefighthingScreen/firefighthingAlarmPage', params })
}

// 查询告警分页
export const getAlarmPageApi = async (params: any) => {
  return await request.get({ url: '/iot/firefighthingScreen/alarmPage', params })
}

// 查询提醒分页 templateId 模板编号1邮件2短信
export const getMessageApi = async (params: any) => {
  return await request.get({ url: '/system/notify-message/fireNotifyMessage', params })
}



// 查询设备状态
export const getStatusCountApi = async (params: any) => {
  return await request.get({ url: '/iot/firefighthingScreen/firefighthingStatusCount', params })
}

// 查询设备报警趋势
export const getfirefighthingDeviceListApi = async (params: any) => {
  return await request.get({ url: '/iot/firefighthingScreen/firefighthingDeviceList', params })
}

// 查询设备报警趋势-7天
export const getfirefighthingDeviceHistoryListApi = async (params: any) => {
  return await request.get({ url: '/iot/firefighthingScreen/firefighthingDeviceHistoryList', params })
}

// 查询设备单位
export const getUnitCountListApi = async (params: any) => {
  return await request.get({ url: '/iot/firefighthingScreen/firefighthingUnitCount', params })
}

// 查询消防类型
export const getfireTypeListApi = async (params: any) => {
  return await request.get({ url: '/iot/firefighthingScreen/firefighthingDeviceType', params })
}

// 查询消防类型详情
export const getfireTypeApi = async (params: any) => {
  return await request.get({ url: '/iot/firefighthingScreen/firefighthingDeviceListByType', params })
}

// 查询实时告警列表
export const getwebsokAlarmListApi = async (params: any) => {
  return await request.get({ url: '/iot/firefighthingScreen/alarmPage', params })
}