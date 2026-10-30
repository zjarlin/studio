/**
 * 采集历史的查询参数。时间窗、分页与点位筛选必须同进同出：
 * 翻页沿用同一个窗口与同一个点位，否则页与页之间会串点位。
 */
export const DEFAULT_HISTORY_PAGE_SIZE = 20

export function historyQuery(page, period, propertyKey) {
  const query = {
    pageNo: page.pageNo,
    pageSize: page.pageSize,
    from: period.from,
    to: period.to
  }
  const key = typeof propertyKey === 'string' ? propertyKey.trim() : ''
  // 空筛选不发送参数，避免后端把空字符串当成「点位名称为空」的过滤条件。
  return key ? { ...query, propertyKey: key } : query
}
