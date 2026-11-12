// 工作台 URL 同步的纯函数部分：只负责「该写哪些参数」与「是否真的变了」。
/** 去掉空值参数：URL 里不出现 `view=` 这类空串。 */
export function compactQuery(query) {
  const next = {}
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue
    next[key] = value
  }
  return next
}

/** 画面统一通过 view 参数定位。 */
export function assetQuery(view) {
  const id = view?.id ?? ''
  if (!id) return {}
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
