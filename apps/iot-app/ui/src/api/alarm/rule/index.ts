import request from '@/config/axios'


// 查询告警规则分页
export const getRuleConfigPage = async (params: PageParam) => {
  return await request.get({ url: '/iot/rule-alarm/page', params })
}

// 查询告警规则详情
export const getRuleConfig = async (id: number) => {
  return await request.get({ url: '/iot/rule-alarm/get?id=' + id })
}

// 新增告警规则
export const createRuleConfig = async (data: any) => {
  return await request.post({ url: '/iot/rule-alarm/create', data })
}

// 修改告警规则
export const updateRuleConfig = async (data: any) => {
  return await request.put({ url: '/iot/rule-alarm/update', data })
}


// 删除告警规则
export const deleteRuleConfig = async (id: number) => {
  return await request.delete({ url: '/iot/rule-alarm/delete?id=' + id })
}

// 批量删除
export const batchDeleteRuleConfig = async (ids: any) => {
  return await request.delete({ url: '/iot/rule-alarm/delete-list', params: { ids: ids.join(',') } })
}

// 导出
export const exportRuleAlarm = (params) => {
  return request.download({
    url: '/iot/rule-alarm/export-excel',
    params
  })
}
