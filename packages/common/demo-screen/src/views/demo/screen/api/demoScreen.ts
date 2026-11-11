import request from '@ui-kit/http'

/** 后台公开配置的返回结构；示例只读取最少的几个字段。 */
export interface DemoConfigVO {
  enabled?: boolean
  type?: string
}

/**
 * 示例接口：读取后台公开配置（匿名可读，登录前后都能调用）。
 * 页面包统一走 `@ui-kit/http` 门面，由宿主注入真实传输层。
 */
export const getDemoConfig = () => {
  return request.get<DemoConfigVO>({ url: '/system/captcha/config' })
}
