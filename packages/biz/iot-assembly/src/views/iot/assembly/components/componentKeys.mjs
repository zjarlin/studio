/**
 * 实例键的自动生成规则。
 *
 * 组件键由服务端按「协议 + 物模型」派生（见后端 `componentKey`），前端只负责在同一组件键下
 * 取最小空闲序号（`instance1`、`instance2`）。完整点位键是 `组件键.实例键.属性键`。
 */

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

