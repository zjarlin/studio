/**
 * 规则求值用的精确十进制词法。
 *
 * 规则事实来自两条链路：JSON 里的 `number`（已经是 IEEE-754 双精度）与数据库 /
 * 事件载荷里的十进制文本（可能是 19 位 bigint 或高精度 numeric）。`GT` / `LT`
 * 这类比较若先把文本转成 JS `number`，`9007199254740993` 会与
 * `9007199254740992` 相等，`9223372036854775807` 会舍成 `9223372036854776000`，
 * 规则就会漏报或误报。这里只解析十进制文本，不引入数值库，也不做二进制浮点运算。
 *
 * 规范化结果用于比较与投影：
 * - 去掉符号零、前导零与尾随零；
 * - 用 `sign + digits + exponent` 表示成 `digits × 10^exponent`；
 * - 不设置有效位数上限，超长文本按原值比较。
 */
import { jsonTokenText } from '@zjarlin/platform-wire/backend'

export interface DecimalLiteral {
  /** -1 / 0 / 1；零的符号恒为 0，`-0` 与 `0` 相等。 */
  readonly sign: -1 | 0 | 1
  /** 去掉前导零与尾随零后的十进制数字；零为空串。 */
  readonly digits: string
  /** `digits × 10^exponent` 中的十进制指数；零为 0。 */
  readonly exponent: bigint
}

/** 十进制文本：可选符号、整数/小数、可选指数。不接收 `Infinity` / `NaN` / `0x10`。 */
const DECIMAL_PATTERN = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/

/**
 * 把 `number`、十进制文本或 JSON 原文保真标记解析成精确十进制。
 *
 * `number` 先按 ECMAScript 的最短往返表示转换（`String(0.1) === '0.1'`），
 * 因此 JSON 输入 `0.1` 与文本 `"0.1"` 得到同一个值。非有限数与非十进制文本返回
 * `null`，调用方据此保持「无法数值比较」的旧语义。
 */
export function parseDecimal(value: unknown): DecimalLiteral | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? parseDecimalText(String(value)) : null
  }
  if (typeof value === 'string') {
    return parseDecimalText(value)
  }
  // 读库后的 19 位整数是 `JSON.rawJSON` 标记，原文仍应参与精确比较。
  const token = jsonTokenText(value)
  return token === undefined ? null : parseDecimalText(token)
}

/** 比较两个十进制值：`a < b` → 负数，相等 → 0，`a > b` → 正数。 */
export function compareDecimal(a: DecimalLiteral, b: DecimalLiteral): number {
  if (a.sign !== b.sign) return a.sign < b.sign ? -1 : 1
  if (a.sign === 0) return 0
  const magnitude = compareMagnitude(a, b)
  if (magnitude === 0) return 0
  return a.sign < 0 ? -magnitude : magnitude
}

/**
 * 把一个十进制值投影成告警列使用的文本。
 *
 * 普通范围使用定点写法（与 Java `BigDecimal.toPlainString()` 一致），避免
 * `1e+21` 这种指数形式；超出可安全平铺的范围时保留规范化的科学计数法，
 * 但不经过 `Number()`，因此不会丢失有效数字。
 */
export function decimalTextOf(value: unknown): string | null {
  const decimal = parseDecimal(value)
  if (decimal === null) return null
  if (decimal.sign === 0) return '0'
  const sign = decimal.sign < 0 ? '-' : ''
  const digits = decimal.digits
  const decimalIndex = decimal.exponent + BigInt(digits.length)
  // 与 runtime-crud 的 `canonicalDecimal()` 采用同一条平铺边界：两侧各允许 19 个
  // 补零，超过就切到科学计数法。这样同一份值在规则告警与 CRUD 响应里不会出现
  // 两种极端表示法。
  const plainLowerBound = -19n
  const plainUpperBound = BigInt(digits.length) + 19n
  if (decimalIndex >= plainLowerBound && decimalIndex <= plainUpperBound) {
    // 进入这个分支后指数已收敛到「≤ 19 个补零」或「≤ digits.length」；
    // 下面的 `Number()` 只换算 repeat / slice 的字符串下标，不参与数值比较。
    if (decimalIndex <= 0n) {
      return `${sign}0.${'0'.repeat(Number(-decimalIndex))}${digits}`
    }
    if (decimalIndex >= BigInt(digits.length)) {
      return `${sign}${digits}${'0'.repeat(Number(decimalIndex) - digits.length)}`
    }
    const split = Number(decimalIndex)
    return `${sign}${digits.slice(0, split)}.${digits.slice(split)}`
  }
  const mantissa = digits.length === 1 ? digits : `${digits[0]}.${digits.slice(1)}`
  const scientificExponent = decimalIndex - 1n
  return `${sign}${mantissa}e${scientificExponent >= 0 ? '+' : ''}${scientificExponent}`
}

function parseDecimalText(input: string): DecimalLiteral | null {
  const text = input.trim()
  if (text === '') return null
  const match = DECIMAL_PATTERN.exec(text)
  if (match === null) return null

  const negative = match[1] === '-'
  const integerPart = match[2] ?? ''
  const fractionPart = match[3] ?? match[4] ?? ''
  let exponent: bigint
  try {
    exponent = BigInt(match[5] ?? '0')
  } catch {
    // 指数位数本身可能超出 `BigInt` 的可表示长度；这不是业务数值。
    return null
  }

  const rawDigits = integerPart + fractionPart
  const firstNonZero = rawDigits.search(/[1-9]/)
  if (firstNonZero < 0) return { sign: 0, digits: '', exponent: 0n }

  const withoutLeadingZeros = rawDigits.slice(firstNonZero)
  const digits = withoutLeadingZeros.replace(/0+$/, '')
  // `digits × 10^exponent`：小数点原本位于整数部分之后，去掉前导零会让小数点
  // 左移 `firstNonZero` 位；再去掉尾随零会让指数增加相应位数。
  const decimalIndex = BigInt(integerPart.length) + exponent - BigInt(firstNonZero)
  return {
    sign: negative ? -1 : 1,
    digits,
    exponent: decimalIndex - BigInt(digits.length),
  }
}

function compareMagnitude(a: DecimalLiteral, b: DecimalLiteral): number {
  // `digits × 10^exponent` 的数量级 = digits.length + exponent。
  const aMagnitude = BigInt(a.digits.length) + a.exponent
  const bMagnitude = BigInt(b.digits.length) + b.exponent
  if (aMagnitude !== bMagnitude) return aMagnitude < bMagnitude ? -1 : 1
  // 数量级相同就比较有效数字；缺位补零，不能把短串直接判小。
  const width = Math.max(a.digits.length, b.digits.length)
  const aDigits = a.digits.padEnd(width, '0')
  const bDigits = b.digits.padEnd(width, '0')
  if (aDigits === bDigits) return 0
  return aDigits < bDigits ? -1 : 1
}
