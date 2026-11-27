/**
 * Excel 格式层的**字节工具**：只做「定长整数 / UTF-16 文本 / 拼接 / 逐字节比较」。
 *
 * ## 为什么自己写而不引 Buffer
 *
 * `Buffer` 是 Node/Bun 的扩展，浏览器侧没有；本包在功能包后端跑，但同一份代码
 * 也会被 `bun test`（Bun）与将来可能的浏览器侧预览（Excel 模板在线预览）用到。
 * `Uint8Array` 是唯一在两边同形的容器，`DataView` 是唯一在两边同形的多字节视图。
 *
 * 只覆盖 BIFF8 与 ZIP 真正用到的宽度：`u8` / `u16le` / `u32le` / `f64le`。
 * 大端一个都不需要 —— ZIP 是唯一 Big Endian 的地方（`writeZip` 直接写小端，
 * 那是 ZIP 规范里全是小端的部分），BIFF 也全是小端。
 */

/** 所有「输出字节」的公共形状。 */
export type Bytes = Uint8Array

/** 新建一个零填的字节块。 */
export function bytes(length: number): Uint8Array {
  return new Uint8Array(length)
}

/** UTF-8 编码（ZIP 里的 XML 与文件名）。 */
export function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

/** UTF-16LE 编码，**不含** BOM（BIFF8 的字符串体）。 */
export function utf16le(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 2)
  const view = new DataView(out.buffer)
  for (let index = 0; index < text.length; index += 1) {
    view.setUint16(index * 2, text.charCodeAt(index), true)
  }
  return out
}

/** 一个字节。 */
export function u8(value: number): Uint8Array {
  const out = new Uint8Array(1)
  out[0] = value & 0xff
  return out
}

/** 小端 16 位。 */
export function u16(value: number): Uint8Array {
  const out = new Uint8Array(2)
  new DataView(out.buffer).setUint16(0, value & 0xffff, true)
  return out
}

/** 小端 32 位。 */
export function u32(value: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value >>> 0, true)
  return out
}

/** 小端 64 位浮点（BIFF8 的 `NUMBER` 记录）。 */
export function f64(value: number): Uint8Array {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setFloat64(0, value, true)
  return out
}

/** 按序拼接。 */
export function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0
  for (const part of parts) {
    total += part.length
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** 小端读 16 位；越界时回 0（调用方自己判长度）。 */
export function readU16(view: DataView, offset: number): number {
  return offset + 2 <= view.byteLength ? view.getUint16(offset, true) : 0
}

/** 小端读 32 位；越界时回 0。 */
export function readU32(view: DataView, offset: number): number {
  return offset + 4 <= view.byteLength ? view.getUint32(offset, true) : 0
}

/** 小端读 64 位浮点；越界时回 0。 */
export function readF64(view: DataView, offset: number): number {
  return offset + 8 <= view.byteLength ? view.getFloat64(offset, true) : 0
}

/** 把一段字节当 `DataView` 用（不复制）。 */
export function viewOf(source: Uint8Array): DataView {
  return new DataView(source.buffer, source.byteOffset, source.byteLength)
}

/**
 * 从 `start` 起找第一次出现 `needle` 的下标；没有回 `-1`。
 *
 * ZIP 与 CFB 的读取都靠它定位签名：两边的「结构」都以魔术字节开头，
 * 而中间的偏移量必须**算**出来，不能猜。
 */
export function indexOfBytes(haystack: Uint8Array, needle: Uint8Array, start = 0): number {
  const first = needle[0]
  if (first === undefined || needle.length === 0) {
    return -1
  }
  const limit = haystack.length - needle.length
  for (let index = Math.max(0, start); index <= limit; index += 1) {
    if (haystack[index] !== first) {
      continue
    }
    let matched = true
    for (let offset = 1; offset < needle.length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) {
        matched = false
        break
      }
    }
    if (matched) {
      return index
    }
  }
  return -1
}

/** 字节序列是否以 `prefix` 开头。 */
export function startsWithBytes(source: Uint8Array, prefix: readonly number[]): boolean {
  if (source.length < prefix.length) {
    return false
  }
  return prefix.every((byte, index) => source[index] === byte)
}

/** UTF-16LE 解码（BIFF8 的字符串体；**不做** BOM 处理）。 */
export function decodeUtf16le(source: Uint8Array): string {
  const view = viewOf(source)
  let out = ''
  for (let offset = 0; offset + 2 <= source.length; offset += 2) {
    out += String.fromCharCode(view.getUint16(offset, true))
  }
  return out
}

/** UTF-8 解码（ZIP 里的 XML）。 */
export function decodeUtf8(source: Uint8Array): string {
  return new TextDecoder('utf-8').decode(source)
}

/** latin1 解码（ZIP 里的文件名在 ASCII 段）。 */
export function decodeLatin1(source: Uint8Array): string {
  let out = ''
  for (const byte of source) {
    out += String.fromCharCode(byte)
  }
  return out
}
