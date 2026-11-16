/**
 * 组件物模型库的展示与检索规则。
 *
 * 模型库是租户级共享的：任何产品/设备发布或选用的都是同一批模型版本，所以这里只有
 * 「按 id 去重」「按模型键找最新版本」「给旧版本加提示」这类纯计算，不涉及某个产品。
 */

/**
 * 两个列表按模型版本 id 合并；后到的覆盖先到的，保证搜索回来的最新内容生效。
 * @param {Array<Record<string, any>>} base
 * @param {Array<Record<string, any>>} incoming
 */
export function mergeModels(base, incoming) {
  const all = new Map()
  for (const model of [...(base || []), ...(incoming || [])]) {
    const id = model?.id === undefined || model?.id === null ? '' : String(model.id)
    if (!id) continue
    all.set(id, { ...all.get(id), ...model, id })
  }
  return [...all.values()]
}

/**
 * 每个模型键对应的最新版本号；选择器用它提示「这是旧版本」。
 * @param {Array<Record<string, any>>} models
 */
export function latestVersions(models) {
  const latest = new Map()
  for (const model of models || []) {
    const key = model?.key === undefined || model?.key === null ? '' : String(model.key)
    if (!key) continue
    const version = Number(model.version) || 0
    latest.set(key, Math.max(latest.get(key) || 0, version))
  }
  return latest
}

/**
 * 下拉选项文案：标题 · 模型键 · v版本，非最新版本追加「旧版」，
 * 让复用方一眼看出自己选的是歷史版本还是当前版本。
 * @param {Record<string, any>} model
 * @param {Map<string, number>} latest
 */
export function modelOptionLabel(model, latest) {
  if (!model) return ''
  const key = String(model.key ?? '')
  const version = Number(model.version) || 0
  const base = `${model.title || key} · ${key} · v${version}`
  return isOutdated(model, latest) ? `${base} · 旧版` : base
}

/**
 * 该版本是否已被同一模型键的更新版本取代；选择器用它标出「旧版」。
 * @param {Record<string, any>} model
 * @param {Map<string, number>} latest
 */
export function isOutdated(model, latest) {
  if (!model || !(latest instanceof Map)) return false
  const key = String(model.key ?? '')
  const version = Number(model.version) || 0
  return (latest.get(key) || 0) > version
}

/**
 * 远程搜索的实际请求参数：空白关键词不带参数，全部走服务端默认列表。
 * @param {string} keyword
 * @param {number} limit
 */
export function modelSearchParams(keyword, limit = 200) {
  const text = typeof keyword === 'string' ? keyword.trim() : ''
  return { keyword: text || undefined, limit, latestOnly: false }
}

/**
 * 已选模型必须留在选项里，否则远程搜索一开，选中项就显示成裸 id。
 * @param {Array<Record<string, any>>} found
 * @param {Array<Record<string, any>>} selected
 */
export function withSelectedModels(found, selected) {
  return mergeModels(found, selected)
}

/**
 * 搜索后的下拉选项池：**只**是搜索结果加上当前装配已选模型，
 * 不是把结果合并回全库——那样等于没过滤（端上实测踩过）。
 * @param {Array<Record<string, any>>} found 服务端按关键词返回的模型
 * @param {Array<Record<string, any>>} selected 当前装配引用的模型版本
 */
export function modelOptionsAfterSearch(found, selected) {
  return withSelectedModels(found, selected)
}
