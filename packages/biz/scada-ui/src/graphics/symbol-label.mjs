/**
 * 图元节点的显示名称。
 *
 * 系统图元有 `symbols.<code>` 词条；项目图元没有词条，只有图元自己的名称。
 * 两者都取不到时才退回标识本身——绝不把 `symbols.custom_1` 这种 i18n key
 * 写进图纸的 label，画布上出现 key 等于把实现细节暴露给现场用户。
 *
 * `hasKey` 传入 i18n 的 `te`，用于区分「词条存在」与「取到的是 key 本身」，
 * 也让缺词条时不产生 missing-key 警告。
 */
export function defaultSymbolLabel(code, definition, translate, hasKey) {
  const key = 'symbols.' + code
  const known =
    typeof hasKey === 'function'
      ? hasKey(key)
      : typeof translate === 'function' && translate(key) !== key
  if (known && typeof translate === 'function') {
    return translate(key)
  }
  const name = definition?.name
  return typeof name === 'string' && name.trim() ? name.trim() : code
}

/**
 * 修复历史图纸：早期版本用 `t('symbols.' + code)` 直接当默认名称，项目图元
 * 缺词条时就把 key 原样存进了 label。载入时把空名称与 key 名称换成可读名称，
 * 用户自己改过的名称原样保留。
 */
export function repairSymbolLabel(label, code, definition, translate, hasKey) {
  if (typeof label !== 'string' || !label.trim() || label === 'symbols.' + code) {
    return defaultSymbolLabel(code, definition, translate, hasKey)
  }
  return label
}
