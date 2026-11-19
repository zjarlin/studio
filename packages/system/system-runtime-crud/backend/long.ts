const LONG_MAX_MAGNITUDE = '9223372036854775807'
const LONG_MIN_MAGNITUDE = '9223372036854775808'
const INTEGER_PATTERN = /^[+-]?\d+$/

/**
 * 把输入规范化为有符号 64 位整数字符串。
 *
 * JavaScript number 只接受安全整数，避免把已经舍入的 JSON 数字当成精确输入；
 * 字符串按十进制词法逐位校验，不经过浮点转换，因此可以保留完整 Long 范围。
 */
export function canonicalLong(value: unknown): string | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) ? String(value) : null
  }
  if (typeof value !== 'string' || !INTEGER_PATTERN.test(value)) {
    return null
  }

  const negative = value.startsWith('-')
  const unsigned = value.replace(/^[+-]/, '')
  const digits = unsigned.replace(/^0+/, '') || '0'
  if (digits === '0') {
    return '0'
  }

  const magnitudeLimit = negative ? LONG_MIN_MAGNITUDE : LONG_MAX_MAGNITUDE
  if (!withinMagnitude(digits, magnitudeLimit)) {
    return null
  }
  return `${negative ? '-' : ''}${digits}`
}

function withinMagnitude(digits: string, limit: string): boolean {
  if (digits.length !== limit.length) {
    return digits.length < limit.length
  }
  return digits <= limit
}
