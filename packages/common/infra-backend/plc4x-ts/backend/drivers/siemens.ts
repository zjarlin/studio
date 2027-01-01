import { scalarByteWidth } from "../byte-transform.ts"
import {
  createAddress,
  invalidAddress,
  type PlcAddress,
  type PlcAddressDefaults,
} from "../../shared/address.ts"
import { PlcError, toPlcError } from "../../shared/errors.ts"
import { S7_ADDRESS_LIMITS, S7_POINT_AREAS } from "../../shared/plc-point-areas.ts"
import type { DeviceAddressScanOptions } from "../../shared/device/contract.ts"
import {
  runAddressScan,
  type AddressCandidate,
  type AddressScanSource,
} from "./address-scan.ts"
import type { PlcDataType } from "../../shared/types.ts"
import { intParam } from "./param.ts"
import type {
  PlcCapabilities,
  PlcDriver,
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../contract.ts"
import { FrameBuilder } from "../frame.ts"
import type { FrameParser } from "../transport.ts"
import type { PlcParameterSpec } from "../../shared/uri.ts"

/**
 * 西门子 S7（S7comm over ISO-on-TCP / RFC1006）。
 *
 * 这里只做「帧」：地址 → 结构化地址、读/写请求 → TPKT+COTP+S7 报文、
 * 响应 → 裸字节。数据类型、字节序（S7 恒为 ABCD）、换算都在连接层。
 *
 * 与上游 `SiemensS7Net` 的差别（都是修正，不是重写）：
 * 1. 上游 `Read()` 用「找 0xFF 标记 + 按位换算长度」的启发式解析，读字节时长度会被除以 8；
 *    这里按 S7 头里的 `dataLength` 与数据项的 transportSize 正规解析；
 * 2. 上游不校验消息号与功能码，迟到的旧响应会被当成新结果；这里两者都校验；
 * 3. 上游建链报文里少写了 S7 头的错误类/错误码两字节（参数区起点整体前移 2 字节），
 *    这里按标准 12 字节头组帧。
 */

/** 上游 `SiemensPLCS` 枚举，名字保留，数值只用于日志对照。 */
export const SIEMENS_MODELS = ["S1200", "S300", "S400", "S1500", "S200Smart", "S200"] as const

export type SiemensModel = (typeof SIEMENS_MODELS)[number]

/** 区名 → S7 区码，照抄上游 `parseS7Address`。DB 与 V 同为 0x84，靠报文里的 db 号区分。 */
export const SIEMENS_AREAS = ["DB", "I", "Q", "M", "V", "SM", "P", "AI", "AQ", "T", "C"] as const

export type SiemensArea = (typeof SIEMENS_AREAS)[number]

const AREA_CODES: Record<SiemensArea, number> = {
  DB: 0x84,
  I: 0x81,
  Q: 0x82,
  M: 0x83,
  V: 0x84,
  SM: 0x05,
  P: 0x80,
  AI: 0x06,
  AQ: 0x07,
  T: 0x1f,
  C: 0x1e,
}

/** TPKT 头 4 字节（03 00 len16）。 */
const TPKT_HEADER_LENGTH = 4
/** COTP 数据头 3 字节（02 F0 80：DT + EOT + TPDU 号）。 */
const COTP_DATA_HEADER_LENGTH = 3
/** S7 应答头 12 字节：0x32/ROSCTR/冗余/消息号/参数长/数据长/错误类/错误码。 */
const S7_HEADER_LENGTH = 12
/**
 * S7 请求头 10 字节：0x32/ROSCTR/冗余/消息号/参数长/数据长 —— 请求侧**没有**错误类/错误码，
 * 那两个字节只在应答里出现。写进去会让参数区整体后移 2 字节，PLC 把参数当数据读，
 * 握手当场被拒（S7-200 SMART 实测返回 0x85「error on supplies」）。
 */
const S7_JOB_HEADER_LENGTH = 10
/** 单变量读/写的数据项头：返回码 + transportSize + 长度。 */
const S7_ITEM_HEADER_LENGTH = 4

/**
 * 单次报文的数据字节上限。
 *
 * 222 = 240 − 18：240 是老 CPU（S7-300 / S7-200 Smart）PDU 的固定值，
 * 18 = S7 头 12 + 读参数 2 + 数据项头 4，即响应用于装数据的全部空间。
 * 我们在 Setup Communication 里按机型请求 480（1200/1500），但上限仍按 240 这套保守值声明：
 * 现场一台柜子里常常 300 与 1200 混用，声明大了会在 300 上整段读失败。
 */
const SIEMENS_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  bitWrite: true,
  maxBytesPerRequest: 222,
  addressScan: true,
  enumerable: true,
  exhaustive: true,
}

const S7_FUNCTION_READ = 0x04
const S7_FUNCTION_WRITE = 0x05
const S7_FUNCTION_SETUP = 0xf0

/** 数据项 transportSize：0x03 = 按位（长度单位是位），其余一律按字节解释。 */
const TRANSPORT_SIZE_BIT = 0x03

/**
 * 解析 S7 地址。
 *
 * 写法（与上游一致，大小写不敏感）：
 * - `DB1.DBD4` / `DB1.DBW0` / `DB1.DBB10` / `DB1.DBX0.3` / `DB1.0`（等价 `DBX`）；
 * - `I0.0` / `Q0.0` / `M0.0` / `V100` / `SM0.0` / `AI0` / `AQ0` / `T1` / `C1` /
 *   `P` / `PIW256` / `PQW256`。
 *
 * `DBB/DBW/DBD/DBX` 只是可读性后缀，**都按起始字节 + 位号**落到同一个结构上：
 * 宽度由调用方的 `dataType` 决定，地址只回答「从哪开始」。
 *
 * 机型前缀 `model=S1500;`，缺省用连接级 `model`（合并后只有一个驱动
 * `siemens-s7-200smart`，驱动缺省机型是 S200Smart；S1200/1500/300/400 由连接参数
 * `model` 指定）。机型必须是已知值，否则现场敲错一个字母会静默按错机型解释字符串头，
 * 宁可直接报错。
 */
