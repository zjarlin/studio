// 品牌解析：左上角文案、Logo 与主题变量都由插件贡献，内核只做确定性合并。
// 合并顺序按插件标识升序，后者覆盖前者，保证同一份清单永远得到同一结果。

import { resolveAssets } from './registry.mjs'
import { resolveThemeTokens } from './theme.mjs'

/** 没有任何品牌插件时的兜底品牌。 */
export const DEFAULT_BRANDING = {
  title: 'IoT 平台',
  logo: '',
  themeTokens: {}
}

/** 解析插件贡献的品牌；`entries` 用于测试与宿主注入。 */
export function resolveBranding(entries) {
  const contributions = entries ?? resolveAssets('branding').map((entry) => entry.asset.payload ?? {})
  const ordered = [...contributions].sort((left, right) => {
    const leftId = left.pluginId ?? ''
    const rightId = right.pluginId ?? ''
    return leftId.localeCompare(rightId)
  })
  const resolved = {
    title: DEFAULT_BRANDING.title,
    logo: DEFAULT_BRANDING.logo,
    themeTokens: { ...DEFAULT_BRANDING.themeTokens }
  }
  for (const entry of ordered) {
    const contribution = entry.contribution ?? entry
    if (typeof contribution?.title === 'string' && contribution.title.trim() !== '') {
      resolved.title = contribution.title
    }
    if (typeof contribution?.logo === 'string' && contribution.logo.trim() !== '') {
      resolved.logo = contribution.logo
    }
    if (contribution?.themeTokens && typeof contribution.themeTokens === 'object') {
      resolved.themeTokens = { ...resolved.themeTokens, ...contribution.themeTokens }
    }
  }
  // 主题资产的贡献叠加在品牌变量之上：品牌给基线主题，插件可各自补充/覆盖自己的变量。
  // 传入 entries 时（测试或宿主注入）不读全局主题资产，保证解析过程可预测。
  if (entries === undefined) {
    resolved.themeTokens = { ...resolved.themeTokens, ...resolveThemeTokens() }
  }
  return resolved
}

/** 把主题变量转换成 CSS 自定义属性写值；缺省前缀 `--`。 */
export function brandingCssVariables(branding, prefix = '--') {
  const variables = {}
  for (const [key, value] of Object.entries(branding?.themeTokens ?? {})) {
    variables[`${prefix}${key}`] = String(value)
  }
  return variables
}
