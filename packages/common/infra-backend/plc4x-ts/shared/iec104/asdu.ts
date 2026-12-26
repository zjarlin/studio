/**
 * IEC 60870-5-104 的 ASDU：类型标识、可变结构限定词、传送原因、公共地址、信息对象地址
 * 与信息元素。
 *
 * 监视方向（子站 → 主站）与命令方向（主站 → 子站：单点/双点遥控、设定值、时钟同步）
 * 都已实现。命令方向的**回执**（COT=7 激活确认 / 10 激活终止 / 44..47 否定）也走
 * `parseAsdu`，由会话层按「类型 + IOA + 阶段」配对。
 *
 * 字节序有两套，别混：
 * - 多字节数值（公共地址、信息对象地址、归一化/标度化值）是**低字节在前**；
 * - 短浮点数（M_ME_NC_1 / M_ME_TF_1）是 IEEE 754 **高字节在前**。
 *
 * 品质位在 SIQ / DIQ / QDS 里位置一致：`IV` 无效、`NT` 非当前、`SB` 取代、`BL` 封锁。
 * 映射到平台口径的规则在会话层，这里只给出原始位，避免「协议层替业务决定质量语义」。
 */

/** 监视方向的类型标识。 */
export const TYPE_ID = {
  M_SP_NA_1: 1,
  M_DP_NA_1: 3,
  M_ME_NA_1: 9,
  M_ME_NB_1: 11,
  M_ME_NC_1: 13,
  M_SP_TB_1: 30,
  M_DP_TB_1: 31,
  M_ME_TD_1: 34,
  M_ME_TE_1: 35,
  M_ME_TF_1: 36,
  C_IC_NA_1: 100,
  /** 单点遥控命令（Zbit）。 */
  C_SC_NA_1: 45,
  /** 双点遥控命令。 */
  C_DC_NA_1: 46,
  /** 归一化设定值命令：本期不支持（量程换算各厂不一，容易把满度写错）。 */
  C_SE_NA_1: 49,
  /** 短浮点设定值命令。 */
  C_SE_NC_1: 50,
  /** 时钟同步命令。 */
  C_CS_NA_1: 103,
} as const

/** 本包支持的命令类型（写方向）。 */
export const CONTROL_TYPE_IDS: ReadonlySet<number> = new Set([
  TYPE_ID.C_SC_NA_1,
  TYPE_ID.C_DC_NA_1,
  TYPE_ID.C_SE_NC_1,
  TYPE_ID.C_CS_NA_1,
])

/** 传送原因（低 6 位）。 */
export const CAUSE = {
  SPONTANEOUS: 3,
  INITIALIZED: 4,
  REQUEST: 5,
  ACTIVATION: 6,
  ACTIVATION_CONFIRM: 7,
  DEACTIVATION: 8,
  DEACTIVATION_CONFIRM: 9,
  ACTIVATION_TERMINATION: 10,
  INTERROGATED_BY_STATION: 20,
  UNKNOWN_TYPE: 44,
  UNKNOWN_CAUSE: 45,
  UNKNOWN_COMMON_ADDRESS: 46,
  UNKNOWN_INFORMATION_OBJECT_ADDRESS: 47,
} as const

/** 总召唤限定词：站召唤。 */
export const QOI_STATION = 20

/** 品质位（SIQ / DIQ / QDS 共用）。 */
export const QUALITY_BIT = {
  BLOCKED: 0x10,
  SUBSTITUTED: 0x20,
  NOT_TOPICAL: 0x40,
  INVALID: 0x80,
} as const

export interface Iec104Quality {
  readonly invalid: boolean
  readonly notTopical: boolean
  readonly substituted: boolean
  readonly blocked: boolean
}

export interface Iec104Object {
  readonly ioa: number
  readonly value: boolean | number
  readonly quality: Iec104Quality
  /** 带时标的类型才有；CP56Time2a 解出的本地时间。 */
  readonly timestampMillis?: number
}

export interface Iec104Asdu {
  readonly typeId: number
  /** 是否带传送原因（总召唤的确认帧也走这里）。 */
  readonly cause: number
  readonly originator: number
  readonly commonAddress: number
  readonly test: boolean
  readonly negative: boolean
  readonly objects: readonly Iec104Object[]
}

export class AsduError extends Error {
  readonly code = 'ASDU_INVALID'

  constructor(message: string) {
    super(message)
    this.name = 'AsduError'
  }
}

function readUInt16LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)
}

function readInt16LE(bytes: Uint8Array, offset: number): number {
  const raw = readUInt16LE(bytes, offset)
  return raw >= 0x8000 ? raw - 0x10000 : raw
}

function readUInt24LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16)
}

