// 图元矩阵的搜索与分页（纯函数，零 Vue、零 i18n、零 HTTP）。
//
// 「分类 › 设备族」的分层与「一页放多少张」是两件事：分组决定卡片的排队顺序，
// 分页决定这一屏看多少张。分页边界必须落在**最终渲染顺序**上 —— 若按小节各自分页，
// 每页条数会随分类大小浮动，页码也就不再是「第几屏」；若按原始输入顺序切片、却按
// 设备族顺序渲染，同一页里的卡片会和页码对不上（第 2 页显示第 1 页的条目）。
// 所以这里先按「分类 → 设备族 → 条目」拍平、切出一页，再放回小节结构。
//
// 小节头与设备族头只在**本页真的有卡片**时出现，空的小节不会在页尾留一个空标题。
// 小节的 `count` 保持「筛选后的该分类总数」而不是本页条数：页头写「池体 53」而这一页
// 只放 4 张，读者知道自己停在哪一层，而不是以为池体只剩 4 个。

/** 每页可选条数：一屏 2–4 行卡片。与接口库同一组档位，两个矩阵手感一致。 */
export const SYMBOL_MATRIX_PAGE_SIZES = [12, 24, 48]

/** 默认每页条数：取中间档，常见 1440 宽下正好铺满三到四行。 */
export const SYMBOL_MATRIX_PAGE_SIZE = SYMBOL_MATRIX_PAGE_SIZES[1]

// 关键词分词：空白与全角空格都当分隔符，`池体 泵` 是一条「两个词都要命中」的查询。
// 图元库的检索词经常是「分类 + 设备族」的两段式（`处理设备 池体`），只做整串包含
// 会一条都搜不到 —— 名称里从来没有「处理设备 池体」这七个连续的字。
const SEPARATORS = /[\s\u3000]+/

const text = (value) => (typeof value === 'string' ? value : '')

/** 查询 → 小写词表；全是空白时返回空数组（等价于「不筛」）。 */
function queryTokens(keyword) {
  return text(keyword).trim().toLowerCase().split(SEPARATORS).filter(Boolean)
}

function normalizeSize(size) {
  return Number.isInteger(size) && size > 0 ? size : SYMBOL_MATRIX_PAGE_SIZE
}

/**
 * 关键词匹配：名称、标识、分类与设备族（键与展示名各算一处），忽略大小写与首尾空白。
 *
 * 两套名字都参与匹配是刻意的：卡片副标题显示的是中文（「处理设备 › 池体」），
 * 而图元定义里存的是原始键（`treatment` / `basin`）—— 只认其中一套，另外一套就搜不到。
 */
export function matchesSymbolKeyword(item, keyword) {
  const tokens = queryTokens(keyword)
  if (!tokens.length) return true
  const asset = item?.asset ?? {}
  // 每个词都要命中「某处」，但不要求命中同一处：`处理设备 池体` 允许「处理设备」
  // 来自分类、「池体」来自设备族。逐词做「任一处包含」才是分类检索的直觉。
  const haystack = [
    asset.name,
    asset.code,
    item?.category,
    item?.categoryLabel,
    item?.group,
    item?.groupLabel
  ]
  return tokens.every((token) =>
    haystack.some((value) => text(value).toLowerCase().includes(token))
  )
}

/** 按关键词筛条目；空关键词原样返回（不复制数组，调用方只读）。 */
export function filterSymbolItems(items, keyword) {
  const list = Array.isArray(items) ? items : []
  if (!queryTokens(keyword).length) return list
  return list.filter((item) => matchesSymbolKeyword(item, keyword))
}

/**
 * 小节 → 渲染顺序的条目表（分类顺序 → 设备族顺序 → 条目顺序）。
 *
 * 与 `SymbolLibraryList` 的 `v-for` 同一条路径：分类分了设备族就按设备族展开，
 * 否则直接用分类自己的顺序。两边必须一致，否则「第 2 页」会显示第 1 页的卡片。
 */
export function flattenSections(sections) {
  const flat = []
  for (const section of Array.isArray(sections) ? sections : []) {
    const groups = Array.isArray(section.groups) ? section.groups : []
    if (groups.length) {
      for (const family of groups) for (const item of family.items) flat.push(item)
    } else {
      for (const item of section.items) flat.push(item)
    }
  }
  return flat
}

/**
 * 分组小节 → 当前页。
 *
 * @param sections 已按分类/设备族分好的小节（`groupSymbols()` 的结果）
 * @param page 期望页码，从 1 开始；越界与非数字都收敛到合法页
 * @param size 每页条数；非法值回落到 `SYMBOL_MATRIX_PAGE_SIZE`
 */
export function pageSections(sections, page, size = SYMBOL_MATRIX_PAGE_SIZE) {
  const list = Array.isArray(sections) ? sections : []
  const perPage = normalizeSize(size)
  const ordered = flattenSections(list)
  const total = ordered.length
  const pageCount = Math.max(1, Math.ceil(total / perPage))
  const wanted = Number.isFinite(page) ? Math.trunc(page) : 1
  const current = Math.min(Math.max(1, wanted), pageCount)
  const start = (current - 1) * perPage
  const end = Math.min(start + perPage, total)
  // 条目在分组里是同一批引用（`groupSymbols` 原样把输入放进 `items`），集合命中即「在本页」。
  const keep = new Set(ordered.slice(start, end))
  const visible = []
  for (const section of list) {
    const items = section.items.filter((item) => keep.has(item))
    if (!items.length) continue
    visible.push({
      ...section,
      items,
      // 二级只留本页有卡片的族：否则「只剩标题」的空小节会白占一屏。
      groups: (section.groups ?? [])
        .map((family) => ({ ...family, items: family.items.filter((item) => keep.has(item)) }))
        .filter((family) => family.items.length)
    })
  }
  return {
    // 本页条目（渲染顺序，与列表里 `v-for` 的顺序一致）：列表空态与滚动定位都用它。
    items: ordered.slice(start, end),
    sections: visible,
    page: current,
    pageCount,
    total,
    start: total === 0 ? 0 : start + 1,
    end
  }
}
