import type { PlcAddress, PlcAddressDefaults } from "../../shared/address.ts"
import { createAddress, invalidAddress, unsupportedAddress } from "../../shared/address.ts"
import { PlcError } from "../../shared/errors.ts"
import type {
  PlcAddressUnit,
  PlcCapabilities,
  PlcDriver,
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../contract.ts"
import { scalarByteWidth } from "../byte-transform.ts"
import { PLC_AREA_LIMITS } from "../../shared/plc-areas.ts"
import { FrameBuilder, asciiToBytes, bytesToAscii, fromHexUpper, toHexUpper } from "../frame.ts"
import type { FrameParser, PlcTransportKind } from "../transport.ts"
import type { PlcDataType } from "../../shared/types.ts"
import type { PlcParameterSpec } from "../../shared/uri.ts"
import type { DeviceAddressScanOptions } from "../../shared/device/contract.ts"
import { runAddressScan, type AddressCandidate, type AddressScanSource } from "./address-scan.ts"
import { PLC_DEVICE_AREAS } from "../../shared/plc-areas.ts"
import { intParam } from "./param.ts"

/**
 * 三菱 MC 协议（MELSEC Communication，3E 帧）。
 *
 * 上游实现：`ts-communication/src/melsec/MelsecMcNet.ts`。移植时改了三处，都是修正：
 *
 * 1. **UDP 帧形状与 TCP 一致**。上游 UDP 版的命令区只有 9 字节（起始地址在 3、设备码在 6、
 *    点数在 7），但它自己的请求长度字段仍按「命令区 + 2」计算 —— 少写的那一个字节是子命令高字节，
 *    于是长度字段与实际帧长自相矛盾，设备要么回错误码要么直接丢帧。子命令是 3E 帧的固定结构
 *    （低字节 00/01，高字节 00），不存在「UDP 少一字节」的变体，所以这里 UDP 只换传输，
 *    帧字节与 TCP 逐字节相同。
 * 2. **位读写按半字节打包**。上游 `ReadBool` 把响应每个字节直接当「一位」用（`content[i] !== 0`），
 *    `Write` 位写又每点发一个字节 —— 而 MC 的位访问是「每字节 2 点，高 4 位是第 1 点、
 *    低 4 位是第 2 点」。照抄会让读到的位整体错位一半，写入则被设备当成点数不符。
 * 3. **响应长度与结束码**。上游只看 `length >= 9 + n` 就取数据，结束码非 0（设备明确拒绝）时
 *    仍把后面的字节当值返回；这里结束码非 0 一律抛 `DEVICE_ERROR`，长度不足抛 `PROTOCOL_ERROR`。
 *
 * 契约提醒：`read()` 不做字节序重排。MC 线上字序是「字内高字节在前、双字低字在前」，
 * 由 `PlcConnectionImpl` 按 `dataFormat`（默认 CDAB）统一处理，驱动再排一次就变成双重交换。
 */

/** 一个 MC 设备的静态属性：设备码、位/字属性、地址进位制。 */
interface MelsecDeviceSpec {
  /** 3E 帧里「设备代码」那一个字节。 */
  readonly code: number
  /** 位设备（M/X/Y/SM/S/B/T/C 等）。字设备（D/W/R/ZR 等）只能按字访问。 */
  readonly bit: boolean
  /** 地址编号的进位制：X/Y/B/W 等用手册里的十六进制写法，其余用十进制。 */
  readonly radix: 10 | 16
}

/**
 * 设备表，取自上游 `MelsecMcNet` 的 `MC` 映射（`[设备码, 是否位设备, 进制]`）。
 * 少一个设备就会在某个点位上报「不支持」，多一个则会把别的设备码发出去 —— 两种都不报错，
 * 前者只是读不到、后者会读错区，所以这张表必须与手册逐一对应。
 */
const MELSEC_DEVICES: Readonly<Record<string, MelsecDeviceSpec>> = {
  M: { code: 0x90, bit: true, radix: 10 },
  X: { code: 0x9c, bit: true, radix: 16 },
  Y: { code: 0x9d, bit: true, radix: 16 },
  SM: { code: 0x91, bit: true, radix: 10 },
  S: { code: 0x98, bit: true, radix: 10 },
  L: { code: 0x92, bit: true, radix: 10 },
  F: { code: 0x93, bit: true, radix: 10 },
  V: { code: 0x94, bit: true, radix: 10 },
  B: { code: 0xa0, bit: true, radix: 16 },
  SB: { code: 0xa1, bit: true, radix: 16 },
  DX: { code: 0xa2, bit: true, radix: 16 },
  DY: { code: 0xa3, bit: true, radix: 16 },
  D: { code: 0xa8, bit: false, radix: 10 },
  SD: { code: 0xa9, bit: false, radix: 10 },
  W: { code: 0xb4, bit: false, radix: 16 },
  SW: { code: 0xb5, bit: false, radix: 16 },
  R: { code: 0xaf, bit: false, radix: 10 },
  Z: { code: 0xcc, bit: false, radix: 10 },
  ZR: { code: 0xb0, bit: false, radix: 10 },
  TN: { code: 0xc2, bit: false, radix: 10 },
  TS: { code: 0xc1, bit: true, radix: 10 },
  TC: { code: 0xc0, bit: true, radix: 10 },
  SS: { code: 0xc7, bit: true, radix: 10 },
  SC: { code: 0xc6, bit: true, radix: 10 },
  SN: { code: 0xc8, bit: false, radix: 10 },
  CN: { code: 0xc5, bit: false, radix: 10 },
  CS: { code: 0xc4, bit: true, radix: 10 },
  CC: { code: 0xc3, bit: true, radix: 10 },
}

const DEVICE_NAMES = Object.keys(MELSEC_DEVICES).join("/")

/** 3E 二进制帧的固定字段。默认值对应「直连 CPU、单站」这一最常见现场。 */
const SUBHEADER_REQUEST = [0x50, 0x00] as const
const SUBHEADER_RESPONSE = [0xd0, 0x00] as const
/**
 * 3E 帧头的网络号 / PC 号 / 模块 I/O / 监视定时器。
 *
 * 这四个值原本是模块级常量。它们**不是常量**：跨网段经网关访问、多 CPU 机柜、
 * 或扫描周期长的设备都需要改。现在默认值不变，但可由连接参数覆盖：
 * `melsec-mc-tcp://10.0.0.5:6000?network-no=0&pc-no=0xff&module-io=0x03ff&monitor-timer=0x0010`。
 */
const DEFAULT_NETWORK_NUMBER = 0x00
/** PC 号 FF = 直连本机 CPU（经网络模块中转时才需要换成模块自己的编号）。 */
const DEFAULT_PC_NUMBER = 0xff
/** 目标模块 I/O 号 0x03FF = 本站 CPU。 */
const DEFAULT_MODULE_IO = 0x03ff
/** 监视定时器，单位 250ms；0x0010 = 4s，比常见设备的扫描周期宽裕。 */
const DEFAULT_MONITOR_TIMER = 0x0010
const CMD_BATCH_READ = 0x04
const CMD_BATCH_WRITE = 0x14
const SUBCOMMAND_WORD = 0x0000
const SUBCOMMAND_BIT = 0x0001

/** 二进制响应头：子头 2 + 网络号 1 + PC 号 1 + I/O 2 + 站号 1 + 数据长 2 = 9 字节。 */
const BINARY_RESPONSE_HEADER = 9
/** ASCII 响应头：「D000」4 + 网络号 2 + PC 号 2 + I/O 4 + 站号 2 + 数据长 4 = 18 字符。 */
const ASCII_RESPONSE_HEADER = 18

/**
 * 单帧上限 960 字节 = 480 字。
 *
 * 3E 命令区的点数虽然是 16 位，但设备实际按「一个字 2 字节」回包，现场设备普遍在 960 字节
 * 左右封顶；声明更大只会让连接层不切段、然后在大点表上超时。超出的部分由连接层按元素宽度切段。
 */
const MELSEC_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  bitWrite: true,
  maxBytesPerRequest: 960,
  addressScan: true,
  enumerable: true,
  exhaustive: true,
}

