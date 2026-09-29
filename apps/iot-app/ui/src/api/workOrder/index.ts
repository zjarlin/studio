import request from '@/config/axios'

// 查询工单分页
export const getOrderPage = async (params: PageParam) => {
  return await request.get({ url: '/iot/work-order/page', params })
}

// 查询规则详情
export const getOrder = async (id: number) => {
  return await request.get({ url: '/iot/work-order/get?id=' + id })
}

// 新增工单
export const createOrder = async (data: any) => {
  return await request.post({ url: '/iot/work-order/create', data })
}