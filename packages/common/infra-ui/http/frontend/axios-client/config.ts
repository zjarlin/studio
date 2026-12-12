const baseUrl = ((import.meta.env?.VITE_BASE_URL as string) || '').replace(/\/$/, '')
const apiPath = ((import.meta.env?.VITE_API_URL as string) || '').replace(/^\//, '')

/**
 * 管理端请求的默认配置；宿主仍可通过环境变量覆盖 baseURL 与超时。
 *
 * 这里没有成功码：成功码是线协议的一部分，唯一出处是
 * `@zjarlin/platform-http-contract/shared` 的 `PLATFORM_SUCCESS_CODE`。
 */
export const config: {
  base_url: string
  default_headers: string
  request_timeout: number
} = {
  base_url: apiPath ? `${baseUrl}/${apiPath}` : baseUrl,
  request_timeout: 30000,
  default_headers: 'application/json'
}
