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

export function resolveSceneView(requested, content) {
  if (content === '3d') return '3d'
  if (content === '2d' || content === 'empty') return '2d'
  return requested === '3d' ? '3d' : '2d'
}

/**
 * 链接里指定的画面在当前视图清单里找不到时返回 `true`。
 *
 * 判据只有一条：写了 `requestedId` 但清单里没有同 id 的画面。调用方据此把该参数
 * 当成「失效深链接」处理 —— 退到本租户默认画面并提示，而不是让整页失败。
 * 租户切换后旧 id 必然落进这里：画面清单按租户隔离，URL 却还是上一个租户的。
 */
export function missingRequestedView(views, requestedId) {
  if (!requestedId) return false
  if (!Array.isArray(views)) return true
  return !views.some((view) => view?.id === requestedId)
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
