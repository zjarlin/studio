import type { AxiosHeaders } from 'axios'

const baseUrl = ((import.meta.env?.VITE_BASE_URL as string) || '').replace(/\/$/, '')
const apiPath = ((import.meta.env?.VITE_API_URL as string) || '').replace(/^\//, '')

/**
 * 管理端请求的默认配置；宿主仍可通过环境变量覆盖 baseURL 与超时。
 *
 * 这里**没有** `result_code`：成功码是线协议的一部分，唯一出处是
 * `@zjarlin/platform-http-contract/shared` 的 `PLATFORM_SUCCESS_CODE`（`0`）。
 * 曾经这里写着 `result_code: 200`（从另一个后端抄来的），靠它判成功会让每个
 * 正常响应都被当成业务错误；把它留在配置对象里等于给下一个人留了同一个坑。
 */
export const config: {
  base_url: string
  default_headers: AxiosHeaders | string
  request_timeout: number
} = {
  base_url: apiPath ? `${baseUrl}/${apiPath}` : baseUrl,
  request_timeout: 30000,
  default_headers: 'application/json'
}
