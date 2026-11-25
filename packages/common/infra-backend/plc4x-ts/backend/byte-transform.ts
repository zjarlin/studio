import { DEFAULT_DATA_FORMATS, type PlcDataFormat } from "../shared/byte-order.ts"
import { PlcError } from "../shared/errors.ts"
import type { PlcDataType, PlcScalar } from "../shared/types.ts"

/**
 * 数据类型在报文里的字节宽度（单元素）。
 *
 * `bool` 单列为 1：**位读一律按「一字节一位、bit0 表示真假」返回**，
 * 由驱动负责把协议原始打包（Modbus 线圈 8 位一字节、三菱 0x10/0x11 半字节）
 * 拆成这种形式。这样上层解码只有一条路径，不用认识每个协议的位打包怪癖。
 */
export function scalarByteWidth(type: PlcDataType): number {
  switch (type) {
    case "bool":
    case "byte":
    case "string":
    case "bytes":
      return 1
    case "int16":
    case "uint16":
      return 2
    case "int32":
    case "uint32":
    case "float":
      return 4
    case "int64":
    case "uint64":
    case "double":
      return 8
  }
}

/**
 * 按 `format` 重排字节，得到**小端序列**。
 *
 * 与上游 `ByteTransform.order()` 逐分支等价（这是能接手既有现场点表的前提），
 * 区别只是索引访问补了非空断言：`chunk` 的长度由循环步长保证，不会缺项。
 */
export function reorderBytes(bytes: Uint8Array, width: number, format: PlcDataFormat): Uint8Array {
  if (width !== 2 && width !== 4 && width !== 8) return bytes.slice()
  const out = new Uint8Array(bytes.length)
  for (let i = 0; i + width <= bytes.length; i += width) {
    const chunk = bytes.subarray(i, i + width)
    const ordered = reorderChunk(chunk, width, format)
    out.set(ordered, i)
  }
  // 尾部不足一个 chunk 的（不应出现）原样拷贝，避免静默丢失字节。
  out.set(
    bytes.subarray(bytes.length - (bytes.length % width)),
    bytes.length - (bytes.length % width),
  )
  return out
}

function reorderChunk(chunk: Uint8Array, width: number, format: PlcDataFormat): Uint8Array {
  // 长度已由调用方按 width 切好；这里的索引一定存在。
  const b0 = chunk[0]!
  const b1 = chunk[1]!
  if (width === 2) {
    switch (format) {
      case "ABCD":
      case "CDAB":
        return Uint8Array.of(b1, b0)
      case "BADC":
      case "DCBA":
        return Uint8Array.of(b0, b1)
    }
  }
  const b2 = chunk[2]!
  const b3 = chunk[3]!
  if (width === 4) {
    switch (format) {
      case "ABCD":
        return Uint8Array.of(b3, b2, b1, b0)
      case "BADC":
        return Uint8Array.of(b2, b3, b0, b1)
      case "CDAB":
        return Uint8Array.of(b1, b0, b3, b2)
      case "DCBA":
        return Uint8Array.of(b0, b1, b2, b3)
    }
  }
  const b4 = chunk[4]!
  const b5 = chunk[5]!
  const b6 = chunk[6]!
  const b7 = chunk[7]!
  switch (format) {
    case "ABCD":
      return Uint8Array.of(b7, b6, b5, b4, b3, b2, b1, b0)
    case "BADC":
      return Uint8Array.of(b6, b7, b4, b5, b2, b3, b0, b1)
    case "CDAB":
      return Uint8Array.of(b1, b0, b3, b2, b5, b4, b7, b6)
    case "DCBA":
      return Uint8Array.of(b0, b1, b2, b3, b4, b5, b6, b7)
  }
}

function view(bytes: Uint8Array, offset: number, width: number, format: PlcDataFormat): DataView {
  const ordered = reorderBytes(bytes.subarray(offset, offset + width), width, format)
  return new DataView(ordered.buffer, ordered.byteOffset, ordered.byteLength)
}

