export const RESOURCE_LIST_PAGE_SIZE = 100

type ResourcePage<T> = {
  list: T[]
  total: number
}

/** 全量读取用于树或分类栏的资源，逐页遵守宿主单页上限，避免大列表被截断。 */
export async function loadAllResourcePages<T>(
  loadPage: (pageNo: number, pageSize: number) => Promise<ResourcePage<T>>,
): Promise<T[]> {
  const rows: T[] = []
  let target = Number.POSITIVE_INFINITY
  for (let pageNo = 1; rows.length < target; pageNo += 1) {
    const page = await loadPage(pageNo, RESOURCE_LIST_PAGE_SIZE)
    const total = Number(page.total)
    if (Number.isFinite(total) && total >= 0) target = total
    rows.push(...page.list)
    if (!page.list.length || page.list.length < RESOURCE_LIST_PAGE_SIZE || !Number.isFinite(total)) break
  }
  return rows
}