/**
 * 解析三菱地址：`[station=N;]设备名 + 编号`，如 `D100`、`M0`、`X1F`、`ZR512`、`station=2;D100`。
 *
 * `station` 前缀对应该帧「站号」字节（多站/多 drop 场景），默认 0；网络号与 PC 号保持
 * 「0 / FF」的直连默认值，需要经网络模块中转时应另外封装，不在地址文本里表达。
 *
 * `offset` 是**设备号本身**（零基），`zeroBased` 固定 true：MC 的地址就是设备编号，
 * 没有 Modbus 那种「40001 手册地址」的换算，写 false 只会让上层多减一次。
 */
export function parseMelsecAddress(
  raw: string,
  defaults: PlcAddressDefaults = {},
  protocol = "melsec-mc-tcp",
): PlcAddress {
  const { rest, station } = splitStationPrefix(raw)
  const text = rest.trim()
  if (text.length === 0) throw invalidAddress(raw, "地址为空")
  const match = /^([A-Za-z]+)([0-9A-Fa-f]+)$/u.exec(text)
  if (match === null) {
    throw invalidAddress(raw, "三菱地址格式应为「设备名 + 编号」，例如 D100 / M0 / X1F / ZR512")
  }
  const area = (match[1] ?? "").toUpperCase()
  const spec = MELSEC_DEVICES[area]
  if (spec === undefined) {
    throw invalidAddress(raw, `不支持的三菱设备：${area}（支持 ${DEVICE_NAMES}）`)
  }
  const digits = match[2] ?? ""
  // 十六进制设备（X/Y/B/W…）允许 A-F，十进制设备必须全是数字：
  // 否则 `D1F` 会被 parseInt(…, 10) 截成 1，变成一个「能读但读错区」的地址。
  if (spec.radix === 10 && !/^\d+$/u.test(digits)) {
    throw invalidAddress(raw, `${area} 是十进制设备，编号只能包含 0-9：${digits}`)
  }
  const offset = Number.parseInt(digits, spec.radix)
  // 3E 帧的设备号是 3 字节，超出就发不出去（会被截断成另一个设备号）。
  const limits = PLC_AREA_LIMITS.melsec
  if (!Number.isSafeInteger(offset) || offset < limits.min || offset > limits.max) {
    throw invalidAddress(raw, `${area} 的${limits.label}超出 ${limits.min}..${limits.max}：${digits}`)
  }
  return createAddress(
    {
      protocol,
      raw,
      area,
      offset,
      zeroBased: true,
      ...(station === undefined ? {} : { station }),
      options: {
        deviceCode: spec.code,
        hexDevice: spec.radix === 16 ? 1 : 0,
        bitDevice: spec.bit ? 1 : 0,
      },
    },
    defaults,
  )
}