function need(bytes: Uint8Array, offset: number, width: number): void {
  if (offset < 0 || offset + width > bytes.length) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `报文长度不足：需要 ${offset + width} 字节，实际 ${bytes.length}`,
      detail: { offset, width, length: bytes.length },
    })
  }
}

/** 解一个标量。`offset` 是相对于 `bytes` 起点的字节偏移。 */
export function decodeScalar(
  type: PlcDataType,
  bytes: Uint8Array,
  offset: number,
  format: PlcDataFormat,
): PlcScalar {
  if (type === "string" || type === "bytes") {
    throw new PlcError({ code: "INTERNAL", message: `${type} 类型请用 decodeBytes/decodeString` })
  }
  if (type === "bool") {
    need(bytes, offset, 1)
    return (bytes[offset]! & 0x01) !== 0
  }
  const width = scalarByteWidth(type)
  need(bytes, offset, width)
  if (type === "byte") return bytes[offset]!
  const dv = view(bytes, offset, width, format)
  switch (type) {
    case "int16":
      return dv.getInt16(0, true)
    case "uint16":
      return dv.getUint16(0, true)
    case "int32":
      return dv.getInt32(0, true)
    case "uint32":
      return dv.getUint32(0, true)
    case "float":
      return dv.getFloat32(0, true)
    case "double":
      return dv.getFloat64(0, true)
    case "int64":
      return dv.getBigInt64(0, true)
    case "uint64":
      return dv.getBigUint64(0, true)
  }
}

/** 解 `length` 个同类标量。 */
export function decodeArray(
  type: PlcDataType,
  bytes: Uint8Array,
  length: number,
  format: PlcDataFormat,
): PlcScalar[] {
  const width = scalarByteWidth(type)
  const out: PlcScalar[] = []
  for (let i = 0; i < length; i += 1) out.push(decodeScalar(type, bytes, i * width, format))
  return out
}

function assertRange(name: string, value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `${name} 超出范围：${value}（允许 ${min}..${max}）`,
      detail: { name, value, min, max },
    })
  }
}

/**
 * 把一个标量编码成协议字节（已按 `format` 重排，可直接写进报文）。
 *
 * 写入侧的值域校验放在这里：让「写入 70000 到 UInt16」在发报文前就变成
 * `INVALID_VALUE`，而不是让设备回一个看不懂的异常码。
 */
export function encodeScalar(
  type: PlcDataType,
  value: PlcScalar,
  format: PlcDataFormat,
): Uint8Array {
  const width = scalarByteWidth(type)
  const raw = new Uint8Array(width)
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  switch (type) {
    case "bool": {
      if (typeof value !== "boolean") {
        throw new PlcError({
          code: "INVALID_VALUE",
          message: `bool 类型需要布尔值：${String(value)}`,
        })
      }
      raw[0] = value ? 0x01 : 0x00
      break
    }
    case "byte": {
      const n = asNumber(value, "byte")
      assertRange("byte", n, 0, 255)
      raw[0] = n
      break
    }
    case "string":
    case "bytes":
      throw new PlcError({
        code: "INTERNAL",
        message: `${type} 类型请用 encodeString/encodeBytes`,
      })
    case "int16":
      dv.setInt16(0, checkedInteger(value, type), true)
      break
    case "uint16":
      dv.setUint16(0, checkedInteger(value, type), true)
      break
    case "int32":
      dv.setInt32(0, checkedInteger(value, type), true)
      break
    case "uint32":
      dv.setUint32(0, checkedInteger(value, type), true)
      break
    case "float": {
      const n = asNumber(value, type)
      if (!Number.isFinite(n)) {
        throw new PlcError({ code: "INVALID_VALUE", message: `float 值非有限数：${n}` })
      }
      dv.setFloat32(0, n, true)
      break
    }
    case "double": {
      const n = asNumber(value, type)
      if (!Number.isFinite(n)) {
        throw new PlcError({ code: "INVALID_VALUE", message: `double 值非有限数：${n}` })
      }
      dv.setFloat64(0, n, true)
      break
    }
    case "int64":
      dv.setBigInt64(0, checkedBigInt(value, type), true)
      break
    case "uint64":
      dv.setBigUint64(0, checkedBigInt(value, type), true)
      break
  }
  return reorderBytes(raw, width, format)
}

