// 只索引可选择的叶子项，目录名称作为搜索上下文保留。
export function createNavigationSearchEntries(items, ancestors = []) {
  return items.flatMap((item) => {
    const labels = [...ancestors, item.label]
    if (item.children?.length) {
      return createNavigationSearchEntries(item.children, labels)
    }
    return [{ id: item.id, label: item.label, breadcrumb: labels.join(' / ') }]
  })
}

export function filterNavigationEntries(entries, query) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter((entry) => {
    const text = `${entry.breadcrumb} ${entry.id}`.toLocaleLowerCase()
    return terms.every((term) => text.includes(term))
  })
}