/** 剥离开头的 `station=N;` / `s=N;` 前缀；其余前缀一律当错误，避免拼错后静默忽略。 */
function splitStationPrefix(raw: string): { rest: string; station?: number } {
  let text = raw.trim()
  let station: number | undefined
  for (;;) {
    const match = /^([A-Za-z]+)\s*=\s*([^;]*);/u.exec(text)
    if (match === null) break
    const key = (match[1] ?? "").toLowerCase()
    if (key !== "station" && key !== "s") {
      throw invalidAddress(raw, `未知的地址前缀 ${key}=（只支持 station= / s=）`)
    }
    const value = Number((match[2] ?? "").trim())
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      throw invalidAddress(raw, `station 必须是 0..255 的整数：${match[2] ?? ""}`)
    }
    station = value
    text = text.slice(match[0].length)
  }
  return station === undefined ? { rest: text } : { rest: text, station }
}

/** 会话选项：ASCII 与二进制只差编码，读写逻辑共用一份。 */
export interface MelsecSessionOptions {
  readonly ascii: boolean
  /** 错误信息里标识协议，避免四个变体的告警混在一起时分不清。 */
  readonly label: string
  /** 3E 帧头的四个可配置字段（默认值见 `DEFAULT_*`）。 */
  readonly header: MelsecHeader
  /** 连接级默认站号（帧头 `station` 字节）；地址里的 `station=N;` 优先。 */
  readonly defaultStation: number
}