export function parseSiemensAddress(
  raw: string,
  defaults: PlcAddressDefaults = {},
  defaultModel: SiemensModel = "S200Smart",
  protocol = "siemens-s7-200smart",
): PlcAddress {
  // 连接级 `model` 通过 PlcAddressDefaults 传进来；地址前缀仍然逐点优先。
  const fallbackModel =
    typeof defaults.model === "string" ? toModel(raw, defaults.model) : defaultModel
  const { rest, model } = parseModelPrefix(raw, fallbackModel)
  // 上游整串转大写，`db1.dbw0` 这种写法在现场点表里很常见，不能只认大写。
  const text = rest.trim().toUpperCase()
  if (text.length === 0) throw invalidAddress(raw, "地址为空")

  const options: Record<string, string | number> = { model }

  const withDb = /^DB(\d+)\.(?:DB([BWDX])?)?(\d+)(?:\.(\d+))?$/u.exec(text)
  if (withDb !== null) {
    const db = Number(withDb[1])
    const byteAddress = Number(withDb[3])
    const bit = withDb[4] === undefined ? undefined : Number(withDb[4])
    assertOffset(raw, byteAddress)
    assertBit(raw, bit)
    options.areaCode = AREA_CODES.DB
    return createAddress(
      {
        protocol,
        raw,
        area: "DB",
        db,
        offset: byteAddress,
        ...(bit === undefined ? {} : { bit }),
        zeroBased: true,
        options,
      },
      defaults,
    )
  }

  // 区名长的排前面：`PIW256` 必须先于 `P` 命中，否则会被拆成 P 区 0 号。
  const withArea = /^(PIW|PQW|SM|AI|AQ|I|Q|M|V|P|T|C)(\d*)(?:\.(\d+))?$/u.exec(text)
  if (withArea === null) {
    throw invalidAddress(raw, "无法识别的 S7 地址，示例：DB1.DBW0 / I0.0 / V100 / PIW256")
  }
  // `PIW256` / `PQW256` 是「P 区的字」，区名仍然是 P；把宽度后缀剥掉，否则会拼出一个
  // 不存在的 PIW 区（AREA_CODES 里没有它，响应会在 areaCodeOf 那里才炸，位置太晚）。
  const matchedArea = withArea[1] as SiemensArea | "PIW" | "PQW"
  const area: SiemensArea = matchedArea === "PIW" || matchedArea === "PQW" ? "P" : matchedArea
  const offset = (withArea[2] ?? "") === "" ? 0 : Number(withArea[2])
  assertOffset(raw, offset)
  const bit = withArea[3] === undefined ? undefined : Number(withArea[3])
  assertBit(raw, bit)
  options.areaCode = AREA_CODES[area]
  return createAddress(
    {
      protocol,
      raw,
      area,
      offset,
      ...(bit === undefined ? {} : { bit }),
      zeroBased: true,
      options,
    },
    defaults,
  )
}

/**
 * 字节偏移上界：S7 数据项里的地址字段是 3 字节的**位**地址（`offset*8 + bit`）。
 *
 * 不校验的话 `%M2097151` 之后的地址会被静默截断成另一个点 —— 读回来是别人的值，
 * 质量还是 good。上界来自 `shared/plc-point-areas.ts`，与界面输入框同一份。
 */
function assertOffset(raw: string, offset: number): void {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > S7_ADDRESS_LIMITS.maxOffset) {
    throw invalidAddress(
      raw,
      `字节偏移必须在 0..${S7_ADDRESS_LIMITS.maxOffset}（地址字段 3 字节）：${offset}`,
    )
  }
}

/** 位号必须在 0..7：S7 的位地址是「字节内第几位」，不是「第几个位」。 */
function assertBit(raw: string, bit: number | undefined): void {
  if (bit !== undefined && (!Number.isInteger(bit) || bit < 0 || bit > 7)) {
    throw invalidAddress(raw, "位号必须在 0..7（一个字节内）")
  }
}

/** 逐个剥 `model=...;` 前缀。未知前缀直接拒，避免把拼错的机型当成地址正文。 */
function parseModelPrefix(
  raw: string,
  fallback: SiemensModel,
): { readonly rest: string; readonly model: SiemensModel } {
  let text = raw.trim()
  let model = fallback
  for (;;) {
    const match = /^([^;=]+)=([^;]+);(.*)$/su.exec(text)
    if (match === null) break
    const key = (match[1] ?? "").trim().toLowerCase()
    const value = (match[2] ?? "").trim()
    text = match[3] ?? ""
    if (key !== "model") throw invalidAddress(raw, `未知前缀 ${key}=（S7 只认 model=）`)
    model = toModel(raw, value)
  }
  return { rest: text, model }
}

function toModel(raw: string, value: string): SiemensModel {
  const upper = value.toUpperCase()
  for (const candidate of SIEMENS_MODELS) {
    if (candidate.toUpperCase() === upper) return candidate
  }
  throw invalidAddress(raw, `未知机型 model=${value}，可用：${SIEMENS_MODELS.join(" / ")}`)
}

/** 会话实际使用的机型：地址前缀优先，其次连接级 model / 驱动默认值。 */
function modelOf(address: PlcAddress, fallback: SiemensModel): SiemensModel {
  const fromAddress = address.options?.model
  if (typeof fromAddress !== "string") return fallback
  return toModel(address.raw, fromAddress)
}

/** 连接参数 `model` → 机型；大小写归一，非法值落回驱动缺省（URI 层已先校验）。 */
function modelParam(
  value: string | number | boolean | undefined,
  fallback: SiemensModel,
): SiemensModel {
  if (typeof value !== "string") return fallback
  const upper = value.trim().toUpperCase()
  for (const candidate of SIEMENS_MODELS) {
    if (candidate.toUpperCase() === upper) return candidate
  }
  return fallback
}

