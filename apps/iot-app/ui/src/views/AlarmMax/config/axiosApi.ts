import request from '@/config/axios'


// 查询分页
export const getOptionsApi = async (url:any, params: any ={}) => {
  return await request.get({ url, params })
}