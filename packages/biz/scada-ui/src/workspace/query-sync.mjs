// 工作台 URL 同步的纯函数部分：只负责「该写哪些参数」与「是否真的变了」。
//
// 关键约束：`view` 只承载组态画面，`dash` 只承载大屏。两者混用会让
// applySnapshot 的「显式资产纠正」把 tool 又改回去，形成 push/replace 抖动。

/** 去掉空值参数：URL 里不出现 `view=` 这类空串。 */
export function compactQuery(query) {
  const next = {}
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue
    next[key] = value
  }
  return next
}

/**
 * 资产参数与当前工具强绑定：
 * - 大屏工具只写 `dash`，且只在选中的确实是大屏时写；
 * - 其它工具只写 `view`，且只在选中的确实是组态画面时写。
 * 选中的资产与工具不匹配（例如大屏工具下没有大屏）时两个参数都不写，
 * 保留「大屏空态入口」的干净链接。
 */
export function assetQuery(tool, view) {
  const id = view?.id ?? ''
  if (!id) return {}
  if (tool === 'dashboards') return view.editor === 'dashboard' ? { dash: id } : {}
  return view.editor === 'drawing' ? { view: id } : {}
}

/** 两个参数集是否等价（按 compact 后的键值比较，忽略顺序）。 */
export function sameQuery(left, right) {
  const a = compactQuery(left)
  const b = compactQuery(right)
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) {
    if (String(a[key] ?? '') !== String(b[key] ?? '')) return false
  }
  return true
}