/**
 * S7 字符串头长度：S7-200 Smart 只有「当前长度」1 字节，其余机型是「最大长度 + 当前长度」2 字节。
 *
 * 会话不解析字符串（字符串是连接层按 `dataType: 'string'` 按字节读的），
 * 但点表迁移时要按机型算「字符串本体从第几字节开始」，所以这条规则作为模块契约导出。
 */
export function s7StringHeaderLength(model: SiemensModel): 1 | 2 {
  return model === "S200Smart" ? 1 : 2
}

/**
 * 机型 → Setup Communication 里请求的 PDU 长度。
 *
 * S7-200 / 200 Smart / 300 只到 240，请求 480 会被拒或协商失败；400/1200/1500 支持 480。
 */
function requestedPduLength(model: SiemensModel): number {
  return model === "S200" || model === "S200Smart" || model === "S300" ? 240 : 480
}

function areaCodeOf(address: PlcAddress): number {
  const fromOptions = address.options?.areaCode
  if (typeof fromOptions === "number") return fromOptions
  const area = address.area
  if (area === undefined) throw invalidAddress(address.raw, "S7 地址缺少区名")
  const code = AREA_CODES[area as SiemensArea]
  if (code === undefined) {
    throw invalidAddress(address.raw, `S7 没有 ${area} 区，可用：${SIEMENS_AREAS.join(" / ")}`)
  }
  return code
}

/**
 * TPKT 定长帧切分：`03 00 len16` 里的 len 含这 4 字节本身。
 *
 * 返回**整帧**（含 TPKT/COTP 头），由 `s7PayloadStart` 再剥 —— 因为建链应答（COTP CC）
 * 根本没有 S7 头，一个解析器要同时服务两种帧。
 */
export function tpktFrameParser(label: string): FrameParser {
  return (buffer) => {
    if (buffer.length < TPKT_HEADER_LENGTH) return undefined
    if (buffer[0] !== 0x03) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `${label} 不是 TPKT 报文（首字节 0x${hex2(buffer[0] ?? 0)}）`,
      })
    }
    const length = ((buffer[2] ?? 0) << 8) | (buffer[3] ?? 0)
    if (length < TPKT_HEADER_LENGTH + COTP_DATA_HEADER_LENGTH) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `${label} 的 TPKT 长度 ${length} 过短`,
        detail: { length },
      })
    }
    // 数据还没收全：TCP 分段是常态，交给传输层继续等。
    if (buffer.length < length) return undefined
    return buffer.slice(0, length)
  }
}

/** S7 PDU 在整帧里的起点：TPKT(4) + COTP 头。COTP 头长度由首字节自述（DT 为 3，CC 为 18）。 */
function s7PayloadStart(frame: Uint8Array): number {
  if (frame.length < TPKT_HEADER_LENGTH + 2) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "S7 响应短于 TPKT+COTP 头" })
  }
  const cotpLength = 1 + (frame[4] ?? 0)
  return TPKT_HEADER_LENGTH + cotpLength
}

interface S7Response {
  readonly parameter: Uint8Array
  readonly data: Uint8Array
}

/**
 * 校验并拆开一条 S7 应答。
 *
 * 顺序刻意是「头 → 错误类/错误码 → 消息号 → 功能码 → 长度」：
 * 先看设备明确的错误，再看是不是我们自己发的那条，最后才谈数据；
 * 反过来的话一条迟到的旧响应会先被当成「数据错位」报出来，日志全是误导。
 */
function parseS7Response(
  frame: Uint8Array,
  label: string,
  expectedMessageId: number,
  expectedFunction: number,
): S7Response {
  const start = s7PayloadStart(frame)
  const body = frame.subarray(start)
  if (body.length < S7_HEADER_LENGTH) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `${label} 响应不足 S7 头 12 字节（实际 ${body.length}）`,
      detail: { label, length: body.length },
    })
  }
  if (body[0] !== 0x32) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `${label} 响应不是 S7 报文（S7 头首字节 0x${hex2(body[0] ?? 0)}）`,
    })
  }
  // 下标已由上面的长度检查保证存在。
  const messageId = ((body[4] ?? 0) << 8) | (body[5] ?? 0)
  const parameterLength = ((body[6] ?? 0) << 8) | (body[7] ?? 0)
  const dataLength = ((body[8] ?? 0) << 8) | (body[9] ?? 0)
  const errorClass = body[10] ?? 0
  const errorCode = body[11] ?? 0
  if (errorClass !== 0 || errorCode !== 0) throw s7DeviceError(errorClass, errorCode, label)
  if (messageId !== expectedMessageId) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `${label} 消息号不匹配：期望 ${expectedMessageId}，收到 ${messageId}`,
      detail: { expected: expectedMessageId, received: messageId },
    })
  }
  if (S7_HEADER_LENGTH + parameterLength + dataLength > body.length) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `${label} 长度不符：头声明参数 ${parameterLength} + 数据 ${dataLength}，实际可用 ${body.length - S7_HEADER_LENGTH}`,
      detail: { parameterLength, dataLength, available: body.length - S7_HEADER_LENGTH },
    })
  }
  const parameter = body.subarray(S7_HEADER_LENGTH, S7_HEADER_LENGTH + parameterLength)
  const data = body.subarray(
    S7_HEADER_LENGTH + parameterLength,
    S7_HEADER_LENGTH + parameterLength + dataLength,
  )
  const functionCode = parameter[0]
  if (functionCode !== expectedFunction) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `${label} 功能码不匹配：期望 0x${hex2(expectedFunction)}，收到 ${
        functionCode === undefined ? "（缺失）" : `0x${hex2(functionCode)}`
      }`,
    })
  }
  return { parameter, data }
}

interface ItemPayload {
  readonly transportSize: number
  /** 协议给的原始长度：按位项是位数，按字节项是字节数。 */
  readonly length: number
  /** 载荷本身（按位项是打包后的字节）。 */
  readonly bytes: Uint8Array
}

