/**
 * CAN 总线的地址词汇与帧头常量。
 *
 * 放在 `shared/` 而不是驱动目录：点位编辑器、平台地址换算、驱动解析三处都要认
 * 同一个 `仲裁号`，多写一份的症状是「界面配得了、驱动读错帧」。
 *
 * ## 地址语法
 *
 * ```
 * <can-id>                  # 标准 11 位帧：0x000..0x7FF，或十进制
 * <can-id>.x[i]             # 数据字节 i 的最低有效位（按位读取/写入）
 * <can-id>#<hex>            # 该帧的数据域（0..8 字节），如 0x123#0102030405060708
 * ```
 *
 * 帧号就是 CAN 的仲裁号：不额外包一层 MDA（CiA 309-3）。网关侧只转发原始 CAN
 * 帧，现场摸得到的就是「哪个 ID、几个字节」，多一层字符串命令只会多一个厂家
 * 方言；标准 CANopen 的对象字典留给上层换算，不在这一层猜。
 */

/** CAN 2.0A/B 的仲裁号上界：29 位扩展帧。 */
export const CAN_ID_MAX = 0x1fffffff

/** 标准帧与扩展帧的分界：超过 11 位就必须用扩展帧发送。 */
export const CAN_STANDARD_ID_MAX = 0x7ff

/** 单帧数据域上界：经典 CAN 是 8 字节，CAN FD 才到 64；这里只支持经典帧。 */
export const CAN_MAX_DATA_BYTES = 8

export interface CanAddressParts {
  /** 仲裁号（0..0x1FFFFFFF）。 */
  readonly canId: number
  /** 十六进制文本形式（大写、不补零），`0x123`。 */
  readonly idText: string
  /** 是否扩展帧（> 0x7FF）。 */
  readonly extended: boolean
  /** 帧内数据字节序号（0..7）；`undefined` 表示整帧。 */
  readonly byte: number | undefined
  /** 帧内位号（0..7）；只在 `byte` 有值时出现。 */
  readonly bit: number | undefined
  /** 十六进制数据域原文（已去 `#`）；整帧模式才可能给出。 */
  readonly data: string | undefined
  /** 规范化后的地址文本，供驱动回显与平台地址换算。 */
  readonly canonical: string
}

const ID_PATTERN = /^(?:0x[0-9a-f]+|\d+)$/iu
const HEX_DATA_PATTERN = /^[0-9a-f]{0,16}$/iu

/** 把 `0x123` / `123` / `0X7ff` 读成整数；不是合法写法返回 `undefined`。 */
function parseIdText(text: string): { value: number; base: 10 | 16 } | undefined {
  const trimmed = text.trim()
  if (!ID_PATTERN.test(trimmed)) return undefined
  if (trimmed.slice(0, 2).toLowerCase() === "0x") {
    return { value: Number.parseInt(trimmed.slice(2), 16), base: 16 }
  }
  return { value: Number.parseInt(trimmed, 10), base: 10 }
}

function formatId(canId: number): string {
  return `0x${canId.toString(16).toUpperCase()}`
}

/**
 * 解析 CAN 帧地址。
 *
 * 不合法的形状直接抛 `Error`（带中文原因），由调用方包成 `invalidAddress()`；
 * 这里不依赖 `PlcError`，方便 `shared` 之外的工具复用。
 */
export function parseCanAddressParts(raw: string): CanAddressParts {
  const text = raw.trim()
  if (text.length === 0) throw new Error("地址为空")

  const hash = text.indexOf("#")
  const head = hash < 0 ? text : text.slice(0, hash).trim()
  const data = hash < 0 ? undefined : text.slice(hash + 1).trim()

  const dot = head.indexOf(".")
  const idText = dot < 0 ? head : head.slice(0, dot).trim()
  const fieldText = dot < 0 ? undefined : head.slice(dot + 1).trim()

  const parsed = parseIdText(idText)
  if (parsed === undefined) throw new Error(`帧号必须是十进制或 0x 十六进制整数：${idText}`)
  if (parsed.value > CAN_ID_MAX) {
    throw new Error(`帧号超出 29 位上界 0x${CAN_ID_MAX.toString(16).toUpperCase()}：${idText}`)
  }

  let byte: number | undefined
  let bit: number | undefined
  if (fieldText !== undefined) {
    const match = /^x(\d+)(?:\.(\d+))?$/iu.exec(fieldText)
    if (match === null) {
      throw new Error(`帧内取位写法是 .x<字节>[.<位>]，收到：${fieldText}`)
    }
    byte = Number(match[1])
    if (!Number.isInteger(byte) || byte < 0 || byte >= CAN_MAX_DATA_BYTES) {
      throw new Error(`数据字节序号必须在 0..${CAN_MAX_DATA_BYTES - 1}：${fieldText}`)
    }
    bit = match[2] === undefined ? undefined : Number(match[2])
    if (bit !== undefined && (!Number.isInteger(bit) || bit < 0 || bit > 7)) {
      throw new Error(`位号必须在 0..7：${fieldText}`)
    }
  }

  if (data !== undefined && !HEX_DATA_PATTERN.test(data)) {
    throw new Error(`帧数据必须是 0..${CAN_MAX_DATA_BYTES} 字节的十六进制：${data}`)
  }

  const canonical = formatId(parsed.value)
  let suffix = ""
  if (byte !== undefined) suffix += `.x${byte}${bit === undefined ? "" : `.${bit}`}`
  if (data !== undefined) suffix += `#${data.toUpperCase()}`
  return {
    canId: parsed.value,
    idText: canonical,
    extended: parsed.value > CAN_STANDARD_ID_MAX,
    byte,
    bit,
    data,
    canonical: `${canonical}${suffix}`,
  }
}
