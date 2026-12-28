/** 协议帧共用的字节工具。不依赖 Node API，浏览器与测试都能调用。 */

export function checksum8(bytes: Uint8Array, end = bytes.length): number {
  let sum = 0
  for (let index = 0; index < end; index += 1) sum = (sum + (bytes[index] ?? 0)) & 0xff
  return sum
}

export function hexOf(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function bytesOfHex(text: string): Uint8Array {
  const clean = text.replace(/\s+/g, '')
  if (clean.length % 2 !== 0) throw new Error('十六进制长度必须为偶数')
  const out = new Uint8Array(clean.length / 2)
  for (let index = 0; index < out.length; index += 1) {
    const byte = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16)
    if (Number.isNaN(byte)) throw new Error('十六进制含非法字符')
    out[index] = byte
  }
  return out
}

export function readU16Le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)
}

export function writeU16Le(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff
  bytes[offset + 1] = (value >> 8) & 0xff
}

export function asciiUntilZero(bytes: Uint8Array): string {
  let end = bytes.length
  for (let index = 0; index < bytes.length; index += 1) {
    if ((bytes[index] ?? 0) === 0) {
      end = index
      break
    }
  }
  return new TextDecoder('ascii').decode(bytes.subarray(0, end)).trim()
}

export function decodeText(bytes: Uint8Array): string {
  let end = bytes.length
  while (end > 0 && (bytes[end - 1] === 0 || bytes[end - 1] === 0x20)) end -= 1
  let start = 0
  while (start < end && bytes[start] === 0) start += 1
  if (start >= end) return ''
  const slice = bytes.subarray(start, end)
  // 消防主机厂家位置信息编码不统一：先按 UTF-8 严格校验，不合法再按 GBK 解。
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(slice).replace(/\u0000/g, '').trim()
  } catch {
    try {
      return new TextDecoder('gbk').decode(slice).replace(/\u0000/g, '').trim()
    } catch {
      return new TextDecoder('utf-8', { fatal: false }).decode(slice).replace(/\u0000/g, '').trim()
    }
  }
}

/** 二进制年月日时分秒。年份为 2000+YY；全 0 视为缺失。 */
export function decodeBinaryTime(bytes: Uint8Array, offset: number): string | undefined {
  const year = bytes[offset] ?? 0
  const month = bytes[offset + 1] ?? 0
  const day = bytes[offset + 2] ?? 0
  const hour = bytes[offset + 3] ?? 0
  const minute = bytes[offset + 4] ?? 0
  const second = bytes[offset + 5] ?? 0
  if (year + month + day + hour + minute + second === 0) return undefined
  const fullYear = year >= 100 ? year : 2000 + year
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${fullYear}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}`
}

export function encodeBinaryTime(date: Date): Uint8Array {
  return new Uint8Array([
    date.getFullYear() % 100,
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
  ])
}