/** 取出数据项。返回码不是 0xFF 时 S7 不会给数据，按设备拒绝处理。 */
function extractItem(data: Uint8Array, raw: string): ItemPayload {
  if (data.length < S7_ITEM_HEADER_LENGTH) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `S7 数据项头不足 ${S7_ITEM_HEADER_LENGTH} 字节（实际 ${data.length}）`,
      detail: { raw, length: data.length },
    })
  }
  // 下标已由上面的长度检查保证存在。
  const returnCode = data[0] ?? 0
  const transportSize = data[1] ?? 0
  const length = ((data[2] ?? 0) << 8) | (data[3] ?? 0)
  if (returnCode !== 0xff) {
    throw new PlcError({
      code: "DEVICE_ERROR",
      message: `S7 数据项返回码 0x${hex2(returnCode)}（${describeReturnCode(returnCode)}）：${raw}`,
      detail: { returnCode, raw, transportSize, length },
    })
  }
  const payload = data.subarray(S7_ITEM_HEADER_LENGTH)
  const needed = transportSize === TRANSPORT_SIZE_BIT ? Math.ceil(length / 8) : length
  if (payload.length < needed) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `S7 数据项被截断：声明 ${needed} 字节，实际 ${payload.length}`,
      detail: { raw, transportSize, length, available: payload.length },
    })
  }
  return { transportSize, length, bytes: payload.slice(0, needed) }
}

/**
 * 拆一条多 item 响应。每个数据项按字对齐：数据字节数为奇数时后面有一个填充字节，
 * 下一项从偶地址开始。单点读看不到这个填充；多 item 时漏跳会让后面每一项都错位。
 */
function extractItems(data: Uint8Array, count: number, label: string): readonly ItemPayload[] {
  const items: ItemPayload[] = []
  let cursor = 0
  for (let index = 0; index < count; index += 1) {
    const item = extractItem(data.subarray(cursor), `${label} 第 ${index + 1} 项`)
    items.push(item)
    const needed =
      item.transportSize === TRANSPORT_SIZE_BIT ? Math.ceil(item.length / 8) : item.length
    cursor += S7_ITEM_HEADER_LENGTH + needed
    if (needed % 2 !== 0) cursor += 1
  }
  return items
}

/** 把一个 S7 数据项还原成与单点 `read()` 完全相同的字节口径。 */
function decodeItemPayload(request: PlcReadRequest, payload: ItemPayload): Uint8Array {
  const raw = request.address.raw
  if (request.bit) {
    const count = request.bytes
    if (payload.bytes.length * 8 < count) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `S7 位读返回 ${payload.bytes.length} 字节，不够 ${count} 位：${raw}`,
        detail: { raw, bits: count, bytes: payload.bytes.length },
      })
    }
    const out = new Uint8Array(count)
    for (let index = 0; index < count; index += 1) {
      out[index] = ((payload.bytes[index >> 3] ?? 0) >> (index & 7)) & 1
    }
    return out
  }
  if (payload.bytes.length < request.bytes) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `S7 读返回 ${payload.bytes.length} 字节，少于请求的 ${request.bytes}：${raw}`,
      detail: { raw, requested: request.bytes, received: payload.bytes.length },
    })
  }
  return payload.bytes.slice(0, request.bytes)
}

/** S7 数据项返回码的中文解释（手册 `Data Transport Error Code` 一表）。 */
function describeReturnCode(code: number): string {
  switch (code) {
    case 0x01:
    case 0x02:
    case 0x03:
    case 0x04:
    case 0x05:
      return "硬件故障/访问被拒"
    case 0x06:
      return "不支持该类型"
    case 0x0a:
      return "对象不存在（地址越界或数据块不存在）"
    case 0xff:
      return "成功"
    default:
      return "未知返回码"
  }
}

function s7DeviceError(errorClass: number, errorCode: number, label: string): PlcError {
  return new PlcError({
    code: "DEVICE_ERROR",
    message: `${label} 被设备拒绝：错误类 0x${hex2(errorClass)}，错误码 0x${hex2(errorCode)}`,
    detail: { errorClass, errorCode },
  })
}

function hex2(value: number): string {
  return (value & 0xff).toString(16).padStart(2, "0").toUpperCase()
}

interface ItemSpec {
  readonly areaCode: number
  readonly db: number
  readonly byteAddress: number
  readonly bit: number
  readonly transportSize: number
  readonly length: number
}

/**
 * S7 地址数据项（12 字节）。`item[3]` 是 transportSize（请求侧 0x01 位 / 0x02 字节），
 * `item[9..11]` 是 **24 位位地址** = 字节地址 × 8 + 位号 —— S7 的地址域是位，不是字节。
 */
function buildItem(spec: ItemSpec): Uint8Array {
  const bitAddress = spec.byteAddress * 8 + spec.bit
  return new FrameBuilder()
    .u8s(0x12, 0x0a, 0x10)
    .u8(spec.transportSize)
    .u16be(spec.length)
    .u16be(spec.db)
    .u8(spec.areaCode)
    .u8s((bitAddress >>> 16) & 0xff, (bitAddress >>> 8) & 0xff, bitAddress & 0xff)
    .toBytes()
}

/** 组 TPKT + COTP(DT) + S7 作业帧。长度字段全部由实际内容算，不手写常量。 */
function jobFrame(messageId: number, parameter: Uint8Array, data: Uint8Array): Uint8Array {
  const total =
    TPKT_HEADER_LENGTH + COTP_DATA_HEADER_LENGTH + S7_JOB_HEADER_LENGTH + parameter.length + data.length
  const s7 = new FrameBuilder()
    .u8s(0x32, 0x01, 0x00, 0x00)
    .u16be(messageId)
    .u16be(parameter.length)
    .u16be(data.length)
    .bytes(parameter)
    .bytes(data)
    .toBytes()
  return new FrameBuilder().u8s(0x03, 0x00).u16be(total).u8s(0x02, 0xf0, 0x80).bytes(s7).toBytes()
}

