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

/**
 * **平台/Kotlin 记法**的字节序枚举（落库的就是这几个值）。
 *
 * 与 `PLC_DATA_FORMATS` 的关系：那是本包/驱动的四字母记法（`ABCD`…），这是数据库里
 * 存的那一列。两套都由 `parsePlcDataFormat()` 互相认，缺一不可：
 *
 * - 存量点表与连接的 `byte-order` 字段写的是这一套，改成四字母会让老数据全部走默认值；
 * - 界面下拉、驱动目录的 `enum`、能力清单的 JSON Schema 三处都要同一份顺序与中文标题，
 *   早先各写各的，结果「下拉里没有 `BIG_ENDIAN`，控件显示成空，用户随手选一个就把
 *   字节序静默改掉」——读数整体错一格，却没有任何报错。
 *
 * `label` 是给现场看的中文标题，与 `plc-areas.ts` 的区名同一处置（协议词汇，不走 i18n 词条）。
 */
export const PLC_DATA_FORMAT_NAMES = [
  { name: "BIG_ENDIAN", format: "ABCD", label: "大端" },
  { name: "LITTLE_ENDIAN", format: "DCBA", label: "小端" },
  { name: "BIG_ENDIAN_BYTE_SWAP", format: "BADC", label: "大端字节交换" },
  { name: "LITTLE_ENDIAN_BYTE_SWAP", format: "CDAB", label: "小端字节交换" },
] as const

export type PlcDataFormatName = (typeof PLC_DATA_FORMAT_NAMES)[number]["name"]

const FORMAT_BY_NAME: ReadonlyMap<string, PlcDataFormat> = new Map(
  PLC_DATA_FORMAT_NAMES.map((item) => [item.name, item.format]),
)

/** Kotlin 枚举名 → 四字母记法；不是平台枚举时返回 `undefined`。 */
export function dataFormatOfName(name: string): PlcDataFormat | undefined {
  return FORMAT_BY_NAME.get(name.trim().toUpperCase())
}

/**
 * 四字母记法的中文标题（`ABCD` → `大端`）。
 *
 * 与 `PLC_DATA_FORMAT_NAMES` 的 `label` 是同一套说法，只是键换成了驱动认的四字母：
 * 连接参数下拉的取值域就是这四个，页面因此不需要在 i18n 里再抄一遍「哪个字母是什么端」。
 * 两套说法若各写一份，新增记法时下拉会出现「`ABCD（……）`」与库标题不一致的两句话。
 */
const FORMAT_LABELS: Readonly<Record<PlcDataFormat, string>> = {
  ABCD: "大端",
  BADC: "大端字节交换",
  CDAB: "小端字节交换",
  DCBA: "小端",
}

/**
 * 字节序的人话标题：四字母记法、Kotlin 枚举名、现场口语都认。
 *
 * 认不出来返回 `undefined`（调用方回落到原值）。**不要**在这里编一个默认值 ——
 * 存量里的非标写法至少要被看见，假装成 `ABCD` 会让「读数高低字节颠倒」无从排查。
 */
export function dataFormatLabelOf(value: string): string | undefined {
  const text = value.trim()
  const byName = PLC_DATA_FORMAT_NAMES.find((item) => item.name === text.toUpperCase())
  if (byName !== undefined) return byName.label
  const format = parsePlcDataFormat(text)
  return format === undefined ? undefined : FORMAT_LABELS[format]
}
