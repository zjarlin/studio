import request from '@/config/axios'

export const getProductData = async (api: any, params: any) => {
    const res = await request.get({ url: api, params })

    return res
}