/**
 * COTP 连接请求（CR）。
 *
 * 参数区：`C0 01 0A`（TPDU 1024）、`C1 02 01 00`（源 TSAP）、
 * `C2 02 <类型> <rack<<5 | slot>`（目标 TSAP）。目标 TSAP 的第二个字节的低 5 位
 * 就是「机架号 × 32 + 槽位号」，这也是 PLC4X 里 `remote-rack` / `remote-slot` 的来源。
 *
 * 类型字节决定占用 PLC 的哪种通信资源：
 * - `0x01` PG 连接（1200 / 1500 / 300 / 400），每颗 CPU 只有一条，被上位机占住后
 *   第二家再连会被对端直接 reset；
 * - `0x03` S7 基本通信连接（200 SMART 的 HMI/第三方驱动资源），可与 PG 连接**并存**。
 *   天津 5E160（192.168.31.194）现场：okm-platform 长期占着 PG（TSAP 1000），本驱动用
 *   0100 只能抢到对方空闲的瞬间，故 S200Smart 默认走 0x03。
 */
function buildConnectionRequest(rack: number, slot: number, type: 0x01 | 0x03): Uint8Array {
  const total = TPKT_HEADER_LENGTH + 18
  return new FrameBuilder()
    .u8s(0x03, 0x00)
    .u16be(total)
    .u8s(0x11, 0xe0)
    .u16be(0x0000)
    .u16be(0x0001)
    .u8(0x00)
    .u8s(0xc0, 0x01, 0x0a)
    .u8s(0xc1, 0x02, 0x01, 0x00)
    // 目标 TSAP：高 5 位机架、低 3 位槽位（ISO 8073 / S7 的既有编法）。
    .u8s(0xc2, 0x02, type, ((rack & 0x07) << 5) | (slot & 0x1f))
    .toBytes()
}

/** S7 Setup Communication：协商 PDU 长度与并行作业数。 */
function buildSetupCommunication(messageId: number, pduLength: number): Uint8Array {
  const parameter = new FrameBuilder()
    .u8s(S7_FUNCTION_SETUP, 0x00)
    .u16be(0x0001)
    .u16be(0x0001)
    .u16be(pduLength)
    .toBytes()
  return jobFrame(messageId, parameter, new Uint8Array(0))
}

interface SiemensSessionOptions {
  /** 本次会话按哪个 CPU 机型握手；来自连接参数 `model`，缺省 S200Smart。 */
  readonly model: SiemensModel
  /** 机架号（默认 0）。 */
  readonly rack: number
  /** 槽位号（默认 2 = 1200/1500 的 PG 连接）。 */
  readonly slot: number
  /** Setup Communication 里请求的 PDU 长度；不写按机型取值。 */
  readonly pduSize: number | undefined
}

/**
 * 一条 S7 会话。
 *
 * 握手只做一次（`connect()` 幂等）：COTP CR/CC 建 ISO 连接 → Setup Communication 协商 PDU。
 * 之后每次读写都是一条 TPKT 帧；消息号自增用于识别迟到的旧响应。
 */
export class SiemensSession implements PlcSession {
  private ready = false
  private pending: Promise<void> | undefined
  private messageId = 1

  constructor(
    private readonly context: PlcSessionContext,
    private readonly options: SiemensSessionOptions,
  ) {}

  async connect(): Promise<void> {
    if (this.ready) return
    if (this.pending !== undefined) return await this.pending
    const attempt = this.handshake().then(
      () => {
        this.ready = true
        this.pending = undefined
      },
      (error: unknown) => {
        this.pending = undefined
        throw error
      },
    )
    this.pending = attempt
    return await attempt
  }

