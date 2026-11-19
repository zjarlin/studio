const DECIMAL_PATTERN = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/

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
  const plainLowerBound = -20n
  const plainUpperBound = BigInt(digits.length + 20)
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
