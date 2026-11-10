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
 * 收进 ui-kit 后宿主只保留「读哪份存储、用哪个 base」这两处差异。
 */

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
