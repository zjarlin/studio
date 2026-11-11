// 位号与函数列表的检索与排序：纯函数，只处理标识/名称/说明与当前读数。
// 一个租户最多 1000 个变量与函数，列表必须有可预测的查找手段，而不是只靠滚动。

/**
 * 把查询串拆成词元：空格分词，全部小写；空串表示不过滤。
 * 词元之间是「与」关系，因此「温度 t2」能同时按名称与标识收窄。
 */
export function queryTokens(query) {
  return String(query ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
}

/** 资产的可检索文本：标识、名称、说明、单位与报警等级都要能搜到。 */
function haystack(asset) {
  const content = asset.content ?? {}
  const engineering = content.engineering ?? {}
  const alarm = content.alarm ?? {}
  return [
    asset.code,
    asset.name,
    engineering.description,
    engineering.unit,
    alarm.level
  ]
    .filter((value) => typeof value === 'string' && value !== '')
    .join('\u0000')
    .toLowerCase()
}

/**
 * 过滤资产：所有词元都必须命中，顺序不变（保持后端返回的稳定顺序）。
 * 空查询原样返回，调用方不需要分支。
 */
export function filterAssets(assets, query) {
  const tokens = queryTokens(query)
  const list = Array.isArray(assets) ? assets : []
  if (!tokens.length) {
    return list.slice()
  }
  return list.filter((asset) => {
    const text = haystack(asset)
    return tokens.every((token) => text.includes(token))
  })
}

/**
 * 排序资产：支持按标识、名称或当前读数排序，读数缺失排最后。
 * 同名时按标识兜底，保证结果稳定（同一输入永远同一顺序）。
 */
export const ASSET_SORTS = ['code', 'name', 'value']

export function sortAssets(assets, sort, readings = []) {
  const list = (Array.isArray(assets) ? assets : []).slice()
  if (sort === 'name') {
    return list.sort((left, right) => compareText(left.name, right.name) || compareText(left.code, right.code))
  }
  if (sort === 'value') {
    const values = new Map(
      (Array.isArray(readings) ? readings : []).map((reading) => [reading.id, reading.value])
    )
    return list.sort((left, right) => {
      const a = numeric(values.get(left.id))
      const b = numeric(values.get(right.id))
      // 没有读数或非数值的位号排在最后，避免它们插在数值中间。
      if (a === null && b === null) return compareText(left.code, right.code)
      if (a === null) return 1
      if (b === null) return -1
      return a - b || compareText(left.code, right.code)
    })
  }
  return list.sort((left, right) => compareText(left.code, right.code))
}

/** 检索与排序的组合入口，供列表直接使用。 */
export function visibleAssets(assets, { query = '', sort = 'code', readings = [] } = {}) {
  return sortAssets(filterAssets(assets, query), sort, readings)
}

function numeric(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function compareText(left, right) {
  const a = String(left ?? '')
  const b = String(right ?? '')
  return a.localeCompare(b, 'zh-Hans-CN')
}