/** 3E 帧头的可配置部分。 */
export interface MelsecHeader {
  readonly networkNumber: number
  readonly pcNumber: number
  readonly moduleIo: number
  readonly monitorTimer: number
}

/**
 * 3E 帧会话（二进制 / ASCII 共用）。
 *
 * 位读与字读走同一个命令（0x04），只靠子命令区分；位写与字写同理（0x14）。
 * 因此这里的 `exchange` 只关心「点数、子命令、有没有 payload」，编码差异留给 `encodeRequest`
 * 与 `decodeResponse`。
 */
export class MelsecSession implements PlcSession {
  constructor(
    private readonly context: PlcSessionContext,
    private readonly options: MelsecSessionOptions,
  ) {}

  async connect(): Promise<void> {
    // MC 3E 没有会话层握手：TCP 连上 / UDP 绑定完成就能直接收发请求帧。
  }

  close(): void {
    // 传输由连接层关闭；这里没有协议层的状态需要释放。
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const spec = deviceSpec(request.address)
    if (request.bytes <= 0) return new Uint8Array(0)
    if (request.bit) {
      if (!spec.bit) {
        throw unsupportedAddress(
          request.address.raw,
          `${request.address.area} 是字设备，没有位；请用 bool 之外的 dataType 按字读取`,
        )
      }
      const data = await this.exchange({
        command: CMD_BATCH_READ,
        bit: true,
        address: request.address,
        spec,
        points: request.bytes,
      })
      const expected = Math.ceil(request.bytes / 2)
      if (data.length < expected) {
        throw new PlcError({
          code: "PROTOCOL_ERROR",
          message: `${this.options.label} 位读响应短于请求：需要 ${expected} 字节，收到 ${data.length}`,
          detail: { expected, received: data.length, bits: request.bytes },
        })
      }
      return unpackNibbles(data, request.bytes)
    }
    if (request.bytes % 2 !== 0) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `三菱按字读写，字节数必须是偶数，实际 ${request.bytes}`,
        detail: { bytes: request.bytes },
      })
    }
    const data = await this.exchange({
      command: CMD_BATCH_READ,
      bit: false,
      address: request.address,
      spec,
      points: request.bytes / 2,
    })
    if (data.length < request.bytes) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `${this.options.label} 读响应短于请求：需要 ${request.bytes} 字节，收到 ${data.length}`,
        detail: { expected: request.bytes, received: data.length },
      })
    }
    return data.slice(0, request.bytes)
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const spec = deviceSpec(request.address)
    const { payload } = request
    if (payload.length === 0) {
      throw new PlcError({ code: "INVALID_VALUE", message: "三菱写操作需要至少一个值" })
    }
    if (request.bit) {
      if (!spec.bit) {
        throw unsupportedAddress(
          request.address.raw,
          `${request.address.area} 是字设备，不能按位写`,
        )
      }
      await this.exchange({
        command: CMD_BATCH_WRITE,
        bit: true,
        address: request.address,
        spec,
        points: payload.length,
        // 契约给的是「每字节一位」，线上是「每字节两点、高半字节在前」。
        payload: packNibbles(payload),
      })
      return
    }
    if (payload.length % 2 !== 0) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `三菱按字写，payload 必须是偶数字节，实际 ${payload.length}`,
        detail: { bytes: payload.length },
      })
    }
    await this.exchange({
      command: CMD_BATCH_WRITE,
      bit: false,
      address: request.address,
      spec,
      points: payload.length / 2,
      payload,
    })
  }

  private async exchange(options: {
    readonly command: number
    readonly bit: boolean
    readonly address: PlcAddress
    readonly spec: MelsecDeviceSpec
    readonly points: number
    readonly payload?: Uint8Array
  }): Promise<Uint8Array> {
    if (options.points <= 0 || options.points > 0xffff) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `三菱单帧点数必须在 1..65535：${options.points}`,
        detail: { points: options.points },
      })
    }
    const station = options.address.station ?? this.options.defaultStation
    const frame = encodeRequest(options, station, this.options.ascii, this.options.header)
    const parser = this.options.ascii ? asciiResponseParser : binaryResponseParser
    const response = await this.context.transport.transact(frame, parser, this.context.timeoutMs)
    return this.options.ascii
      ? decodeAsciiResponse(response, this.options.label)
      : decodeBinaryResponse(response, this.options.label)
  }
}