  close(): void {
    // 传输由连接层关闭；这里只标记会话失效，下次 read/write 会重新握手。
    this.ready = false
    this.pending = undefined
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    if (request.bytes <= 0) return new Uint8Array(0)
    await this.ensureConnected()
    const address = request.address
    const bits = request.bit
    // 机型这里只用于排障：同一条报文在 200 Smart 与 1200 上的字符串头语义不同，
    // 现场看到读数偏移时，日志里必须能回答「按哪个机型解释的」。
    const model = modelOf(address, this.options.model)
    this.context.log("debug", `[siemens-s7] 读 ${address.raw}`, {
      model,
      area: address.area,
      db: address.db,
      offset: address.offset,
      bit: bits,
      bytes: request.bytes,
    })
    const item = buildItem({
      areaCode: areaCodeOf(address),
      db: address.db ?? 0,
      byteAddress: address.offset,
      // 位读用地址里的位号；字节/字读一律从字节边界开始，位号被忽略（S7 不接受非对齐字访问）。
      bit: bits ? (address.bit ?? 0) : 0,
      transportSize: bits ? 0x01 : 0x02,
      length: request.bytes,
    })
    const parameter = new FrameBuilder().u8s(S7_FUNCTION_READ, 0x01).bytes(item).toBytes()
    const messageId = this.nextMessageId()
    const response = await this.exchange(jobFrame(messageId, parameter, new Uint8Array(0)), "S7 读")
    const parsed = parseS7Response(response, "S7 读", messageId, S7_FUNCTION_READ)
    const payload = extractItem(parsed.data, address.raw)
    if (bits) {
      // 位读：设备回的是打包字节，bit0 是起始位的值；上层要「每字节一个 0/1」，长度 = 位个数。
      const count = request.bytes
      if (payload.bytes.length * 8 < count) {
        throw new PlcError({
          code: "PROTOCOL_ERROR",
          message: `S7 位读返回 ${payload.bytes.length} 字节，不够 ${count} 位：${address.raw}`,
          detail: { raw: address.raw, bits: count, bytes: payload.bytes.length },
        })
      }
      const out = new Uint8Array(count)
      for (let index = 0; index < count; index += 1) {
        out[index] = ((payload.bytes[index >> 3] ?? 0) >> (index & 7)) & 1
      }
      return out
    }
    if (payload.bytes.length < request.bytes) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `S7 读返回 ${payload.bytes.length} 字节，少于请求的 ${request.bytes}：${address.raw}`,
        detail: { raw: address.raw, requested: request.bytes, received: payload.bytes.length },
      })
    }
    return payload.bytes.slice(0, request.bytes)
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const payloadBytes = request.payload
    if (payloadBytes.length === 0) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `写入 ${request.address.raw} 需要至少 1 字节`,
      })
    }
    await this.ensureConnected()
    const address = request.address
    const model = modelOf(address, this.options.model)
    this.context.log("debug", `[siemens-s7] 写 ${address.raw}`, {
      model,
      bytes: payloadBytes.length,
      bit: request.bit,
    })
    const item = buildItem({
      areaCode: areaCodeOf(address),
      db: address.db ?? 0,
      byteAddress: address.offset,
      bit: request.bit ? (address.bit ?? 0) : 0,
      transportSize: 0x02,
      length: payloadBytes.length,
    })
    // 写数据区头：`00 04 <位长度>`，然后才是值；S7 要求数据区总长为偶数。
    // 位写也走这条：与上游一致，一次写 8 位（整字节），因此会覆盖同字节内的邻居位。
    const data = new FrameBuilder()
      .u8s(0x00, 0x04)
      .u16be(payloadBytes.length * 8)
      .bytes(payloadBytes)
    if (payloadBytes.length % 2 !== 0) data.u8(0x00)
    const parameter = new FrameBuilder().u8s(S7_FUNCTION_WRITE, 0x01).bytes(item).toBytes()
    const messageId = this.nextMessageId()
    const response = await this.exchange(jobFrame(messageId, parameter, data.toBytes()), "S7 写")
    parseS7Response(response, "S7 写", messageId, S7_FUNCTION_WRITE)
  }

  /**
   * 一条 Read 作业最多塞多少个变量项。
   *
   * 参数区 = 2 字节（功能码 + 项数）+ 12 字节/项。240 字节 PDU 扣掉 TPKT/COTP/S7 头
   * 后余 221，16 项正好 194 字节，再多项就会顶到响应数据区。
   */
  private static readonly MAX_ITEMS_PER_JOB = 16

  /**
   * 协议层批量读：一条 S7 Read 作业携带多个变量项。
   *
   * S7 的 Read 服务本来就是多 item 的（参数区第二字节即项数），单点读只是 count=1
   * 的特例。这里按 PDU 数据量与项数分批，每批一次 `transport.transact`，
   * 返回顺序与入参一致。单项超过单帧上限时独占一批（与既有单点读口径相同）。
   */
  async readMany(requests: readonly PlcReadRequest[]): Promise<readonly Uint8Array[]> {
    if (requests.length === 0) return []
    await this.ensureConnected()
    const results: Uint8Array[] = new Array(requests.length)
    let cursor = 0
    while (cursor < requests.length) {
      const batch: { request: PlcReadRequest; index: number }[] = []
      let used = 0
      while (cursor < requests.length) {
        const request = requests[cursor]
        if (request === undefined) break
        // 位读响应按打包字节算；数据项按字对齐，奇数长度要补一个字节。
        // 每个额外 item 还要多占 12 字节参数区，不能只按数据区算 PDU 预算。
        const needed = request.bit ? Math.ceil(request.bytes / 8) : request.bytes
        const cost = needed + S7_ITEM_HEADER_LENGTH + 12 + (needed % 2 === 0 ? 0 : 1)
        if (
          batch.length > 0 &&
          (batch.length >= SiemensSession.MAX_ITEMS_PER_JOB ||
            used + cost > SIEMENS_CAPABILITIES.maxBytesPerRequest)
        ) {
          break
        }
        batch.push({ request, index: cursor })
        used += cost
        cursor += 1
      }
      const parameter = new FrameBuilder().u8s(S7_FUNCTION_READ, batch.length)
      for (const { request } of batch) {
        const address = request.address
        parameter.bytes(
          buildItem({
            areaCode: areaCodeOf(address),
            db: address.db ?? 0,
            byteAddress: address.offset,
            bit: request.bit ? (address.bit ?? 0) : 0,
            transportSize: request.bit ? 0x01 : 0x02,
            length: request.bytes,
          }),
        )
      }
      const messageId = this.nextMessageId()
      const response = await this.exchange(
        jobFrame(messageId, parameter.toBytes(), new Uint8Array(0)),
        "S7 批量读",
      )
      const parsed = parseS7Response(response, "S7 批量读", messageId, S7_FUNCTION_READ)
      const payloads = extractItems(parsed.data, batch.length, "S7 批量读")
      batch.forEach(({ request, index }, itemIndex) => {
        const payload = payloads[itemIndex]
        if (payload === undefined) {
          throw new PlcError({
            code: "PROTOCOL_ERROR",
            message: `S7 批量读响应缺少第 ${itemIndex + 1} 项`,
          })
        }
        results[index] = decodeItemPayload(request, payload)
      })
    }
    return results
  }

  /** 协议层批量写：一条 S7 Write 作业携带多个变量项，按 PDU 上限分批。 */
  async writeMany(requests: readonly PlcWriteRequest[]): Promise<void> {
    if (requests.length === 0) return
    await this.ensureConnected()
    let cursor = 0
    while (cursor < requests.length) {
      const batch: PlcWriteRequest[] = []
      let used = 0
      while (cursor < requests.length) {
        const request = requests[cursor]
        if (request === undefined) break
        if (request.payload.length === 0) {
          throw new PlcError({
            code: "INVALID_VALUE",
            message: `写入 ${request.address.raw} 需要至少 1 字节`,
          })
        }
        const padded =
          request.payload.length % 2 === 0 ? request.payload.length : request.payload.length + 1
        const cost = padded + S7_ITEM_HEADER_LENGTH + 12
        if (
          batch.length > 0 &&
          (batch.length >= SiemensSession.MAX_ITEMS_PER_JOB ||
            used + cost > SIEMENS_CAPABILITIES.maxBytesPerRequest)
        ) {
          break
        }
        batch.push(request)
        used += cost
        cursor += 1
      }
      const parameter = new FrameBuilder().u8s(S7_FUNCTION_WRITE, batch.length)
      for (const request of batch) {
        const address = request.address
        parameter.bytes(
          buildItem({
            areaCode: areaCodeOf(address),
            db: address.db ?? 0,
            byteAddress: address.offset,
            bit: request.bit ? (address.bit ?? 0) : 0,
            // 与单点写一致：写项恒按字节解释（长度是字节数），位写覆盖整字节。
            transportSize: 0x02,
            length: request.payload.length,
          }),
        )
      }
      const data = new FrameBuilder()
      for (const request of batch) {
        data.u8s(0x00, 0x04).u16be(request.payload.length * 8).bytes(request.payload)
        if (request.payload.length % 2 !== 0) data.u8(0x00)
      }
      const messageId = this.nextMessageId()
      const response = await this.exchange(
        jobFrame(messageId, parameter.toBytes(), data.toBytes()),
        "S7 批量写",
      )
      parseS7Response(response, "S7 批量写", messageId, S7_FUNCTION_WRITE)
    }
  }

  private async ensureConnected(): Promise<void> {
    if (!this.ready) await this.connect()
  }

  private nextMessageId(): number {
    const id = this.messageId
    this.messageId = (this.messageId + 1) & 0xffff
    return id
  }

  private async exchange(frame: Uint8Array, label: string): Promise<Uint8Array> {
    return await this.context.transport.transact(
      frame,
      tpktFrameParser(label),
      this.context.timeoutMs,
    )
  }

  /** 两步握手。任一步的传输/格式失败都收敛成 CONNECT_FAILED，设备拒绝则原样抛 DEVICE_ERROR。 */
  private async handshake(): Promise<void> {
    const pduLength = this.options.pduSize ?? requestedPduLength(this.options.model)
    try {
      const cc = await this.exchange(
        buildConnectionRequest(
          this.options.rack,
          this.options.slot,
          this.options.model === "S200Smart" ? 0x03 : 0x01,
        ),
        "COTP 连接应答",
      )
      const pduType = cc[5] ?? 0
      if (cc[4] !== 0x11 || pduType !== 0xd0) {
        throw new PlcError({
          code: "CONNECT_FAILED",
          message: `S7 连接被拒绝：COTP 应答类型 0x${hex2(cc[4] ?? 0)}/0x${hex2(pduType)}${
            pduType === 0x80 ? "（DR，对端主动断开）" : ""
          }`,
          detail: { pduType },
        })
      }
      const setupId = this.nextMessageId()
      const setup = await this.exchange(
        buildSetupCommunication(setupId, pduLength),
        "Setup Communication",
      )
      parseS7Response(setup, "Setup Communication", setupId, S7_FUNCTION_SETUP)
      this.context.log("info", "[siemens-s7] 握手完成", {
        model: this.options.model,
        rack: this.options.rack,
        slot: this.options.slot,
        pduLength,
      })
    } catch (error) {
      const info = toPlcError(error, "CONNECT_FAILED")
      // 这四个码各自指向**不同的现场故障**，不能被统一改写成 CONNECT_FAILED：
      // - TIMEOUT：端口通、设备不回（网线插着但 PLC 断电 / 被防火墙吞掉）；
      // - CONNECTION_LOST：握到一半被对端断开；
      // - DEVICE_ERROR：设备明确拒绝（CPU 型号/机架槽位对不上）；
      // - PROTOCOL_ERROR：回了帧但帧不对（多半连到了别的服务）。
      // 全部压成 CONNECT_FAILED，运维就只能从「连不上」开始查，方向从一开始就错。
      const keep: ReadonlySet<string> = new Set([
        "TIMEOUT",
        "CONNECTION_LOST",
        "DEVICE_ERROR",
        "PROTOCOL_ERROR",
      ])
      if (keep.has(info.code)) throw info
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: `S7 握手失败（机型 ${this.options.model}）：${info.message}`,
        cause: error,
      })
    }
  }
}

