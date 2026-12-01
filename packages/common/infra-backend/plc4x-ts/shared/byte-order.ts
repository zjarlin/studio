/**
 * 多字节值的字节序（PLC 行业习惯记法）。
 *
 * 记法含义：字母表示该值内**字节的物理顺序**，A 是最先出现在报文里的那个字节。
 * 读法固定为「先按 `dataFormat` 重排成小端序列，再按小端读数值」——
 * 与上游 `ByteTransform` 完全一致，因此 `ABCD` = 大端，`DCBA` = 小端。
 *
 * 两个字的 PLC 里 `CDAB` 最常见（西门子、三菱、欧姆龙默认都是「字交换」），
 * 单字设备用 `ABCD`/`BADC` 区分高低字节。
 */
export const PLC_DATA_FORMATS = ["ABCD", "BADC", "CDAB", "DCBA"] as const

export type PlcDataFormat = (typeof PLC_DATA_FORMATS)[number]

/**
 * 各协议族的默认字节序。**不是猜测**：按上游驱动的构造参数定，
 * 见 `packages/plc4x-ts/README.md` 的协议表。
 */
export const DEFAULT_DATA_FORMATS = {
  /** 西门子 S7：高字节在前，字不交换 */
  siemens: "ABCD",
  /** 三菱 MC：字内高字节在前，双字低字在前 */
  melsec: "CDAB",
  /** 欧姆龙 FINS：同三菱 */
  omron: "CDAB",
  /** GE SRTP：上游 `new ByteTransform(DataFormat.DCBA)`，即线上小端 */
  ge: "DCBA",
  /** Modbus：寄存器内高字节在前，双寄存器低字在前 */
  modbus: "CDAB",
} as const satisfies Record<string, PlcDataFormat>

export function isPlcDataFormat(value: unknown): value is PlcDataFormat {
  return typeof value === "string" && (PLC_DATA_FORMATS as readonly string[]).includes(value)
}

/**
 * 各种写法 → 本包的四字母记法。**唯一一份**换算表。
 *
 * 来源有三处，全部收敛到这里：
 * 1. 本包自己的记法：`ABCD` / `BADC` / `CDAB` / `DCBA`；
 * 2. Kotlin `ByteOrder` 枚举：`BIG_ENDIAN` / `LITTLE_ENDIAN` / `BIG_ENDIAN_BYTE_SWAP` /
 *    `LITTLE_ENDIAN_BYTE_SWAP`（数据库里存的是这几个值，不能丢）；
 * 3. 现场口语：`big-endian`、`little-endian`、`big-endian-byte-swap`。
 *
 * 认不出来返回 `undefined`，由调用方决定是报错还是走默认值 —— 本函数不做策略。
 */
const DATA_FORMAT_ALIASES: Readonly<Record<string, PlcDataFormat>> = {
  ABCD: "ABCD",
  BIGENDIAN: "ABCD",
  BADC: "BADC",
  BIGENDIANBYTESWAP: "BADC",
  CDAB: "CDAB",
  LITTLEENDIANBYTESWAP: "CDAB",
  DCBA: "DCBA",
  LITTLEENDIAN: "DCBA",
}

export function parsePlcDataFormat(value: string): PlcDataFormat | undefined {
  const key = value.trim().toUpperCase().replace(/[-_\s]/g, "")
  return DATA_FORMAT_ALIASES[key]
}
