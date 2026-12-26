/**
 * OPC UA 值转换（纯函数，浏览器可导入）。翻译 Kotlin `NodeValues.kt`：
 * - `neutralValue`：读到的数据归一成平台可消费的 JS 值（数字/布尔/字符串/数组）；
 * - `asNative`：写入前按节点原值类型推断，不能把小数写进整数节点、不能写超范围。
 *
 * 这里不 import node-opcua：DataType 枚举以数字常量传入，保持 shared 半边纯净。
 */
export type Scalar = null | boolean | number | string | Uint8Array | readonly unknown[]

/** node-opcua DataType 的数值常量（取自 node-opcua-variant DataType 枚举）。 */
const DT = {
  Null: 0, Boolean: 1, SByte: 2, Byte: 3, Int16: 4, UInt16: 5, Int32: 6, UInt32: 7,
  Int64: 8, UInt64: 9, Float: 10, Double: 11, String: 12, DateTime: 13, Guid: 14,
  ByteString: 15, XmlElement: 16, NodeId: 17, ExpandedNodeId: 18, StatusCode: 19,
  QualifiedName: 20, LocalizedText: 21, ExtensionObject: 22, DataValue: 23, Variant: 24,
  DiagnosticInfo: 25,
} as const

export interface NodeValue {
  readonly dataType: number
  readonly value: unknown
  readonly array?: boolean
}

interface VariantLike {
  readonly dataType?: unknown
  readonly arrayType?: unknown
  readonly value?: unknown
}

/** 读到的数据归一：数字、布尔、字符串原样；BigInt 转数字或字符串；结构化类型转描述串。 */
export function neutralValue(input: unknown): unknown {
  if (input === null || input === undefined) return null
  if (typeof input === 'string' || typeof input === 'boolean' || typeof input === 'number') return input
  if (typeof input === 'bigint') {
    const asNumber = Number(input)
    return Number.isSafeInteger(asNumber) ? asNumber : input.toString()
  }
  if (input instanceof Uint8Array) return Array.from(input, (b) => b & 255)
  if (Array.isArray(input)) return input.map(neutralValue)
  if (input instanceof Date) return input.getTime()
  if (typeof input === 'object') {
    const record = input as Record<string, unknown>
    // LocalizedText / QualifiedName / ExpandedNodeId 等：取人可读的 text / name / value。
    for (const key of ['text', 'name', 'value', 'namespaceUri', 'toString'] as const) {
      const candidate = record[key]
      if (typeof candidate === 'string' || typeof candidate === 'number') return candidate
    }
    return String(input)
  }
  return String(input)
}

/**
 * Variant 值归一，专门修正 node-opcua 对 64 位整数的线形态。
 *
 * `Int64` / `UInt64` 的标量在 node-opcua 里不是 `bigint`，而是 `[high, low]` 两个
 * 32 位无符号数。不能直接把该数组交给 `neutralValue()`，否则事件字段会从整数变成
 * 二元数组。这里按 `arrayType` 区分标量与真实数组，并统一输出十进制字符串。
 */
export function neutralVariantValue(input: unknown): unknown {
  if (input === null || typeof input !== 'object') return neutralValue(input)
  const variant = input as VariantLike
  if (!('value' in variant)) return neutralValue(input)
  // 测试桩与旧调用可能只包一层 `{ value }`；事件上下文已经确认它是 Variant。
  if (typeof variant.dataType !== 'number') return neutralValue(variant.value)
  if (variant.dataType !== DT.Int64 && variant.dataType !== DT.UInt64) {
    return neutralValue(variant.value)
  }
  const unsigned = variant.dataType === DT.UInt64
  const isArray = typeof variant.arrayType === 'number' && variant.arrayType !== 0
  if (!isArray) return int64Text(variant.value, unsigned)
  if (!Array.isArray(variant.value)) return neutralValue(variant.value)
  return variant.value.map((item) => int64Text(item, unsigned))
}

/** node-opcua 的 `[high, low]` → 十进制文本；符号位只在 Int64 上解释。 */
function int64Text(value: unknown, unsigned: boolean): unknown {
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return value
  if (!Array.isArray(value) || value.length !== 2) return neutralValue(value)
  const [high, low] = value
  if (
    typeof high !== 'number'
    || typeof low !== 'number'
    || !Number.isInteger(high)
    || !Number.isInteger(low)
    || high < 0
    || high > 0xffffffff
    || low < 0
    || low > 0xffffffff
  ) {
    return neutralValue(value)
  }
  const raw = (BigInt(high) << 32n) | BigInt(low)
  if (unsigned || raw < (1n << 63n)) return raw.toString()
  return (raw - (1n << 64n)).toString()
}

/** 写入前的整数范围校验；照 Kotlin `asNative` 的 BigDecimal.longValueExact 语义。 */
function requireExactInteger(value: number, message: string): number {
  if (!Number.isInteger(value)) throw new Error(message)
  return value
}

