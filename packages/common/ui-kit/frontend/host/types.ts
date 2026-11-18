// 登录页配置契约在 @zjarlin/config-center：ui-kit 只消费形状，实现（归一化/校验）与
// `@zjarlin/feature-login` 共用同一份。放在 ui-kit 内部会让 ui-kit 与功能包互相依赖。
import type { LoginConfiguration } from '../../../config-center/frontend/login.mjs'

/** 应用配置的最小形状：页面包只依赖这些字段，宿主可提供更多。 */
export interface AppConfigLike {
  appId: string
  title: string
  logo: string
  favicon?: string
  themeColor: string
  locale: string
  basePath: string
  apiBase: string
  /** 数据来源；宿主可扩展其它模式，页面包只把 'demo' 当演示态。 */
  dataMode?: 'demo' | 'api' | (string & {})
  login: LoginConfiguration
  showTagsView: boolean
  showFooter?: boolean
  footer?: string
  [key: string]: unknown
}

/** 应用设置的最小形状；宿主实现可扩展。 */
export interface AppSettings {
  title: string
  logo: string
  themeColor: string
  dark: boolean
  collapsed: boolean
  showTagsView: boolean
  showTagsIcon: boolean
  showLogo: boolean
  showBreadcrumb: boolean
  uniqueOpened: boolean
  showFooter: boolean
  footer: string
  login: LoginConfiguration
  [key: string]: unknown
}
