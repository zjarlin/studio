import { PlcError } from "../../../shared/errors.ts"

/**
 * 表计协议共用的 BCD 编解码（DL/T 645 与 CJ/T 188 同一套）。
 *
 * 只放**两个协议都一样**的部分：压缩 BCD、字节序方向、越界判定。
 * 帧结构、控制码、地址域长度都不同，各自留在自己的目录里。
 *
 * 这里的字节序一律是「低字节在前」（两个标准的线路顺序），转换到大端是交给
 * 连接层 `dataFormat: ABCD` 的事，不在这里再翻一次。
 */

/**
 * 压缩 BCD → 整数。
 *
 * 每个半字节都校验 ≤ 9：总线噪声最常把 BCD 打成 `0xFA` 这种形状，
 * 不校验就会读出一个「看着合理、其实差一位」的数值。
 */
export function bcdToBigInt(bytes: Uint8Array): bigint {
  let value = 0n
  for (let index = bytes.length - 1; index >= 0; index -= 1) {
    const byte = bytes[index] ?? 0
    const high = (byte >> 4) & 0x0f
    const low = byte & 0x0f
    if (high > 9 || low > 9) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `非法 BCD 码 0x${byte.toString(16).toUpperCase().padStart(2, "0")}（偏移 ${index}）`,
        detail: { byte, offset: index },
      })
    }
    value = value * 100n + BigInt(high * 10 + low)
  }
  return value
}

/** 整数 → 大端字节（连接层的 `dataFormat` 默认 ABCD）。放不下就报错，不静默截断。 */
export function bigIntToBytes(value: bigint, size: number): Uint8Array {
  if (size <= 0) {
    throw new PlcError({ code: "INVALID_VALUE", message: `字节宽度必须大于 0：${size}` })
  }
  const limit = 1n << BigInt(size * 8)
  if (value >= limit || value < 0n) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `数值 ${value.toString()} 超出 ${size} 字节范围，请把点位类型改宽（如 INT64）`,
      detail: { value: value.toString(), size },
    })
  }
  const out = new Uint8Array(size)
  let rest = value
  for (let index = size - 1; index >= 0; index -= 1) {
    out[index] = Number(rest & 0xffn)
    rest >>= 8n
  }
  return out
}

/** 整数 → 压缩 BCD，**低字节在前**（写报文的数值域）。 */
export function bigIntToBcdBytes(value: bigint, size: number): Uint8Array {
  const out = new Uint8Array(size)
  let rest = value
  for (let index = 0; index < size; index += 1) {
    const pair = Number(rest % 100n)
    rest /= 100n
    out[index] = (((pair / 10) | 0) << 4) | (pair % 10)
  }
  if (rest !== 0n) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `数值 ${value.toString()} 超出 ${size} 字节 BCD 范围`,
      detail: { value: value.toString(), size },
    })
  }
  return out
}

/** 大端字节 → 整数（写请求的 payload 用）。 */
export function bytesToBigInt(bytes: Uint8Array): bigint {
  let value = 0n
  for (const byte of bytes) value = (value << 8n) | BigInt(byte)
  return value
}
