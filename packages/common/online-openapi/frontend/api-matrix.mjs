// 接口矩阵的分页切片：纯函数，容器只负责保存「当前页」这一项状态。
// 输入变化（搜索、增删资产）后页码可能越界，这里统一收敛到 [1, pageCount]，
// 调用方不需要自己再判断一次，也不会出现「第 5 页只剩空网格」。
export const API_MATRIX_PAGE_SIZE = 24

/** 每页可选条数；矩阵一行能放 3-6 张卡片，24 张在常见宽度下正好铺满 3-4 行。 */
export const API_MATRIX_PAGE_SIZES = [12, 24, 48]

/**
 * @param {unknown[]} items 已过滤、已排序的完整资产列表
 * @param {number} page 期望页码，从 1 开始；越界或非法值会被收敛
 * @param {number} [size] 每页条数
 */
export function matrixPage(items, page, size = API_MATRIX_PAGE_SIZE) {
  const list = Array.isArray(items) ? items : []
  const perPage = Number.isInteger(size) && size > 0 ? size : API_MATRIX_PAGE_SIZE
  const total = list.length
  const pageCount = Math.max(1, Math.ceil(total / perPage))
  const wanted = Number.isFinite(page) ? Math.trunc(page) : 1
  const current = Math.min(Math.max(1, wanted), pageCount)
  const start = (current - 1) * perPage
  return {
    items: list.slice(start, start + perPage),
    page: current,
    pageCount,
    total,
    start: total === 0 ? 0 : start + 1,
    end: Math.min(start + perPage, total)
  }
}
