import { PlcError } from "../shared/errors.ts"

/**
 * 报文构造器。PLC 帧全是「定长头 + 变长体」，手写 `Buffer.alloc` + 一堆
 * `writeUInt16BE(x, 4)` 是最容易写错偏移的地方，所以统一走这里：
 * 偏移由追加顺序决定，写完 `toBytes()` 一次定型。
 */
export class FrameBuilder {
  private readonly parts: number[] = []

  u8(value: number): this {
    this.parts.push(value & 0xff)
    return this
  }

  /** 多个字节，直接展开。 */
  u8s(...values: readonly number[]): this {
    for (const value of values) this.parts.push(value & 0xff)
    return this
  }

  u16be(value: number): this {
    this.parts.push((value >>> 8) & 0xff, value & 0xff)
    return this
  }

  u16le(value: number): this {
    this.parts.push(value & 0xff, (value >>> 8) & 0xff)
    return this
  }

  u32be(value: number): this {
    this.parts.push(
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff,
    )
    return this
  }

  bytes(data: Uint8Array): this {
    for (const byte of data) this.parts.push(byte)
    return this
  }

  /** ASCII 文本（Modbus ASCII / 三菱 ASCII 帧用）。 */
  ascii(text: string): this {
    for (let i = 0; i < text.length; i += 1) this.parts.push(text.charCodeAt(i) & 0xff)
    return this
  }

  /** 补 0 到 `size` 字节。 */
  pad(size: number): this {
    while (this.parts.length < size) this.parts.push(0)
    return this
  }

  get length(): number {
    return this.parts.length
  }

  toBytes(): Uint8Array {
    return Uint8Array.from(this.parts)
  }
}

/**
 * 报文读取器。所有 `u16be()` 之类都做越界检查 —— 现场最常见的故障是
 * 「设备回了一个短帧」，没有检查就会读成 `NaN`/`undefined` 再一路带进业务值。
 */
export class FrameReader {
  private offset = 0

  constructor(private readonly source: Uint8Array) {}

  get position(): number {
    return this.offset
  }

  get remaining(): number {
    return this.source.length - this.offset
  }

  private take(count: number): number {
    if (this.offset + count > this.source.length) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `报文长度不足：偏移 ${this.offset} 需要 ${count} 字节，实际总共 ${this.source.length}`,
        detail: { offset: this.offset, count, length: this.source.length },
      })
    }
    this.offset += count
    return this.offset - count
  }

  u8(): number {
    return this.source[this.take(1)]!
  }

  u16be(): number {
    const at = this.take(2)
    return (this.source[at]! << 8) | this.source[at + 1]!
  }

  u16le(): number {
    const at = this.take(2)
    return this.source[at]! | (this.source[at + 1]! << 8)
  }

  u32be(): number {
    const at = this.take(4)
    return (
      ((this.source[at]! << 24) |
        (this.source[at + 1]! << 16) |
        (this.source[at + 2]! << 8) |
        this.source[at + 3]!) >>>
      0
    )
  }

  readBytes(count: number): Uint8Array {
    const at = this.take(count)
    return this.source.slice(at, at + count)
  }

  /** 读到末尾。 */
  rest(): Uint8Array {
    return this.source.slice(this.offset)
  }

  ascii(count: number): string {
    return String.fromCharCode(...this.readBytes(count))
  }

  skip(count: number): this {
    this.take(count)
    return this
  }

  /** 断言剩余长度恰好为 0，用于「多一个字节就说明帧错了」的协议。 */
  expectEnd(label: string): void {
    if (this.remaining !== 0) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `${label} 报文长度不符：多出 ${this.remaining} 字节`,
      })
    }
  }
}

/** 断言最小长度（不做偏移，只用于入口预检）。 */
export function expectLength(bytes: Uint8Array, min: number, label: string): Uint8Array {
  if (bytes.length < min) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `${label} 报文长度不足：${bytes.length} < ${min}`,
      detail: { label, length: bytes.length, min },
    })
  }
  return bytes
}

/** 断言最小长度并返回前 `min` 字节之后的其余部分。 */
export function skipBytes(bytes: Uint8Array, count: number): Uint8Array {
  return bytes.subarray(count)
}

export function bytesToAscii(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes)
}

export function asciiToBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0xff
  return out
}

/** Modbus RTU 的 CRC16（多项式 0xA001，初值 0xFFFF，低字节在前）。 */
export function crc16Modbus(bytes: Uint8Array): Uint8Array {
  let crc = 0xffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1
    }
  }
  return Uint8Array.of(crc & 0xff, (crc >>> 8) & 0xff)
}

/** Modbus ASCII 的 LRC：所有字节求和取二进制补码，输出两位大写十六进制。 */
export function lrcModbus(bytes: Uint8Array): string {
  let sum = 0
  for (const byte of bytes) sum = (sum + byte) & 0xff
  const lrc = (0x100 - sum) & 0xff
  return lrc.toString(16).toUpperCase().padStart(2, "0")
}

/** 两位十六进制（大写）。Modbus ASCII / 三菱 ASCII 都是这种编码。 */
export function toHexUpper(bytes: Uint8Array): string {
  let out = ""
  for (const byte of bytes) out += byte.toString(16).toUpperCase().padStart(2, "0")
  return out
}

/** 解析两位一组的十六进制文本；奇数长度与非十六进制字符都算协议错。 */
export function fromHexUpper(text: string): Uint8Array {
  if (text.length % 2 !== 0) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `十六进制文本长度为奇数：${text.length}`,
    })
  }
  const out = new Uint8Array(text.length / 2)
  for (let i = 0; i < out.length; i += 1) {
    const pair = text.slice(i * 2, i * 2 + 2)
    // `parseInt` 会接受 "0G"/"G1" 这类前缀片段（解析到一半停下），必须先用正则卡死。
    if (!/^[0-9A-Fa-f]{2}$/u.test(pair)) {
      throw new PlcError({ code: "PROTOCOL_ERROR", message: `非法十六进制片段：${pair}` })
    }
    out[i] = Number.parseInt(pair, 16)
  }
  return out
}
