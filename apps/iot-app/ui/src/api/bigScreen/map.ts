import request from '@/config/axios'

// 设备状态统计
export async function mapGetStatusCount(params: any) {
    return await request.get({ url: `/iot/screen/statusCount`, params });
}

// 设备在线数据
export async function mapGetOnlineData(params: any) {
    return await request.get({ url: `/iot/screen/onlineDevice`, params });
}

// 当月报警情况
export async function mapGetAlarmCount(params: any) {
    return await request.get({ url: `/iot/screen/monthAlarm`, params });
}

// 设备类型统计
export async function mapGetDeviceTypeCount(params: any) {
    return await request.get({ url: `/iot/screen/familyCount`, params });
}

// 设备新增趋势
export async function mapGetDeviceAddTrend(params: any) {
    return await request.get({ url: `/iot/screen/createTrend`, params });
}

// 报警详情列表
export async function mapGetAlarmDetailList(params: any) {
    return await request.get({ url: `/iot/screen/alarmPage`, params });
}