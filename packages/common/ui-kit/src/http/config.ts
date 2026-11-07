import type { AxiosHeaders } from 'axios'

const baseUrl = ((import.meta.env?.VITE_BASE_URL as string) || '').replace(/\/$/, '')
const apiPath = ((import.meta.env?.VITE_API_URL as string) || '').replace(/^\//, '')

/** 管理端请求的默认配置；宿主仍可通过环境变量覆盖 baseURL 与超时。 */
export const config: {
  base_url: string
  result_code: number | string
  default_headers: AxiosHeaders | string
  request_timeout: number
} = {
  base_url: apiPath ? `${baseUrl}/${apiPath}` : baseUrl,
  result_code: 200,
  request_timeout: 30000,
  default_headers: 'application/json'
}
