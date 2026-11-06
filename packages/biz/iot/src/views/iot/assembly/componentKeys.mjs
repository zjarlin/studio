/**
 * 组件键与实例键的自动生成规则。
 *
 * 组件键跟随模型键（`meter`、`aik1000-di24-gateway`），实例键在同组件键下取最小空闲序号
 * （`instance1`、`instance2`）。完整点位键是 `组件键.实例键.属性键`，所以两者都不能含点。
 */

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/

/**
 * 把模型键清洗成合法组件键：非法字符转下划线，去掉开头的连字符，非字母开头补下划线。
 * @param {string | undefined} modelKey
 * @param {string} fallback 模型未选或清洗后为空时使用
 */
export function componentKeyFromModel(modelKey, fallback = 'component') {
  const source = String(modelKey ?? '').trim()
  if (!source) return fallback
  // 每个非法字符单独换成下划线，保留「像原来一样」的分隔感，但不会出现连续分隔符。
  let key = source
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[-_]+/, '')
  if (!key) return fallback
  if (!/^[A-Za-z_]/.test(key)) key = `_${key}`
  key = key.slice(0, 64)
  return IDENTIFIER.test(key) ? key : fallback
}

/**
 * 同一组件键下最小的空闲实例键；已存在的 `meter.instance1` 会让新实例变成 `instance2`。
 * @param {string} componentKey
 * @param {string[]} existingKeys 形如 [`meter.instance1`, `meter.instance2`]
 */
export function nextInstanceKey(componentKey, existingKeys = []) {
  const used = new Set((existingKeys || []).map((key) => String(key)))
  let index = 1
  while (used.has(`${componentKey}.instance${index}`)) index += 1
  return `instance${index}`
}
