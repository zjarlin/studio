/**
 * 一个「字」（16 位寄存器 / 字设备）的位数，以及字内位号的上界。
 *
 * `15` 这个数在地址解析、点位编辑器、取位读写里出现过七八次，各自写成字面量时
 * 「谁才是协议事实」没有判据；它其实是同一句话：**字是 16 位，位号 0..15**。
 * 这里是唯一一份，别处引用 `PLC_WORD_MAX_BIT`。
 *
 * 注意与位设备区分：S7 的 `%DB1.DBX0.3` 位号在**字节**内，上界是 7
 * （`S7_ADDRESS_LIMITS.maxBit`），不是这个常量。
 */
export const PLC_WORD_BITS = 16

/** 字内位号上界（含）：`PLC_WORD_BITS - 1`。 */
export const PLC_WORD_MAX_BIT = PLC_WORD_BITS - 1

/** 协议无关的数据类型集合。名字按 PLC 习惯，不按 JS 习惯。 */
export const PLC_DATA_TYPES = [
  "bool",
  "byte",
  "int16",
  "uint16",
  "int32",
  "uint32",
  "int64",
  "uint64",
  "float",
  "double",
  "string",
  "bytes",
] as const

export type PlcDataType = (typeof PLC_DATA_TYPES)[number]

/** 单值在 JS 侧的真实承载类型。 */
export interface PlcValueTypeMap {
  bool: boolean
  byte: number
  int16: number
  uint16: number
  int32: number
  uint32: number
  int64: bigint
  uint64: bigint
  float: number
  double: number
  string: string
  bytes: Uint8Array
}

export type PlcScalar = PlcValueTypeMap[PlcDataType]

export type PlcValueOf<T extends PlcDataType> = PlcValueTypeMap[T]

/** 数值型（可参与工程换算）。 */
export const NUMERIC_DATA_TYPES = [
  "byte",
  "int16",
  "uint16",
  "int32",
  "uint32",
  "int64",
  "uint64",
  "float",
  "double",
] as const

export type PlcNumericDataType = (typeof NUMERIC_DATA_TYPES)[number]

export function isNumericDataType(type: PlcDataType): type is PlcNumericDataType {
  return (NUMERIC_DATA_TYPES as readonly string[]).includes(type)
}

export function isPlcDataType(value: unknown): value is PlcDataType {
  return typeof value === "string" && (PLC_DATA_TYPES as readonly string[]).includes(value)
}

/**
 * 平台/现场写进地址的**类型名**（PLC 习惯的大写记法）与内部类型的对照。
 *
 * ## 为什么这张表也要在库里
 *
 * 「`FLOAT32` 是什么」「`WSTRING` 能不能读」是协议事实，不是界面措辞。早先它只存在于
 * 两个地方：库的地址换算里一份，业务包的点位编辑器里另一份 `numericTypes` 数组。
 * 两份漂移的症状全是静默的：下拉里能选 `LWORD` 但换算不认，或者反过来换算认
 * `FLOAT32` 而下拉里没有它 —— 用户看到的是「地址填对了，采集一直是 bad」。
 *
 * ## `bytesWidth` 的语义
 *
 * 单元素在报文里占几个**字节**（`BOOL` 是 1：位读一律按「一字节一位」返回，
 * 由驱动拆协议侧的位打包）。字符串的宽度按字符数算，另给 `stringChars`。
 */
export interface PlcDataTypeSpec {
  /** 地址里写的类型名（大写）。 */
  readonly name: string
  /** 解码后的内部类型。 */
  readonly type: PlcDataType
  /** 单元素字节宽度；字符串为每字符 1 字节。 */
  readonly bytesWidth: number
  /** `STRING` / `WSTRING` 这类按字符计长的类型才为 `true`。 */
  readonly text?: true
  /** 本包没有实现、必须拒绝的类型（`WSTRING`：UTF-16 字符串）。 */
  readonly unsupported?: true
}

/**
 * 类型名表。**唯一一份**：驱动的地址解析、平台地址换算、点位编辑器都从这张表取。
 *
 * 别名（`BOOLEAN`→`BOOL`、`FLOAT`→`REAL`、`INT16`→`INT`、`UINT16`→`UINT`…）在这里，
 * 不要在调用方再写第二套 `TYPE_ALIASES`：两份别名表会让同一个读数按入口不同被解成
 * 不同宽度（最典型的是 `FLOAT32` 被当成 4 字节、`REAL` 被当成 2 字节）。
 */
