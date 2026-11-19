const DECIMAL_PATTERN = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/

/**
 * 定点形式允许补的最大零个数。
 *
 * 前导与尾随两侧共用这一个上限，所以切换点是对称的：`1e-20`（19 个前导零）仍是
 * `0.00000000000000000001`，`1e-21`（20 个）切到 `1e-21`；`1e19`（19 个尾随零）
 * 仍是 `10000000000000000000`，`1e20` 切到 `1e+20`。
 *
 * 之前下界写成 `decimalIndex >= -20`，比上界多让了一格：`1e-21` 会输出成
 * 20 个零加一位的 `0.000000000000000000001`，而 `1e+21` 已经是 `1e+21`，
 * 同一个实现里两个方向的取舍不一致，前端拿到的表示法取决于符号。
 */
const MAX_PLAIN_PADDING_ZEROS = 19n

/**
 * 按十进制词法精确规范化数值，避免先转成 JavaScript number 造成大数精度损失。
 * 普通范围输出定点形式，极大或极小的指数保留科学计数法。
 */
export function canonicalDecimal(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return null
    }
    return canonicalDecimal(String(value))
  }
  if (typeof value !== 'string') {
    return null
  }
  const match = DECIMAL_PATTERN.exec(value)
  if (match === null) {
    return null
  }
  const negative = match[1] === '-'
  const integerPart = match[2] ?? ''
  const fractionPart = match[3] ?? match[4] ?? ''
  const exponent = BigInt(match[5] ?? '0')
  const digitsWithLeadingZeros = integerPart + fractionPart
  const leadingZeroCount = digitsWithLeadingZeros.match(/^0*/)?.[0].length ?? 0
  const digits = digitsWithLeadingZeros.slice(leadingZeroCount).replace(/0+$/, '')
  if (digits.length === 0) {
    return '0'
  }
  const sign = negative ? '-' : ''
  const decimalIndex = BigInt(integerPart.length) + exponent - BigInt(leadingZeroCount)
  const plainLowerBound = -MAX_PLAIN_PADDING_ZEROS
  const plainUpperBound = BigInt(digits.length) + MAX_PLAIN_PADDING_ZEROS
  if (decimalIndex >= plainLowerBound && decimalIndex <= plainUpperBound) {
    return `${sign}${plainDecimal(digits, decimalIndex)}`
  }
  const mantissa = `${digits[0]}${digits.length === 1 ? '' : `.${digits.slice(1)}`}`
  const scientificExponent = decimalIndex - 1n
  const exponentSign = scientificExponent >= 0 ? '+' : ''
  return `${sign}${mantissa}e${exponentSign}${scientificExponent}`
}

function plainDecimal(digits: string, decimalIndex: bigint): string {
  if (decimalIndex <= 0n) {
    return `0.${'0'.repeat(Number(-decimalIndex))}${digits}`
  }
  if (decimalIndex >= BigInt(digits.length)) {
    return `${digits}${'0'.repeat(Number(decimalIndex) - digits.length)}`
  }
  const splitIndex = Number(decimalIndex)
  return `${digits.slice(0, splitIndex)}.${digits.slice(splitIndex)}`
}