function qualityOf(byte: number): Iec104Quality {
  return {
    invalid: (byte & QUALITY_BIT.INVALID) !== 0,
    notTopical: (byte & QUALITY_BIT.NOT_TOPICAL) !== 0,
    substituted: (byte & QUALITY_BIT.SUBSTITUTED) !== 0,
    blocked: (byte & QUALITY_BIT.BLOCKED) !== 0,
  }
}

/** 无品质对象（无信息元素）也要有确定值，避免上层到处判 `undefined`。 */
const GOOD: Iec104Quality = { invalid: false, notTopical: false, substituted: false, blocked: false }

/**
 * CP56Time2a → 本地时间毫秒。
 *
 * 报文里没有时区：标准要求「子站本地时间」。这里按**运行主机本地时区**还原，
 * 因此跨时区部署时源时标会有偏移 —— 这是 104 本身的限制，不是实现选择。
 * 年份只有 7 位（2000..2127）。
 */
export function decodeCp56Time2a(bytes: Uint8Array, offset: number): number | undefined {
  if (bytes.length < offset + 7) return undefined
  const millis = readUInt16LE(bytes, offset)
  const minute = (bytes[offset + 2] ?? 0) & 0x3f
  const hour = (bytes[offset + 3] ?? 0) & 0x1f
  const day = (bytes[offset + 4] ?? 0) & 0x1f
  const month = (bytes[offset + 5] ?? 0) & 0x0f
  const year = (bytes[offset + 6] ?? 0) & 0x7f
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || millis > 59_999) {
    return undefined
  }
  const date = new Date(2000 + year, month - 1, day, hour, minute, Math.floor(millis / 1000), millis % 1000)
  const time = date.getTime()
  return Number.isFinite(time) ? time : undefined
}

/**
 * 本地时间毫秒 → CP56Time2a（7 字节）。
 *
 * 前两字节是「**本分钟内**的毫秒」（0..59999），不是「秒内毫秒」—— 写成秒内毫秒
 * 会让子站时间整体偏到随机位置，而且多数子站不会报错。IV/SU 位一律写 0。
 */
export function encodeCp56Time2a(millis: number): Uint8Array {
  const date = new Date(millis)
  if (!Number.isFinite(date.getTime())) throw new AsduError(`时间无法编码：${millis}`)
  const year = date.getFullYear() - 2000
  if (year < 0 || year > 127) throw new AsduError(`CP56Time2a 年份超出 2000..2127：${date.getFullYear()}`)
  const inMinute = date.getSeconds() * 1000 + date.getMilliseconds()
  const bytes = new Uint8Array(7)
  bytes[0] = inMinute & 0xff
  bytes[1] = (inMinute >> 8) & 0xff
  bytes[2] = date.getMinutes() & 0x3f
  bytes[3] = date.getHours() & 0x1f
  bytes[4] = date.getDate() & 0x1f
  bytes[5] = (date.getMonth() + 1) & 0x0f
  bytes[6] = year & 0x7f
  return bytes
}

/** 命令请求：类型、点位、值与是否「选择」。 */
export interface ControlCommand {
  readonly commonAddress: number
  readonly typeId: number
  readonly ioa: number
  readonly value: unknown
  /** 选择阶段（S/E=1）。执行阶段传 false。 */
  readonly select: boolean
}

function assertCommonAddress(commonAddress: number): void {
  if (!Number.isInteger(commonAddress) || commonAddress < 1 || commonAddress > 0xffff) {
    throw new AsduError(`公共地址必须在 1..65535：${commonAddress}`)
  }
}

function assertIoa(ioa: number): void {
  if (!Number.isInteger(ioa) || ioa < 0 || ioa > 0xffffff) {
    throw new AsduError(`信息对象地址必须在 0..16777215：${ioa}`)
  }
}

/** 组装命令 ASDU（COT=6 激活）。信息元素按类型编码，其余位留 0。 */
export function buildControlAsdu(command: ControlCommand): Uint8Array {
  assertCommonAddress(command.commonAddress)
  assertIoa(command.ioa)
  const { typeId } = command
  const header = new Uint8Array(9)
  header[0] = typeId
  header[1] = 0x01
  header[2] = CAUSE.ACTIVATION
  header[3] = 0x00
  header[4] = command.commonAddress & 0xff
  header[5] = (command.commonAddress >> 8) & 0xff
  header[6] = command.ioa & 0xff
  header[7] = (command.ioa >> 8) & 0xff
  header[8] = (command.ioa >> 16) & 0xff

  const selectBit = command.select ? 0x80 : 0x00
  if (typeId === TYPE_ID.C_SC_NA_1) {
    const on = command.value === true || command.value === 1 || command.value === '1' || command.value === 'on'
    return concat(header, Uint8Array.of((on ? 0x01 : 0x00) | selectBit))
  }
  if (typeId === TYPE_ID.C_DC_NA_1) {
    // 双点命令：1=分，2=合；布尔按「合=2、分=1」映射。0/3 是非法状态，直接拒。
    let state: number
    if (command.value === true) state = 2
    else if (command.value === false) state = 1
    else state = Number(command.value)
    if (state !== 1 && state !== 2) {
      throw new AsduError(`双点遥控只接受 1（分）/2（合）或布尔值：${String(command.value)}`)
    }
    return concat(header, Uint8Array.of(state | selectBit))
  }
  if (typeId === TYPE_ID.C_SE_NC_1) {
    const value = Number(command.value)
    if (!Number.isFinite(value)) throw new AsduError(`设定值必须是有限数：${String(command.value)}`)
    const element = new Uint8Array(5)
    new DataView(element.buffer).setFloat32(0, value, false)
    element[4] = selectBit
    return concat(header, element)
  }
  if (typeId === TYPE_ID.C_SE_NA_1) {
    throw new AsduError('归一化设定值（C_SE_NA_1 / 49）本期不支持：请用短浮点（50）或改点位类型')
  }
  throw new AsduError(`不是命令类型标识：${typeId}`)
}

