/**
 * 通知策略与通知组成员表单的主键文本。
 *
 * 这些编号是 19 位雪花号，浏览器里的 `number` 早已越过安全整数范围。选择器、
 * 回显和提交链路只接受十进制字符串；本模块不调用 `Number()`，也不把超过安全
 * 整数范围的数值再转回字符串。
 */

const POSITIVE_DECIMAL = /^[1-9]\d*$/

/** 正十进制主键 → 原文；空白、零、负数、小数与不安全数值都视为无效。 */
export function positiveDecimalIdText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const text = value.trim()
    return POSITIVE_DECIMAL.test(text) ? text : undefined
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return String(value)
  }
  return undefined
}

/** 主键数组 → 去噪后的十进制字符串数组；不接受整数组本身是 JSON 文本。 */
export function stringIdsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const ids: string[] = []
  for (const item of value) {
    const id = positiveDecimalIdText(item)
    if (id !== undefined) ids.push(id)
  }
  return ids
}