/**
 * S7 自己的连接参数。
 *
 * 上一个版本把机架 0 / 槽位 2 写死在 COTP 请求里，结果是「换一台 CPU 就得改库」。
 * 现在它们进 URI：`siemens-s7://10.0.0.5:102?rack=0&slot=1`。
 * 别名收 PLC4X 的 `remote-rack` / `remote-slot` 与 `cotp.remote-*`（后者靠 URI 层的
 * 「剥前缀」兜住，这里显式列出来是为了报错清单能列全）。
 */
const SIEMENS_CONNECTION_PARAMETERS: readonly PlcParameterSpec[] = [
  {
    name: "rack",
    aliases: ["remote-rack", "cotp.remote-rack", "rack-no"],
    title: "机架号",
    kind: "int",
    min: 0,
    max: 7,
    default: 0,
    description: "目标 TSAP 的高 5 位；单机架 CPU 恒为 0。",
  },
  {
    name: "slot",
    aliases: ["remote-slot", "cotp.remote-slot", "slot-no"],
    title: "槽位号",
    kind: "int",
    min: 0,
    max: 31,
    default: 2,
    description: "目标 TSAP 的低 3 位；S7-1200/1500 是 2，S7-300 常是 2，S7-400 多为 3。",
  },
  {
    // CPU 机型是**连接级**默认值：Setup Communication 按它选 240 / 480。
    // 地址前缀 `model=S1500;` 仍可逐点覆盖；两处都叫 model，语义都是“按哪个机型解释”。
    // 合并驱动后不再用协议名区分机型（`siemens-s7` / `siemens-s7-200smart` → 一个协议），
    // 现场升级时由迁移给旧 siemens-s7 连接补 model=S1200，保持原来的握手 PDU。
    name: "model",
    aliases: ["plc-type", "plctype", "cpu"],
    title: "CPU 机型",
    kind: "enum",
    values: SIEMENS_MODELS,
    default: "S200Smart",
    description: "决定 Setup Communication 请求的 PDU 长度；地址前缀 model=S1500; 可逐点覆盖。",
  },
  {
    name: "pdu-size",
    aliases: ["pdu-length", "cotp.pdu-size"],
    title: "请求 PDU 长度",
    // 用 int 而不是 enum：Setup Communication 是**协商**，设备会回一个不高于请求值的上限
    // （1200/1500 常见 480、老 CPU 240）。限定成三个固定值会让 960 这类请求在解析期
    // 就被拒，而真正该拒的是「请求值根本不是数」。
    kind: "int",
    min: 64,
    max: 4096,
    description: "Setup Communication 里请求的值；不写按机型（老 CPU 240，1200/1500 480）。",
  },
]

