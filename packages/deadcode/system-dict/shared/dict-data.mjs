/**
 * 把后端精简字典（`/system/dict-data/simple-list` 的行）转成显示层结构：
 * `Map<dictType, DictDataType[]>`。数据异常时返回空 Map 而不是抛错 —— 字典拉取失败
 * 不该让页面整体不可用。
 *
 * 这里是**字典领域**的唯一实现：`system-dict` 的前端 store、宿主导航的字典刷新、
 * 页面图元的独立引导脚本都用它，不再各写一份分组逻辑。
 */
export function parseDictDataList(value) {
  const grouped = new Map()
  if (!Array.isArray(value)) {
    return grouped
  }
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const dictType = typeof item.dictType === 'string' ? item.dictType.trim() : ''
    if (!dictType) {
      continue
    }
    const options = grouped.get(dictType) ?? []
    options.push({
      dictType,
      label: String(item.label ?? ''),
      value: item.value,
      colorType: typeof item.colorType === 'string' ? item.colorType : '',
      cssClass: typeof item.cssClass === 'string' ? item.cssClass : ''
    })
    grouped.set(dictType, options)
  }
  return grouped
}
