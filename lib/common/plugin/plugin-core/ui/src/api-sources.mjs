// 接口资产的来源索引：把「某个页面来源由哪个接口取数」从壳内硬编码变成资产声明。
//
// 「后端接口作为可组装资产」要真正成立，插件自己声明的接口就必须能被页面来源解析到，
// 而不是只有壳内写死的那几个业务来源可用。内核只按资产声明的 sources 建索引，
// 不认识任何业务词汇；未知来源一律返回空，由调用方决定回落策略。
//
// 同一个人可读的来源名在不同用途下会指向不同接口：分类树取 `/example/category`，
// 列表取 `/example/resource`。因此索引用「来源 + 用途」定位，用途缺省为 `list`。

import { resolveAssets } from './registry.mjs'

/** 受支持的用途；未识别值一律按 `list` 处理，避免声明笔误把接口整个丢掉。 */
export const SOURCE_PURPOSES = ['list', 'tree']

function normalizePurpose(value) {
  const purpose = String(value ?? '').trim().toLowerCase()
  return SOURCE_PURPOSES.includes(purpose) ? purpose : 'list'
}

/**
 * 归一化一条来源声明。
 *
 * 支持两种写法：`'pump'`（标签回落来源名）与 `{ key, label, purpose }`。
 * 空值与缺 key 的写法一律忽略，避免把无效声明索引进去。
 */
export function normalizeSourceDeclaration(value) {
  const raw = typeof value === 'string' ? { key: value } : value
  const key = String(raw?.key ?? '').trim()
  if (!key) {
    return undefined
  }
  const label = String(raw?.label ?? '').trim()
  return { key, label: label || key, purpose: normalizePurpose(raw?.purpose) }
}

/**
 * 由接口资产建立「来源 + 用途 → 接口」索引。
 *
 * 同一（来源，用途）被多个接口声明时取先装载者（`resolveAssets` 已按插件标识排序，结果稳定），
 * 并保留重复记录供诊断——静默取其一而不暴露冲突会让排查变困难。
 */
export function apiSourceIndex(entries) {
  const source =
    entries ?? resolveAssets('api').map((entry) => ({ pluginId: entry.pluginId, asset: entry.asset }))
  const byKey = new Map()
  const duplicates = []
  for (const entry of source) {
    const declarations = entry?.asset?.payload?.sources
    if (!Array.isArray(declarations)) {
      continue
    }
    for (const declaration of declarations) {
      const normalized = normalizeSourceDeclaration(declaration)
      if (!normalized) continue
      const identity = `${normalized.key}|${normalized.purpose}`
      const existing = byKey.get(identity)
      if (existing) {
        if (existing.api !== entry.asset.key) {
          duplicates.push(`${normalized.key}（${normalized.purpose}）: ${existing.api} 与 ${entry.asset.key}`)
        }
        continue
      }
      byKey.set(identity, {
        api: entry.asset.key,
        label: normalized.label,
        purpose: normalized.purpose,
        pluginId: entry?.pluginId ?? ''
      })
    }
  }
  return { byKey, duplicates }
}

/** 解析某个来源在指定用途下的接口路径；未声明返回空串。 */
export function resolveSourceApi(source, purpose = 'list', entries) {
  const key = String(source ?? '').trim()
  if (!key) {
    return ''
  }
  return apiSourceIndex(entries).byKey.get(`${key}|${normalizePurpose(purpose)}`)?.api ?? ''
}

/**
 * 设计器可选来源：全部由接口资产声明的来源，按来源标识排序。
 *
 * 同一来源的多个用途合并成一条：设计器让用户选的是「数据来源」，用途由控件决定。
 */
export function declaredSourceOptions(entries) {
  const merged = new Map()
  for (const [identity, entry] of apiSourceIndex(entries).byKey) {
    const key = identity.slice(0, identity.lastIndexOf('|'))
    const existing = merged.get(key)
    if (existing) {
      if (entry.purpose === 'list') {
        existing.api = entry.api
        existing.pluginId = entry.pluginId
      }
      continue
    }
    merged.set(key, { key, label: entry.label, api: entry.api, pluginId: entry.pluginId })
  }
  return [...merged.values()].sort((left, right) => left.key.localeCompare(right.key))
}