/**
 * 整数类型的值域。`DataView.setUint16(0, 70000)` 会静默截断成 4464，
 * 所以编码前必须自己拦一次 —— 现场「写 100.0 结果设备收到 44」就是这类问题。
 */
const INTEGER_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  int16: [-32768, 32767],
  uint16: [0, 65535],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
}

function asNumber(value: PlcScalar, type: PlcDataType): number {
  if (typeof value !== "number") {
    throw new PlcError({ code: "INVALID_VALUE", message: `${type} 类型需要数字：${String(value)}` })
  }
  return value
}

function checkedInteger(value: PlcScalar, type: PlcDataType): number {
  const number = asNumber(value, type)
  const range = INTEGER_RANGES[type]
  if (range === undefined) return number
  assertRange(type, number, range[0], range[1])
  return number
}

/** 64 位同样要拦：`setBigInt64` 对越界值会抛原生 RangeError，错误类型对不上。 */
function checkedBigInt(value: PlcScalar, type: PlcDataType): bigint {
  const big = asBigInt(value, type)
  if (type === "int64" && (big < -9223372036854775808n || big > 9223372036854775807n)) {
    throw new PlcError({ code: "INVALID_VALUE", message: `int64 超出范围：${big}` })
  }
  if (type === "uint64" && (big < 0n || big > 18446744073709551615n)) {
    throw new PlcError({ code: "INVALID_VALUE", message: `uint64 超出范围：${big}` })
  }
  return big
}

function asBigInt(value: PlcScalar, type: PlcDataType): bigint {
  if (typeof value === "bigint") return value
  if (typeof value === "number" && Number.isInteger(value)) return BigInt(value)
  throw new PlcError({
    code: "INVALID_VALUE",
    message: `${type} 类型需要 bigint 或整数：${String(value)}`,
  })
}

/** 字符串解码。`reverseWords` 对应上游的 `IsStringReverseByteWord`（按 16 位字交换字节）。 */
export function decodeString(
  bytes: Uint8Array,
  options: {
    readonly encoding?: "ascii" | "utf8" | "latin1"
    readonly reverseWords?: boolean
  } = {},
): string {
  const source = options.reverseWords === true ? swapWordBytes(bytes) : bytes
  const text = new TextDecoder(options.encoding ?? "ascii").decode(source)
  // 现场字符串普遍用 \0 补齐，尾部填充不属于值。
  return text.replace(/\0+$/u, "")
}

export function encodeString(
  value: string,
  options: {
    readonly encoding?: "ascii" | "utf8" | "latin1"
    readonly reverseWords?: boolean
  } = {},
): Uint8Array {
  const bytes =
    options.encoding === "utf8"
      ? new TextEncoder().encode(value)
      : Uint8Array.from(value, (char) => char.charCodeAt(0) & 0xff)
  return options.reverseWords === true ? swapWordBytes(bytes) : bytes
}

function swapWordBytes(bytes: Uint8Array): Uint8Array {
  const out = bytes.slice()
  for (let i = 0; i + 1 < out.length; i += 2) {
    const a = out[i]!
    out[i] = out[i + 1]!
    out[i + 1] = a
  }
  return out
}

/** 驱动默认字节序：没写 `dataFormat` 时按协议族取。 */
export function formatFor(family: keyof typeof DEFAULT_DATA_FORMATS): PlcDataFormat {
  return DEFAULT_DATA_FORMATS[family]
}