/** 组时钟同步帧（C_CS_NA_1，IOA 固定 0）。 */
export function buildClockSyncAsdu(commonAddress: number, timeMillis: number): Uint8Array {
  assertCommonAddress(commonAddress)
  const header = new Uint8Array(9)
  header[0] = TYPE_ID.C_CS_NA_1
  header[1] = 0x01
  header[2] = CAUSE.ACTIVATION
  header[3] = 0x00
  header[4] = commonAddress & 0xff
  header[5] = (commonAddress >> 8) & 0xff
  // IOA = 0
  return concat(header, encodeCp56Time2a(timeMillis))
}

function concat(head: Uint8Array, tail: Uint8Array): Uint8Array {
  const out = new Uint8Array(head.length + tail.length)
  out.set(head, 0)
  out.set(tail, head.length)
  return out
}

/** 组总召唤帧（C_IC_NA_1 / 站召唤）。 */
export function buildInterrogationAsdu(commonAddress: number, qualifier: number = QOI_STATION): Uint8Array {
  if (!Number.isInteger(commonAddress) || commonAddress < 1 || commonAddress > 0xffff) {
    throw new AsduError(`公共地址必须在 1..65535：${commonAddress}`)
  }
  const asdu = new Uint8Array(10)
  asdu[0] = TYPE_ID.C_IC_NA_1
  asdu[1] = 0x01 // SQ=0，只有一个信息对象
  asdu[2] = CAUSE.ACTIVATION
  asdu[3] = 0x00 // 源发地址
  asdu[4] = commonAddress & 0xff
  asdu[5] = (commonAddress >> 8) & 0xff
  asdu[6] = 0x00 // IOA = 0
  asdu[7] = 0x00
  asdu[8] = 0x00
  asdu[9] = qualifier
  return asdu
}

/** 信息元素宽度（不含信息对象地址）。`undefined` 表示本包不解析的类型。 */
function elementWidth(typeId: number): number | undefined {
  switch (typeId) {
    case TYPE_ID.M_SP_NA_1:
      return 1
    case TYPE_ID.M_DP_NA_1:
      return 1
    case TYPE_ID.M_ME_NA_1:
    case TYPE_ID.M_ME_NB_1:
      return 3
    case TYPE_ID.M_ME_NC_1:
      return 5
    case TYPE_ID.M_SP_TB_1:
    case TYPE_ID.M_DP_TB_1:
      return 8
    case TYPE_ID.M_ME_TD_1:
    case TYPE_ID.M_ME_TE_1:
      return 10
    case TYPE_ID.M_ME_TF_1:
      return 12
    // 命令方向：回执（激活确认/终止/否定）与请求同宽，按类型宽度跳过即可。
    case TYPE_ID.C_SC_NA_1:
    case TYPE_ID.C_DC_NA_1:
      return 1
    case TYPE_ID.C_SE_NC_1:
      return 5
    case TYPE_ID.C_CS_NA_1:
      return 7
    default:
      return undefined
  }
}

/**
 * 解一个信息元素。
 *
 * `value` 的口径：
 * - 单点 → boolean；
 * - 双点 → 0（不确定）/1（分）/2（合）的数字，**不**擅自折算成 false/true：
 *   双点的「不确定」既不是 0 也不是 1，折成布尔会把现场抖动伪装成稳定状态；
 * - 归一化值 → 原值 / 32768（标准口径，范围 -1..1）；
 * - 标度化值 → 原整数（工程量换算交给点位 `scale`/`offset`）；
 * - 短浮点 → 数值。
 */