function deviceSpec(address: PlcAddress): MelsecDeviceSpec {
  const area = address.area
  if (area === undefined) throw invalidAddress(address.raw, "三菱地址缺少设备名")
  const spec = MELSEC_DEVICES[area]
  if (spec === undefined) {
    throw invalidAddress(address.raw, `不支持的三菱设备：${area}（支持 ${DEVICE_NAMES}）`)
  }
  return spec
}

/** 3E 命令区（二进制形态，10 字节 + 可选数据）。ASCII 帧只是把它逐字节展开成十六进制。 */
function encodeCommand(options: {
  readonly command: number
  readonly bit: boolean
  readonly address: PlcAddress
  readonly spec: MelsecDeviceSpec
  readonly points: number
  readonly payload?: Uint8Array
}): Uint8Array {
  const offset = options.address.offset
  const builder = new FrameBuilder()
    .u8(0x01)
    .u8(options.command)
    // 子命令：低字节 00=字 / 01=位，高字节固定 00。
    .u16le(options.bit ? SUBCOMMAND_BIT : SUBCOMMAND_WORD)
    // 设备号 3 字节小端。
    .u8(offset & 0xff)
    .u8((offset >>> 8) & 0xff)
    .u8((offset >>> 16) & 0xff)
    .u8(options.spec.code)
    .u16le(options.points)
  if (options.payload !== undefined) builder.bytes(options.payload)
  return builder.toBytes()
}

function encodeRequest(
  options: Parameters<typeof encodeCommand>[0],
  station: number,
  ascii: boolean,
  header: MelsecHeader,
): Uint8Array {
  const command = encodeCommand(options)
  if (!ascii) {
    const builder = new FrameBuilder()
      .u8s(...SUBHEADER_REQUEST)
      .u8(header.networkNumber)
      .u8(header.pcNumber)
      .u16le(header.moduleIo)
      .u8(station)
      // 请求数据长 = 命令区 + 监视定时器（2 字节）。
      .u16le(command.length + 2)
      .u16le(header.monitorTimer)
      .bytes(command)
    return builder.toBytes()
  }
  // ASCII：所有数值字段按「正常十六进制写法」展开（不是二进制那样小端倒序），
  // 数据长按字符数计（命令区 + 定时器的每个字节 2 个字符）。
  const text =
    "5000" +
    hex(header.networkNumber, 2) +
    hex(header.pcNumber, 2) +
    hex(header.moduleIo, 4) +
    hex(station, 2) +
    hex((command.length + 2) * 2, 4) +
    hex(header.monitorTimer, 4)
  return asciiToBytes(text + toHexUpper(command))
}

