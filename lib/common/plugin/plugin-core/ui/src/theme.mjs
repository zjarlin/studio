// 主题变量资产：把「主题」从品牌资产的固定 key 里解放出来，支持多插件各自动贡献。
//
// 背景：品牌资产固定使用 `brand.app` 这一个 key，`kind + key` 全局唯一意味着
// 同一时刻只能有一个插件贡献主题变量。`theme` 资产以「主题名」为 key，
// 多个插件可以各自动贡献自己的变量，内核只做确定性合并（按插件标识 + key 升序，后者覆盖前者）。

import { resolveAssets } from './registry.mjs'

/** 变量值归一化：只保留非空字符串，避免把空值写进 CSS 变量并覆盖已有主题。 */
function normalizeTokens(raw) {
  if (!raw || typeof raw !== 'object') {
    return {}
  }
  return Object.fromEntries(
    Object.entries(raw).filter(([, value]) => typeof value === 'string' && value.trim() !== '')
  )
}

/**
 * 主题变量贡献列表，按「插件标识 + 主题 key」升序。
 *
 * 排序稳定，保证同一份清单永远得到同一个合并结果（与注册顺序无关）。
 */
export function themeTokenContributions(entries) {
  const source =
    entries ?? resolveAssets('theme').map((entry) => ({ pluginId: entry.pluginId, asset: entry.asset }))
  return source
    .map((entry) => {
      const payload = entry?.asset?.payload ?? {}
      return {
        pluginId: entry?.pluginId ?? '',
        key: entry?.asset?.key ?? '',
        // 兼容 `tokens` 与 `themeTokens` 两种字段名，避免资产作者写错后静默失效。
        tokens: normalizeTokens(payload.tokens ?? payload.themeTokens)
      }
    })
    .filter((item) => item.key && Object.keys(item.tokens).length > 0)
    .sort((left, right) => left.pluginId.localeCompare(right.pluginId) || left.key.localeCompare(right.key))
}

/** 合并全部主题变量贡献；无贡献时返回空对象。 */
export function resolveThemeTokens(entries) {
  const merged = {}
  for (const contribution of themeTokenContributions(entries)) {
    Object.assign(merged, contribution.tokens)
  }
  return merged
}
