// 独立运行态 URL 契约：运行态就是独立全屏展示。
// mode=run 一出现就隐藏应用外壳与工作台，只展示运行画面/大屏；
// 链接里缺少 standalone=1 时按「缺参数就补」补上，保证刷新、复制、转发拿到同一条可分享地址。
export const STANDALONE_VALUE = '1'

const isQuery = (query) => Boolean(query) && typeof query === 'object' && !Array.isArray(query)

/** 是否进入独立运行态：运行态由 mode=run 表达，standalone 只是补出来的显式标记。 */
export function isRuntimePresentation(query) {
  if (!isQuery(query)) return false
  return query.mode === 'run'
}

/**
 * 运行链接参数：保留调用方已有参数，再叠加本轮改动，
 * 统一写入 mode=run 与 standalone=1，调用方不用各自拼这两个字段。
 */
export function runtimeLinkQuery(base, patch) {
  const query = { ...(isQuery(base) ? base : {}), ...(isQuery(patch) ? patch : {}) }
  query.mode = 'run'
  query.standalone = STANDALONE_VALUE
  return query
}

/**
 * 补齐运行态链接缺失的独立标记：需要补齐时返回补好的参数，已带标记或非运行态返回 null，
 * 调用方据此决定是否 replace，避免无变化的导航。
 */
export function normalizeRuntimeQuery(query) {
  if (!isRuntimePresentation(query) || query.standalone === STANDALONE_VALUE) {
    return null
  }
  return { ...query, standalone: STANDALONE_VALUE }
}

/** 退出独立运行态：回到设计态并移除 standalone，避免链接残留只对运行态有意义的参数。 */
export function designQuery(base, patch) {
  const query = { ...(isQuery(base) ? base : {}), ...(isQuery(patch) ? patch : {}) }
  query.mode = 'edit'
  delete query.standalone
  return query
}
