import request from '@/config/axios'


// 查询规则分页
export const getRulePage = async (params: PageParam) => {
  return await request.get({ url: '/iot/rule/page', params })
}

// 查询规则详情
export const getRule = async (id: number) => {
  return await request.get({ url: '/iot/rule/get?id=' + id })
}

// 查询规则详情(详细)
export const getRuledetail = async (id: number) => {
  return await request.get({ url: '/iot/rule/detail?id=' + id })
}

// 新增规则
export const createRule = async (data: any) => {
  return await request.post({ url: '/iot/rule/create', data })
}

// 新增规则(详细)
export const addRule = async (data: any) => {
  return await request.post({ url: '/iot/rule/add', data })
}

// 修改规则
export const updateRule = async (data: any) => {
  return await request.put({ url: '/iot/rule/update', data })
}

// 修改规则(详细)
export const editRule = async (data: any) => {
  return await request.put({ url: '/iot/rule/edit', data })
}


// 删除规则
export const deleteRule = async (id: number) => {
  return await request.delete({ url: '/iot/rule/delete?id=' + id })
}

// 批量删除规则
export const deleteRuleList = async (ids: number[]) => {
  return await request.delete({ url: '/iot/rule/delete-list', params: { ids: ids.join(',') } })
}

// 导出规则
export const exportRule = (params) => {
  return request.download({
    url: '/iot/rule/export-excel',
    params
  })
}