/**
 * S7 不适用的连接级通用参数：见 `createSiemensDriver()` 里的说明。
 *
 * 放在模块级常量而不是内联数组：S7 只有一个驱动，但将来新增机型或通用参数时，
 * 排除清单与参数表必须继续共用同一份声明。
 */
const SIEMENS_CONNECTION_PARAMETER_EXCLUSIONS: readonly string[] = ["zero-based", "byte-order"]

export interface SiemensDriverOptions {
  readonly protocol: string
  readonly defaultModel: SiemensModel
  readonly defaultPort?: number
}

/**
 * 造一个 S7 驱动。
 *
 * 合并后只有一个协议 `siemens-s7-200smart`：机型（S200Smart / S1200 / …）是
 * **连接参数** `model`，不再是第二个协议名。协议名保留历史后缀，是为了让已落库的
 * 连接、组件与地址转换不需要换一套身份；历史 `s7` / `siemens-s7` 由别名归一到它。
 */
export function createSiemensDriver(options: SiemensDriverOptions): PlcDriver {
  return {
    protocol: options.protocol,
    transportKind: "tcp",
    ...(options.defaultPort === undefined ? {} : { defaultPort: options.defaultPort }),
    // S7 线上恒为大端，且字不交换：四边形值 `ABCD`。
    defaultDataFormat: "ABCD",
    capabilities: SIEMENS_CAPABILITIES,
    // COTP CR/CC + Setup Communication 两轮请求都在 connect() 里，握手过了说明对端在应答。
    connectionHandshake: true,
    connectionParameters: SIEMENS_CONNECTION_PARAMETERS,
    // 这两项对 S7 是**恒定值**，界面上给了反而误导：
    // - `zero-based`：`parseSiemensAddress()` 恒按零基字节地址解析（`DB1.DBW0` 的第 0 字节），
    //   没有「手册一基」这回事，改不动；
    // - `byte-order`：S7 线上恒为大端（`ABCD`），连接层虽接受覆盖，但改了就与 PLC 字节序不符，
    //   读出来的浮点/整数会静默错位。让表单不出现，比让人以为自己能配更安全。
    connectionParameterExclusions: SIEMENS_CONNECTION_PARAMETER_EXCLUSIONS,
    parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress {
      return parseSiemensAddress(raw, defaults, options.defaultModel, options.protocol)
    },
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    // S7 的 offset 是字节地址（`DB1.DBB10`），位号另存于 `address.bit`。
    addressUnit(): "byte" {
      return "byte"
    },
    createSession(context: PlcSessionContext): PlcSession {
      const params = context.protocolParams ?? {}
      const rack = intParam(params["rack"], 0)
      const slot = intParam(params["slot"], 2)
      const pduSize = intParam(params["pdu-size"], Number.NaN)
      // 连接参数 `model` 在 URI/扁平入口都已按枚举校验过；这里仍做一次大小写归一，
      // 让直接调用库的测试与脚本也拿到同一个机型，而不是静默落到缺省。
      return new SiemensSession(context, {
        model: modelParam(params["model"], options.defaultModel),
        rack,
        slot,
        pduSize: Number.isNaN(pduSize) ? undefined : pduSize,
      })
    },
    scanAddresses(session: PlcSession, scanOptions: DeviceAddressScanOptions) {
      return scanSiemensAddresses(session, scanOptions, options.protocol)
    },
  }
}

/** S7 扫描：DB 块、位偏移范围来自 `shared/plc-point-areas.ts`。 */
function scanSiemensAddresses(
  session: PlcSession,
  options: DeviceAddressScanOptions,
  protocol: string,
) {
  const source: AddressScanSource = {
    protocol,
    enumerable: true,
    exhaustive: true,
    candidates() {
      const out: AddressCandidate[] = []
      const areas = S7_POINT_AREAS
      for (const area of areas) {
        if (area === "DB") {
          const maxBlock = Math.min(S7_ADDRESS_LIMITS.maxBlock, S7_ADDRESS_LIMITS.minBlock + 16)
          for (let block = S7_ADDRESS_LIMITS.minBlock; block < maxBlock; block += 1) {
            for (let offset = 0; offset <= Math.min(S7_ADDRESS_LIMITS.maxOffset, 32); offset += 2) {
              out.push({
                address: `DB${block}.${offset}`,
                label: `DB${block}.DBW${offset}`,
                bytes: 2,
                bit: false,
              })
            }
          }
          continue
        }
        for (let offset = 0; offset <= Math.min(S7_ADDRESS_LIMITS.maxOffset, 32); offset += 2) {
          out.push({ address: `${area}${offset}`, label: `${area}${offset}`, bytes: 2, bit: false })
        }
      }
      return out
    },
    async read(candidate) {
      const address = parseSiemensAddress(candidate.address, {}, "S1200", protocol)
      return await session.read({ address, bytes: candidate.bytes, bit: candidate.bit })
    },
    classify(error) {
      const info = toPlcError(error, "PROTOCOL_ERROR")
      if (info.code === "DEVICE_ERROR") {
        const detail = info.detail as { returnCode?: number } | undefined
        if (detail?.returnCode === 0x0a) return "not-found"
        return "error"
      }
      if (info.code === "TIMEOUT" || info.code === "CONNECTION_LOST" || info.code === "NOT_CONNECTED" || info.code === "PROTOCOL_ERROR") {
        return "unknown"
      }
      return "error"
    },
  }
  return runAddressScan(source, options)
}

export const siemensDrivers: readonly PlcDriver[] = [
  // 只保留一个 S7 驱动：机型由连接参数 `model` 选择，不再用协议名区分。
  // 旧名 `siemens-s7` / `s7` 等全部由 `shared/uri.ts` 的别名表归一到这个协议。
  createSiemensDriver({
    protocol: "siemens-s7-200smart",
    defaultModel: "S200Smart",
    defaultPort: 102,
  }),
]