/** 二进制响应：数据长字段覆盖「结束码 + 数据」，所以总长 = 9 + 数据长。 */
const binaryResponseParser: FrameParser = (buffer) => {
  if (buffer.length < BINARY_RESPONSE_HEADER + 2) return undefined
  if (buffer[0] !== SUBHEADER_RESPONSE[0] || buffer[1] !== SUBHEADER_RESPONSE[1]) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `三菱响应子头应为 D0 00，实际 ${(buffer[0] ?? 0).toString(16)} ${(buffer[1] ?? 0).toString(16)}`,
      detail: { byte0: buffer[0], byte1: buffer[1] },
    })
  }
  const length = (buffer[7] ?? 0) | ((buffer[8] ?? 0) << 8)
  const total = BINARY_RESPONSE_HEADER + length
  // 头没收全或数据还没到齐都继续等：TCP 分段是常态，不能当成「帧非法」。
  if (buffer.length < total) return undefined
  return buffer.slice(0, total)
}

/** ASCII 响应：头 18 字符，数据长按字符计（含 4 字符结束码）。 */
const asciiResponseParser: FrameParser = (buffer) => {
  if (buffer.length < ASCII_RESPONSE_HEADER + 4) return undefined
  const text = bytesToAscii(buffer.subarray(0, ASCII_RESPONSE_HEADER)).toUpperCase()
  if (!text.startsWith("D000")) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `三菱 ASCII 响应子头应为 D000，实际 ${text.slice(0, 4)}`,
      detail: { subheader: text.slice(0, 4) },
    })
  }
  const length = Number.parseInt(text.slice(14, 18), 16)
  if (Number.isNaN(length)) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `三菱 ASCII 响应数据长字段不是十六进制：${text.slice(14, 18)}`,
    })
  }
  const total = ASCII_RESPONSE_HEADER + length
  if (buffer.length < total) return undefined
  return buffer.slice(0, total)
}

function decodeBinaryResponse(frame: Uint8Array, label: string): Uint8Array {
  const length = (frame[7] ?? 0) | ((frame[8] ?? 0) << 8)
  if (length < 2) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `${label} 响应数据长字段非法（连结束码都放不下）：${length}`,
      detail: { length },
    })
  }
  const endCode = (frame[9] ?? 0) | ((frame[10] ?? 0) << 8)
  if (endCode !== 0) throw deviceError(endCode, label)
  return frame.slice(11)
}

function decodeAsciiResponse(frame: Uint8Array, label: string): Uint8Array {
  const text = bytesToAscii(frame).toUpperCase()
  const length = Number.parseInt(text.slice(14, 18), 16)
  if (Number.isNaN(length) || length < 4) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `${label} ASCII 响应数据长字段非法：${text.slice(14, 18)}`,
    })
  }
  const endCode = Number.parseInt(text.slice(18, 22), 16)
  if (Number.isNaN(endCode)) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `${label} ASCII 响应结束码不是十六进制：${text.slice(18, 22)}`,
    })
  }
  if (endCode !== 0) throw deviceError(endCode, label)
  return fromHexUpper(text.slice(22, ASCII_RESPONSE_HEADER + length))
}

/** 结束码非 0 = 设备明确拒绝（无此设备号、点数超限、CPU 报错……），原文带进 detail。 */
function deviceError(endCode: number, label: string): PlcError {
  const code = endCode.toString(16).toUpperCase().padStart(4, "0")
  return new PlcError({
    code: "DEVICE_ERROR",
    message: `${label} 设备返回结束码 0x${code}`,
    detail: { endCode },
  })
}

/**
 * 位读响应拆包：每字节两点，**高 4 位是前一点**、低 4 位是后一点，非 0 即 true。
 * 返回「每字节一位」的 0/1 序列，长度 = 请求的位数（末字节后半可能不存在，按 0 处理）。
 */
