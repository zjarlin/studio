import { jsonTokenText, rawJsonNumber } from '../../../../../shared/json-token.ts'

/**
 * 事件阈值的数字编辑判据。
 *
 * 19 位整数经 `Number(...)` 会变成相邻 double，所以 `el-input-number` 不能直接
 * 承载这类值。普通安全整数仍走数值控件；超出安全范围（含保真标记承载的原文）
 * 改走文本框，用户输入按 JSON 数字字面量原样交回，不经 `Number()` 中转。
 */
export interface NumericText {
  /** 是否是「按文本编辑」的数值。 */
  readonly text: boolean
  /** 控件里显示的文本。 */
  readonly value: string
}

const INTEGER_TOKEN = /^-?\d+$/
const DECIMAL_TOKEN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

/** 解析用户输入的一个 JSON 数字字面量；非法输入返回 undefined。 */
export function numericTokenValue(text: string): unknown {
  const trimmed = text.trim()
  if (!DECIMAL_TOKEN.test(trimmed)) return undefined
  if (!INTEGER_TOKEN.test(trimmed)) return Number(trimmed)
  if (trimmed.length > 16) {
    // 超出安全整数范围：用 `JSON.rawJSON` 标记保留原文。标记序列化时写出裸数字
    // （不是字符串），因此接口上的 `value: Any` 类型不变。
    return rawJsonNumber(trimmed) ?? trimmed
  }
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) ? parsed : (rawJsonNumber(trimmed) ?? trimmed)
}

/**
 * 数值控件该显示什么：安全整数交给数值控件，其余按原文交给文本框。
 *
 * `exactText` 来自解析旁表（`exactIntegerTextAt(父容器, 槽位)`）。超出安全整数
 * 范围的 `number` 已经丢了原文，只有旁表还记着它；不传这一项就会把舍入值显示
 * 给用户，用户一保存就把它当成新阈值。
 */
export function numericTextOf(value: unknown, exactText?: string): NumericText | undefined {
  const token = jsonTokenText(value)
  if (token !== undefined) return { text: true, value: token }
  if (typeof value === 'bigint') return { text: true, value: value.toString() }
  if (typeof value === 'string' && DECIMAL_TOKEN.test(value.trim())) {
    return { text: true, value: value.trim() }
  }
  if (typeof value !== 'number') return undefined
  if (!Number.isFinite(value)) return undefined
  if (Number.isSafeInteger(value)) return { text: false, value: String(value) }
  if (exactText !== undefined && INTEGER_TOKEN.test(exactText)) {
    return { text: true, value: exactText }
  }
  return { text: true, value: String(value) }
}
