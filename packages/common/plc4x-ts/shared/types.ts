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
