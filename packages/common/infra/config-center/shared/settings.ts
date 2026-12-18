// 登录页配置契约在 @zjarlin/config-center：ui-kit 只消费形状，实现（归一化/校验）与
// `@zjarlin/login-ui` 共用同一份。放在 ui-kit 内部会让 ui-kit 与功能包互相依赖。
import type { LoginConfiguration } from '../frontend/app-config/login.mjs'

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

/**
 * 桌面壳的菜单形态。
 *
 * - `side`：单列侧栏树（默认；窄屏抽屉也只认这一种）；
 * - `columns`：双栏——左栏一级菜单，右栏当前一级的子项；
 * - `top`：一级菜单在顶栏横向排开，子项走下拉浮层。
 *
 * 只描述「桌面怎么摆菜单」，不描述哪条菜单可见：显隐仍然只认后端行的 `visible`。
 */
export type ShellMenuMode = 'side' | 'columns' | 'top'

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
  menuMode: ShellMenuMode
  showFooter: boolean
  footer: string
  login: LoginConfiguration
  [key: string]: unknown
}

export interface ShellSettingsPort {
  appConfig: AppConfigLike
  settings: AppSettings
  settingsSaveState: { value: 'saved' | 'saving' | 'error' }
  resetSettings(): void
  reloadSettings(): Promise<void>
  resolveAssetUrl(value: string): string
}

/** 远端偏好存储；宿主必须装配，不允许设置中心静默退回浏览器缓存。 */
export abstract class SettingsPersistencePort {
  abstract load(application: string): Promise<Record<string, unknown> | null>
  abstract save(value: Record<string, unknown>, identity: string, application: string): Promise<void>
  cacheKey?(): string
  subscribeIdentity?(listener: () => void): () => void
}

/** 设置中心拥有持久化策略；平台提供响应式、缓存介质与主题投影。 */
export interface ShellPlatform {
  reactive<T extends object>(value: T): T
  ref<T>(value: T): { value: T }
  toRaw<T>(value: T): T
  observe(value: object, changed: () => void): () => void
  readCache(key: string): string | null
  writeCache(key: string, value: string): void
  removeCache(key: string): void
  applyTheme(value: AppSettings, favicon: string): void
}
