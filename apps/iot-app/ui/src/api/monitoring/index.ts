import request from '@/config/axios'


// 各状态设备统计列表
export const getHomeStatusCount = async (params: PageParam) => {
    return await request.get({ url: '/iot/home/statusCount', params })
}

// 设备消息趋势
export const getHomeMsgTrend = async (params: PageParam) => {
    return await request.get({ url: '/iot/home/msgTrend', params })
}

// 设备消息数量统计
export const getHomeMsgCount = async (params: PageParam) => {
    return await request.get({ url: '/iot/home/msgCount', params })
}


// 设备创建数量统计
export const getHomeCreateCount = async (params: PageParam) => {
    return await request.get({ url: '/iot/home/createCount', params })
}


// 设备告警消息趋势
export const getHomeAlarmTrend = async (params: PageParam) => {
    return await request.get({ url: '/iot/home/alarmTrend', params })
}