export function unpackNibbles(data: Uint8Array, bits: number): Uint8Array {
  const out = new Uint8Array(bits)
  for (let index = 0; index < bits; index += 1) {
    const byte = data[index >> 1] ?? 0
    const nibble = (index & 1) === 0 ? byte >> 4 : byte & 0x0f
    out[index] = nibble === 0 ? 0 : 1
  }
  return out
}

/** 位写打包：与 `unpackNibbles` 互逆，奇数点末尾补半字节 0。 */
export function packNibbles(values: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(values.length / 2))
  for (let index = 0; index < values.length; index += 1) {
    if ((values[index] ?? 0) === 0) continue
    const at = index >> 1
    out[at] = (out[at] ?? 0) | ((index & 1) === 0 ? 0x10 : 0x01)
  }
  return out
}

/** 定宽大写十六进制（ASCII 帧的数值字段）。 */
function hex(value: number, width: number): string {
  return (value >>> 0).toString(16).toUpperCase().padStart(width, "0")
}

/**
 * 三菱 MC 自己的连接参数。
 *
 * 上一个版本把 3E 帧头的网络号 / PC 号 / 模块 I/O / 监视定时器全部写死在模块里。
 * 这些值在多 CPU、经网关跨网段、或在扫描周期长的设备上都要改，硬编码等于
 * 「换一台设备就得改库」。现在进 URI，默认值与原来逐字节一致。
 *
 * `station` 与地址前缀 `station=N;` 是同一件事：前者是连接级默认，后者按点位覆盖。
 */
const MELSEC_CONNECTION_PARAMETERS: readonly PlcParameterSpec[] = [
  {
    name: "station",
    aliases: ["s", "station-no", "network-station"],
    title: "站号（3E 帧头）",
    kind: "int",
    min: 0,
    max: 255,
    default: 0,
    role: "station",
    description: "多站/多 drop 时的目标站号；点位地址里的 station=N; 优先。",
  },
  {
    name: "network-no",
    aliases: ["network-number", "network"],
    title: "网络号",
    kind: "int",
    min: 0,
    max: 255,
    default: DEFAULT_NETWORK_NUMBER,
    description: "跨网段经网关访问时才非 0。",
  },
  {
    name: "pc-no",
    aliases: ["pc-number"],
    title: "PC 号",
    kind: "hex",
    default: DEFAULT_PC_NUMBER,
    description: "0xff = 直连本机 CPU；经网络模块中转时换成模块自己的编号。",
  },
  {
    name: "module-io",
    aliases: ["module-io-no", "module-io-number"],
    title: "模块 I/O 号",
    kind: "hex",
    default: DEFAULT_MODULE_IO,
    description: "0x03ff = 本站 CPU。",
  },
  {
    name: "module-station",
    aliases: ["module-station-no"],
    title: "模块站号",
    kind: "int",
    min: 0,
    max: 255,
    default: 0,
    description: "目标模块在多 drop 网络里的站号；单机恒为 0。",
  },
  {
    name: "monitor-timer",
    aliases: ["monitor-timer-value", "timer"],
    title: "监视定时器",
    kind: "hex",
    default: DEFAULT_MONITOR_TIMER,
    description: "单位 250ms；0x0010 = 4s。",
  },
]

export interface MelsecDriverOptions {
  readonly protocol: string
  readonly transportKind: PlcTransportKind
  /** true 走 3E ASCII 帧，false 走 3E 二进制帧。 */
  readonly ascii: boolean
  readonly defaultPort?: number
}

/**
 * 造一个三菱驱动。四个入口（二进制/ASCII × TCP/UDP）只在**编码与传输**上不同，
 * 地址解析、帧结构、读写逻辑共用同一份实现。
 */