/**
 * 按节点原值推断写入类型。
 *
 * previous 是同节点最近一次读到的 DataType + 值；写入值 `input` 是业务侧传来的标量。
 * 只支持标量写入（阶段 1 范围），数组写入留到后续。未知类型按原值透传。
 */
export function asNative(input: unknown, previous: NodeValue | undefined): unknown {
  if (input === null || input === undefined) return input
  if (previous === undefined) {
    // 没有原值可参照时，数字用 Double，其余原样；避免误判整数精度。
    return typeof input === 'number' ? { dataType: DT.Double, value: input } : input
  }

  const dataType = previous.dataType
  const number = typeof input === 'number' ? input : typeof input === 'string' ? Number(input) : Number.NaN

  switch (dataType) {
    case DT.Boolean:
      if (typeof input !== 'boolean' && number !== 0 && number !== 1) {
        throw new Error('BOOL 节点只能写入布尔值或 0/1')
      }
      return typeof input === 'boolean' ? input : number === 1
    case DT.SByte: {
      const v = requireExactInteger(number, 'SByte 节点不能写入小数')
      if (v < -128 || v > 127) throw new Error('数值超出 SByte 范围')
      return v
    }
    case DT.Byte: {
      const v = requireExactInteger(number, 'Byte 节点不能写入小数')
      if (v < 0 || v > 255) throw new Error('数值超出 Byte 范围')
      return v
    }
    case DT.Int16: {
      const v = requireExactInteger(number, 'Int16 节点不能写入小数')
      if (v < -32768 || v > 32767) throw new Error('数值超出 Int16 范围')
      return v
    }
    case DT.UInt16: {
      const v = requireExactInteger(number, 'UInt16 节点不能写入小数')
      if (v < 0 || v > 65535) throw new Error('数值超出 UInt16 范围')
      return v
    }
    case DT.Int32: {
      const v = requireExactInteger(number, 'Int32 节点不能写入小数')
      if (v < -2147483648 || v > 2147483647) throw new Error('数值超出 Int32 范围')
      return v
    }
    case DT.UInt32: {
      const v = requireExactInteger(number, 'UInt32 节点不能写入小数')
      if (v < 0 || v > 4294967295) throw new Error('数值超出 UInt32 范围')
      return v
    }
    case DT.Int64:
    case DT.UInt64: {
      const v = requireExactInteger(number, '64 位整数节点不能写入小数')
      if (!Number.isSafeInteger(v)) throw new Error('64 位整数超出 JS 安全范围，请使用字符串写入')
      return BigInt(v)
    }
    case DT.Float:
      if (!Number.isFinite(number)) throw new Error('数值不是有限数')
      return Math.fround(number)
    case DT.Double:
      if (!Number.isFinite(number)) throw new Error('数值不是有限数')
      return number
    case DT.String:
    case DT.XmlElement:
      return String(input)
    case DT.DateTime:
      return input instanceof Date ? input : new Date(number)
    case DT.ByteString:
      return input instanceof Uint8Array ? input : String(input)
    default:
      // NodeId / ExpandedNodeId / Guid / ExtensionObject 等：交由 node-opcua 自行解析字符串。
      return input
  }
}

/** 把节点 dataType 与写入值包成 node-opcua 需要的 Variant options。 */
export function variantOptionsFor(input: unknown, previous: NodeValue | undefined): { dataType: number; value: unknown } {
  const native = asNative(input, previous)
  if (typeof native === 'object' && native !== null && 'dataType' in native && 'value' in native) {
    return native as { dataType: number; value: unknown }
  }
  const inferred = previous?.dataType ?? (typeof native === 'number' ? DT.Double : DT.String)
  return { dataType: inferred, value: native }
}

/**
 * 方法调用入参的 Variant 推断（对齐 Kotlin `Variant(it)` 自动推断）。
 *
 * 方法入参没有「原节点」可参照，只能按 JS 值类型推断 dataType；数字一律用 Double，
 * 与 asNative 无原值分支同口径。调用方若要严格匹配方法签名声明的 DataType，
 * 需另读 InputArguments 参数定义——本函数只保证「把业务值变成一个合法 Variant」。
 */
export function argumentVariantOptions(value: unknown): { dataType: number; value: unknown; arrayType?: number } {
  if (value === null || value === undefined) return { dataType: DT.Null, value: null }
  if (typeof value === 'boolean') return { dataType: DT.Boolean, value }
  if (typeof value === 'bigint') return { dataType: DT.Int64, value }
  if (typeof value === 'number') return { dataType: DT.Double, value }
  if (typeof value === 'string') return { dataType: DT.String, value }
  if (value instanceof Date) return { dataType: DT.DateTime, value }
  if (value instanceof Uint8Array) return { dataType: DT.ByteString, value }
  if (Array.isArray(value)) {
    if (value.length === 0) throw new Error('OPC UA 方法参数数组为空，无法推断元素类型')
    const options = value.map((item) => argumentVariantOptions(item))
    return { dataType: options[0]!.dataType, value: options.map((item) => item.value), arrayType: 1 }
  }
  return { dataType: DT.String, value: String(value) }
}