export const PLC_DATA_TYPE_SPECS: readonly PlcDataTypeSpec[] = [
  { name: "BOOL", type: "bool", bytesWidth: 1 },
  { name: "BOOLEAN", type: "bool", bytesWidth: 1 },
  { name: "BYTE", type: "byte", bytesWidth: 1 },
  { name: "SINT", type: "byte", bytesWidth: 1 },
  { name: "USINT", type: "byte", bytesWidth: 1 },
  { name: "WORD", type: "uint16", bytesWidth: 2 },
  { name: "INT", type: "int16", bytesWidth: 2 },
  { name: "INT16", type: "int16", bytesWidth: 2 },
  { name: "UINT", type: "uint16", bytesWidth: 2 },
  { name: "UINT16", type: "uint16", bytesWidth: 2 },
  { name: "DWORD", type: "uint32", bytesWidth: 4 },
  { name: "DINT", type: "int32", bytesWidth: 4 },
  { name: "INT32", type: "int32", bytesWidth: 4 },
  { name: "UDINT", type: "uint32", bytesWidth: 4 },
  { name: "UINT32", type: "uint32", bytesWidth: 4 },
  { name: "LWORD", type: "uint64", bytesWidth: 8 },
  { name: "LINT", type: "int64", bytesWidth: 8 },
  { name: "INT64", type: "int64", bytesWidth: 8 },
  { name: "ULINT", type: "uint64", bytesWidth: 8 },
  { name: "UINT64", type: "uint64", bytesWidth: 8 },
  { name: "REAL", type: "float", bytesWidth: 4 },
  { name: "FLOAT", type: "float", bytesWidth: 4 },
  { name: "FLOAT32", type: "float", bytesWidth: 4 },
  { name: "LREAL", type: "double", bytesWidth: 8 },
  { name: "FLOAT64", type: "double", bytesWidth: 8 },
  { name: "DOUBLE", type: "double", bytesWidth: 8 },
  { name: "STRING", type: "string", bytesWidth: 1, text: true },
  { name: "WSTRING", type: "string", bytesWidth: 2, text: true, unsupported: true },
]

const SPEC_BY_NAME: ReadonlyMap<string, PlcDataTypeSpec> = new Map(
  PLC_DATA_TYPE_SPECS.map((spec) => [spec.name, spec]),
)

/** 类型名（大小写不敏感）→ 规格；不认识返回 `undefined`。 */
export function plcDataTypeSpec(name: string): PlcDataTypeSpec | undefined {
  return SPEC_BY_NAME.get(name.trim().toUpperCase())
}

/**
 * 下拉里可供选择的**数值**类型名（不含字符串）。
 *
 * 顺序即表单顺序（照搬现场点表的阅读习惯：先位、再按宽度分有符号/无符号）。
 * 别名（`BOOLEAN` / `FLOAT32` / `INT16`…）**不在**这一列：它们要能被地址解析认出来，但不需要在新建点位时
 * 摆两份等价选项 —— 现场会照着旧点表敲别名，新点位选规范名。
 */
export const PLC_NUMERIC_TYPE_NAMES = [
  "BOOL", "BYTE", "WORD", "DWORD", "LWORD", "SINT", "USINT", "INT", "UINT", "DINT",
  "UDINT", "LINT", "ULINT", "REAL", "LREAL",
] as const

/** 可写进地址的字符串类型名（`WSTRING` 没有实现，不在其中）。 */
export const PLC_TEXT_TYPE_NAMES = ["STRING"] as const

/**
 * 类型名是不是「数值型」。
 *
 * S7 这类协议只接受数值（字符串要另配长度与编码），判据必须来自同一张类型表：
 * 否则库拒绝 `%DB1:STRING`、编辑器却放行，用户保存后只看到采集一直 bad。
 */
export function isPlcNumericTypeName(name: string): boolean {
  const spec = plcDataTypeSpec(name)
  return spec !== undefined && spec.text !== true && spec.unsupported !== true
}

/** 类型名 → 单元素字节宽度；字符串按每字符 1 字节（`WSTRING` 为 2）。 */
export function plcTypeBytes(name: string): number | undefined {
  return plcDataTypeSpec(name)?.bytesWidth
}

/** 类型名 → 内部类型；本包没有实现的类型（`WSTRING`）返回 `undefined`。 */
export function plcDataTypeOf(name: string): PlcDataType | undefined {
  const spec = plcDataTypeSpec(name)
  return spec === undefined || spec.unsupported === true ? undefined : spec.type
}