export function createMelsecDriver(options: MelsecDriverOptions): PlcDriver {
  return {
    protocol: options.protocol,
    transportKind: options.transportKind,
    ...(options.defaultPort === undefined ? {} : { defaultPort: options.defaultPort }),
    // 线上字序「字内高字节在前、双字低字在前」——与 Modbus 同形，故为 CDAB。
    defaultDataFormat: "CDAB",
    capabilities: MELSEC_CAPABILITIES,
    // 3E 帧没有会话层握手：`connect()` 只表示 TCP 连上 / UDP 绑定完成。
    connectionHandshake: false,
    connectionParameters: MELSEC_CONNECTION_PARAMETERS,
    parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress {
      return parseMelsecAddress(raw, defaults, options.protocol)
    },
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    // 位设备（M/X/Y/…）的 offset 是位号；字设备（D/W/R/…）的 offset 是字号。
    // 不声明的话连接层按字节推进，大点表切段后第二段会跳到第 960 个字，读出来整段错位。
    addressUnit(address, bit): PlcAddressUnit {
      return bit || deviceSpec(address).bit ? "bit" : "word"
    },
    createSession(context: PlcSessionContext): PlcSession {
      const params = context.protocolParams ?? {}
      return new MelsecSession(context, {
        ascii: options.ascii,
        label: options.protocol,
        header: {
          networkNumber: intParam(params["network-no"], DEFAULT_NETWORK_NUMBER),
          pcNumber: intParam(params["pc-no"], DEFAULT_PC_NUMBER),
          moduleIo: intParam(params["module-io"], DEFAULT_MODULE_IO),
          monitorTimer: intParam(params["monitor-timer"], DEFAULT_MONITOR_TIMER),
        },
        defaultStation: intParam(params["station"], 0),
      })
    },
    scanAddresses(session: PlcSession, scanOptions: DeviceAddressScanOptions) {
      return scanMelsecAddresses(session, scanOptions, options.protocol)
    },
  }
}

/** 三菱 MC 扫描：只用协议明确结束码判缺失。 */
function scanMelsecAddresses(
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
      for (const area of PLC_DEVICE_AREAS.melsec) {
        const bit = area.boolOnly === true
        for (let offset = 0; offset <= Math.min(PLC_AREA_LIMITS.melsec.max, 32); offset += 1) {
          out.push({ address: `${area.value}${offset}`, bytes: bit ? 1 : 2, bit })
        }
      }
      return out
    },
    async read(candidate) {
      const address = parseMelsecAddress(candidate.address, {}, protocol)
      return await session.read({ address, bytes: candidate.bytes, bit: candidate.bit })
    },
    classify(error) {
      if (error instanceof PlcError && error.code === "DEVICE_ERROR") {
        const detail = error.detail as { endCode?: number } | undefined
        return detail?.endCode === 0xc051 || detail?.endCode === 0xc059 ? "not-found" : "error"
      }
      if (error instanceof PlcError && (error.code === "TIMEOUT" || error.code === "CONNECTION_LOST" || error.code === "NOT_CONNECTED" || error.code === "PROTOCOL_ERROR")) {
        return "unknown"
      }
      return "error"
    },
  }
  return runAddressScan(source, options)
}

/** 三菱 MC 的四个入口。TCP/UDP 默认端口都是 6000（MC 协议的惯例端口）。 */
export const melsecDrivers: readonly PlcDriver[] = [
  createMelsecDriver({
    protocol: "melsec-mc-tcp",
    transportKind: "tcp",
    ascii: false,
    defaultPort: 6000,
  }),
  createMelsecDriver({
    protocol: "melsec-mc-udp",
    transportKind: "udp",
    ascii: false,
    defaultPort: 6000,
  }),
  createMelsecDriver({
    protocol: "melsec-mc-ascii-tcp",
    transportKind: "tcp",
    ascii: true,
    defaultPort: 6000,
  }),
  createMelsecDriver({
    protocol: "melsec-mc-ascii-udp",
    transportKind: "udp",
    ascii: true,
    defaultPort: 6000,
  }),
]
