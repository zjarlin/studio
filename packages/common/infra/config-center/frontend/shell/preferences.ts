/**
 * 应用壳个人偏好的纯函数：白名单归一化与本地资源地址解析。
 *
 * 这两件事与业务无关，却是每个宿主都要做一遍的：
 * - localStorage 里的历史数据可能多键、类型漂移，读回来必须先按默认值裁剪，
 *   否则 `showLogo: 'yes'` 会被当成真值写进布局；
 * - 用户选的图标/背景图是站内相对路径，加载前要补部署前缀，而外部地址与
 *   data URL 必须原样透传，否则会被拼成 `https://host/https://cdn/...`。
 *
 * 此前它们散落在应用壳的 `features/settings`，CLI 脚手架模板里又各写了一份等价逻辑；
 * 设置中心统一处理，宿主只决定存储介质与部署前缀。
 */

import type { AppConfigLike, AppSettings, ShellMenuMode } from '../../shared/settings.ts'

const SHELL_MENU_MODES: readonly ShellMenuMode[] = ['side', 'columns', 'top']

/**
 * 菜单形态只认三个字面量。
 *
 * `normalizePreferences` 只比较 `typeof`，历史缓存里的任意字符串都会通过；
 * 形态一旦漂移就会落进「既不是侧栏也不是顶栏」的第四种分支，壳渲染出一个空壳。
 * 这里把未知值收敛回默认的 `side`，与旧版本（没有这个键）行为一致。
 */
export const normalizeShellMenuMode = (value: unknown): ShellMenuMode =>
  typeof value === 'string' && (SHELL_MENU_MODES as readonly string[]).includes(value)
    ? (value as ShellMenuMode)
    : 'side'

/** 只保留 `defaults` 里声明过、且类型一致的字段；其余一律回退默认值。 */
export const normalizePreferences = <T extends object>(raw: unknown, defaults: T): T => {
  const result = { ...defaults }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result
  }
  // interface 没有隐式索引签名，所以这里按 Record 读一次，不改调用方的类型。
  const values = raw as Record<string, unknown>
  const fallbacks = defaults as Record<string, unknown>
  const target = result as Record<string, unknown>
  for (const key of Object.keys(fallbacks)) {
    const value = values[key]
    if (typeof value === typeof fallbacks[key]) {
      target[key] = value
    }
  }
  return result
}

/**
 * 站内相对路径补部署前缀；http(s) 绝对地址、协议相对地址、data URL 与 blob URL 保持原样。
 *
 * @param value 偏好里存的地址
 * @param baseUrl 部署前缀（宿主传 `import.meta.env.BASE_URL`）
 */
export const resolveAssetUrl = (value: string, baseUrl: string): string => {
  if (/^(https?:|data:|blob:)/i.test(value) || value.startsWith('//')) {
    return value
  }
  return `${baseUrl}${value.replace(/^\/+/, '')}`
}

/**
 * 应用壳设置的默认值：**唯一一份**。
 *
 * 两个消费者必须得到同一结果：
 *   * `createShellConfiguration()` 初始化响应式 `settings`；
 *   * 消费端门面（`frontend/shell/host.ts`）在容器尚未装配时提供 fallback bean。
 *
 * 以前 ui-kit 的 `host/config.ts` 手写了一份 `DEFAULT_SETTINGS`，与这里的 `defaults()`
 * 各改各的；字段一多就会漂移（Spring Boot 里等价于 `application.yml` 与某个业务类
 * 各写一份默认值）。现在两边都从这里派生。
 */
export const createDefaultSettings = (appConfig: AppConfigLike): AppSettings => ({
  login: { ...appConfig.login },
  title: appConfig.title,
  logo: appConfig.logo,
  themeColor: appConfig.themeColor,
  dark: false,
  collapsed: false,
  showTagsView: appConfig.showTagsView,
  showTagsIcon: true,
  showLogo: true,
  showBreadcrumb: true,
  uniqueOpened: true,
  menuMode: 'side',
  showFooter: appConfig.showFooter ?? false,
  footer: appConfig.footer ?? ''
})
