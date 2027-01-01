// 集合页的搜索、分组与分页。与图元工坊的 `symbol-page.mjs` 同一套口径，
// 只是字段通用化：名称 / 标识与调用方给的可选分类、分组标签都参与匹配；
// 分页边界落在最终渲染顺序上（先拍平、切一页、再放回小节），否则第 2 页会显示第 1 页的条目。

/** 每页可选条数。 */
export const MATRIX_PAGE_SIZES = [12, 24, 48]

/** 默认每页条数。 */
export const MATRIX_PAGE_SIZE = MATRIX_PAGE_SIZES[1]

const SEPARATORS = /[\s\u3000]+/
const text = (value) => (typeof value === 'string' ? value : '')

function queryTokens(keyword) {
  return text(keyword).trim().toLowerCase().split(SEPARATORS).filter(Boolean)
}

function normalizeSize(size) {
  return Number.isInteger(size) && size > 0 ? size : MATRIX_PAGE_SIZE
}

/** 条目的检索字段：名称、标识与可选分类 / 分组标签，忽略大小写。 */
export function matrixItemTexts(item) {
  const fields = [item?.label, item?.key, item?.keyword, item?.category, item?.categoryLabel, item?.group, item?.groupLabel]
  return fields.map((value) => text(value).toLowerCase()).filter(Boolean)
}

/** 关键词是否命中条目的任意检索字段；每个词命中一处即可。 */
export function matchesMatrixKeyword(item, keyword) {
  const tokens = queryTokens(keyword)
  if (!tokens.length) return true
  const haystack = matrixItemTexts(item)
  return tokens.every((token) => haystack.some((value) => value.includes(token)))
}

/** 按关键词筛条目；空关键词原样返回（不复制数组）。 */
export function filterMatrixItems(items, keyword) {
  const list = Array.isArray(items) ? items : []
  if (!queryTokens(keyword).length) return list
  return list.filter((item) => matchesMatrixKeyword(item, keyword))
}

/** 小节 → 渲染顺序的条目表（一级顺序 → 二级分组顺序 → 条目顺序）。 */
export function flattenMatrixSections(sections) {
  const flat = []
  for (const section of Array.isArray(sections) ? sections : []) {
    const groups = Array.isArray(section.groups) ? section.groups : []
    if (groups.length) {
      for (const group of groups) for (const item of group.items) flat.push(item)
    } else {
      for (const item of section.items) flat.push(item)
    }
  }
  return flat
}

/** 小节 → 当前页；页码越界自动收敛，空列表仍是一页。 */
export function pageMatrixSections(sections, page, size = MATRIX_PAGE_SIZE) {
  const list = Array.isArray(sections) ? sections : []
  const perPage = normalizeSize(size)
  const ordered = flattenMatrixSections(list)
  const total = ordered.length
  const pageCount = Math.max(1, Math.ceil(total / perPage))
  const wanted = Number.isFinite(page) ? Math.trunc(page) : 1
  const current = Math.min(Math.max(1, wanted), pageCount)
  const start = (current - 1) * perPage
  const end = Math.min(start + perPage, total)
  const keep = new Set(ordered.slice(start, end))
  const visible = []
  for (const section of list) {
    const items = section.items.filter((item) => keep.has(item))
    const groups = (section.groups ?? [])
      .map((group) => ({ ...group, items: group.items.filter((item) => keep.has(item)) }))
      .filter((group) => group.items.length)
    if (!items.length && !groups.length) continue
    visible.push({ ...section, items, groups })
  }
  return {
    items: ordered.slice(start, end),
    sections: visible,
    page: current,
    pageCount,
    total,
    start: total === 0 ? 0 : start + 1,
    end
  }
}

/** 条目在渲染顺序里的下标；找不到返回 -1。 */
export function indexOfMatrixItem(items, matches) {
  const list = Array.isArray(items) ? items : []
  return list.findIndex((item) => matches(item))
}

/** 条目所在页码（从 1 起）；找不到返回 0。 */
export function pageOfMatrixItem(items, matches, size = MATRIX_PAGE_SIZE) {
  const index = indexOfMatrixItem(items, matches)
  if (index < 0) return 0
  return Math.floor(index / normalizeSize(size)) + 1
}
