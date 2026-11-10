import request from '@ui-kit/http'

/** 通用「按后端接口地址取产品数据」选择器数据源。 */
export const getProductData = async (api: string, params?: Record<string, unknown>) => {
  return await request.get({ url: api, params })
}