function elementOf(typeId: number, bytes: Uint8Array, offset: number): Omit<Iec104Object, 'ioa'> {
  switch (typeId) {
    case TYPE_ID.M_SP_NA_1:
    case TYPE_ID.M_SP_TB_1: {
      const siq = bytes[offset] ?? 0
      return {
        value: (siq & 0x01) === 1,
        quality: qualityOf(siq),
        ...(typeId === TYPE_ID.M_SP_TB_1 ? withTime(bytes, offset + 1) : {}),
      }
    }
    case TYPE_ID.M_DP_NA_1:
    case TYPE_ID.M_DP_TB_1: {
      const diq = bytes[offset] ?? 0
      return {
        value: diq & 0x03,
        quality: qualityOf(diq),
        ...(typeId === TYPE_ID.M_DP_TB_1 ? withTime(bytes, offset + 1) : {}),
      }
    }
    case TYPE_ID.M_ME_NA_1:
    case TYPE_ID.M_ME_TD_1: {
      const nva = readInt16LE(bytes, offset)
      return {
        value: nva / 32768,
        quality: qualityOf(bytes[offset + 2] ?? 0),
        ...(typeId === TYPE_ID.M_ME_TD_1 ? withTime(bytes, offset + 3) : {}),
      }
    }
    case TYPE_ID.M_ME_NB_1:
    case TYPE_ID.M_ME_TE_1: {
      const sva = readInt16LE(bytes, offset)
      return {
        value: sva,
        quality: qualityOf(bytes[offset + 2] ?? 0),
        ...(typeId === TYPE_ID.M_ME_TE_1 ? withTime(bytes, offset + 3) : {}),
      }
    }
    case TYPE_ID.M_ME_NC_1:
    case TYPE_ID.M_ME_TF_1: {
      const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4)
      return {
        value: view.getFloat32(0, false),
        quality: qualityOf(bytes[offset + 4] ?? 0),
        ...(typeId === TYPE_ID.M_ME_TF_1 ? withTime(bytes, offset + 5) : {}),
      }
    }
    // 命令回执：这些字节是命令限定词，不是品质位（S/E 在 bit7），不能套 qualityOf。
    case TYPE_ID.C_SC_NA_1: {
      const sco = bytes[offset] ?? 0
      return { value: (sco & 0x01) === 1, quality: GOOD }
    }
    case TYPE_ID.C_DC_NA_1: {
      const dco = bytes[offset] ?? 0
      return { value: dco & 0x03, quality: GOOD }
    }
    case TYPE_ID.C_SE_NC_1: {
      const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4)
      return { value: view.getFloat32(0, false), quality: GOOD }
    }
    case TYPE_ID.C_CS_NA_1: {
      const time = decodeCp56Time2a(bytes, offset)
      return { value: time ?? Number.NaN, quality: GOOD, ...(time === undefined ? {} : { timestampMillis: time }) }
    }
    default:
      return { value: Number.NaN, quality: GOOD }
  }
}

function withTime(bytes: Uint8Array, offset: number): { timestampMillis?: number } {
  const time = decodeCp56Time2a(bytes, offset)
  return time === undefined ? {} : { timestampMillis: time }
}

/**
 * 解一条 ASDU。
 *
 * 不认识的类型不抛错：总召唤时子站可能带出本包没实现的类型（步位置、成组计数），
 * 整条连接不该因为一条无关报文失效。`objects` 为空表示「这条没贡献数据」，
 * 调用方按需记录。
 */
export function parseAsdu(bytes: Uint8Array): Iec104Asdu {
  if (bytes.length < 6) {
    throw new AsduError(`ASDU 至少 6 字节：${bytes.length}`)
  }
  const typeId = bytes[0] ?? 0
  const vsq = bytes[1] ?? 0
  const causeByte = bytes[2] ?? 0
  const originator = bytes[3] ?? 0
  const commonAddress = readUInt16LE(bytes, 4)
  const count = vsq & 0x7f
  const sequential = (vsq & 0x80) !== 0
  const cause = causeByte & 0x3f
  const test = (causeByte & 0x80) !== 0
  const negative = (causeByte & 0x40) !== 0

  const width = elementWidth(typeId)
  if (width === undefined || count === 0) {
    return { typeId, cause, originator, commonAddress, test, negative, objects: [] }
  }

  const objects: Iec104Object[] = []
  let offset = 6
  let ioa = 0
  for (let index = 0; index < count; index++) {
    if (sequential && index > 0) {
      ioa += 1
    } else {
      if (bytes.length < offset + 3) throw new AsduError(`信息对象地址被截断：offset ${offset}`)
      ioa = readUInt24LE(bytes, offset)
      offset += 3
    }
    if (bytes.length < offset + width) {
      throw new AsduError(`信息元素被截断：类型 ${typeId}，第 ${index + 1} 个对象`)
    }
    objects.push({ ioa, ...elementOf(typeId, bytes, offset) })
    offset += width
  }
  return { typeId, cause, originator, commonAddress, test, negative, objects }
}
