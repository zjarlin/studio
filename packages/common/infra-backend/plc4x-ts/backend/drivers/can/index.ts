/**
 * CAN 总线（经典 CAN 2.0A/B 原始帧）驱动。
 *
 * ## 为什么是「原始帧」而不是 CANopen 对象字典
 *
 * 现场把 CAN 接进采集系统有三条路：
 * 1. 网关转 Modbus TCP（Moxa MGate 5121、USR-CAN528 这类）—— 本包已经能用 Modbus 读；
 * 2. CiA 309-3（`sdo read` 这类 ASCII 命令）—— 每家网关的命令方言不同，驱动里写死
 *    一种等于只支持一家；
 * 3. 网关做**原始帧透传**（slcan over TCP、周立功兼容的 5 字节头协议）—— 这一层是
 *    「CAN 帧」本身，不猜应用层。
 *
 * 本驱动走第 3 条：地址就是仲裁号，读出来就是该帧的 8 字节数据域。
 * CANopen 的 `0x600+node` / PDO 映射由点位换算或上层解释，本层不理解对象字典。
 *
 * ## 线上帧（32 字节定长）
 *
 * ```
 * A5 5A | type 01 | seq u8 | can-id u32 LE | dlc u8 | data[8] | pad[14] | 0x00
 * ```
 *
 * 请求：`type=0x01`，`dlc` 为期望长度，数据域为写值（读时全 0）。
 * 响应：同 `seq`、`can-id`，`dlc` 为实际长度；尾部保留位忽略。
 * 解析在缓冲区里找 `A5 5A`，前导噪声按字节跳过（网关偶尔带 MEB 头）。
 *
 * 帧格式是本驱动的约定，不是「所有 CAN 网关都这样」：现场若用的是 slcan / 周立功
 * 二进制帧，需要用本包的 `canFrameCodec` 扩展点或运行期源码驱动改 `buildCanFrame`
 * 与 parser，不能把别的帧硬塞进来。
 */
import { scalarByteWidth } from "../../byte-transform.ts"
import { PlcError } from "../../../shared/errors.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import {
  CAN_ID_MAX,
  CAN_MAX_DATA_BYTES,
  parseCanAddressParts,
  type CanAddressParts,
} from "../../../shared/can.ts"
import type {
  PlcAddressUnit,
  PlcCapabilities,
  PlcDriver,
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../../contract.ts"
import type { PlcParameterSpec } from "../../../shared/uri.ts"
import type { PlcDataType } from "../../../shared/types.ts"
import { FrameBuilder } from "../../frame.ts"
import type { FrameParser } from "../../transport.ts"

export const CAN_FRAME_MAGIC = 0xa5
export const CAN_FRAME_END = 0x5a
const CAN_PACKET_BYTES = 32
const CAN_FRAME_TYPE = 0x01

/** CAN 位读：1 字节一位，与连接层的位口径一致。 */
const CAN_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  bitWrite: true,
  maxBytesPerRequest: CAN_MAX_DATA_BYTES,
}

const CAN_TRANSPORT_KINDS = ["tcp", "udp", "serial"] as const
type CanTransportKind = (typeof CAN_TRANSPORT_KINDS)[number]

function canConnectionParameters(): readonly PlcParameterSpec[] {
  return [
    {
      name: "can-id",
      aliases: ["canid", "id"],
      title: "默认帧号",
      kind: "string",
      role: "station",
      description: "点位地址里没写帧号时落到这里，例如 0x123 / 0x18FF0001（扩展帧）。",
    },
  ]
}

/** 地址解析：供驱动与平台地址换算共用。 */
export function parseCanAddress(
  raw: string,
  defaults: PlcAddressDefaults = {},
  protocol = "can",
): PlcAddress {
  let parts: CanAddressParts
  try {
    parts = parseCanAddressParts(raw)
  } catch (error) {
    throw new PlcError({
      code: "INVALID_ADDRESS",
      message: `CAN 地址不合法：${raw}（${error instanceof Error ? error.message : String(error)}）`,
      detail: { raw },
    })
  }
  return {
    protocol,
    raw,
    area: parts.byte === undefined ? "frame" : "bit",
    offset: parts.canId,
    zeroBased: true,
    ...(parts.bit === undefined ? {} : { bit: parts.bit }),
    options: {
      extended: parts.extended ? 1 : 0,
      ...(parts.byte === undefined ? {} : { byte: parts.byte }),
      ...(parts.bit === undefined ? {} : { bit: parts.bit }),
      ...(parts.data === undefined ? {} : { data: parts.data.toUpperCase() }),
    },
  }
}

/** 一帧请求/响应的线上表示。 */
export interface CanFrame {
  readonly seq: number
  readonly canId: number
  readonly data: Uint8Array
}

export function buildCanFrame(frame: CanFrame): Uint8Array {
  const builder = new FrameBuilder()
  builder.u8(CAN_FRAME_MAGIC).u8(CAN_FRAME_END).u8(CAN_FRAME_TYPE).u8(frame.seq & 0xff)
  builder
    .u8(frame.canId & 0xff)
    .u8((frame.canId >>> 8) & 0xff)
    .u8((frame.canId >>> 16) & 0xff)
    .u8((frame.canId >>> 24) & 0xff)
  const data = new Uint8Array(CAN_MAX_DATA_BYTES)
  data.set(frame.data.slice(0, CAN_MAX_DATA_BYTES))
  builder.u8(data.length).bytes(data)
  // 32 字节里余下的 14 字节是厂商保留位：写 0，读回时忽略。
  builder.pad(CAN_PACKET_BYTES)
  return builder.toBytes()
}

/** 从一段字节流里找一帧 32 字节报文；数据不够返回 `undefined`，前导噪声按字节跳过。 */
export function scanCanFrame(
  buffer: Uint8Array,
  expectedSeq?: number,
  expectedId?: number,
): CanFrame | undefined {
  let cursor = 0
  while (cursor + CAN_PACKET_BYTES <= buffer.length) {
    if (buffer[cursor] !== CAN_FRAME_MAGIC || buffer[cursor + 1] !== CAN_FRAME_END) {
      cursor += 1
      continue
    }
    const base = cursor
    const type = buffer[base + 2]!
    const seq = buffer[base + 3]!
    const canId =
      buffer[base + 4]! | (buffer[base + 5]! << 8) | (buffer[base + 6]! << 16) | (buffer[base + 7]! << 24)
    const dlc = buffer[base + 8]!
    if (type !== CAN_FRAME_TYPE || dlc > CAN_MAX_DATA_BYTES) {
      cursor += 1
      continue
    }
    if ((expectedSeq !== undefined && seq !== expectedSeq) || (expectedId !== undefined && canId !== expectedId)) {
      cursor += 1
      continue
    }
    const data = buffer.slice(base + 9, base + 9 + dlc)
    return { seq, canId, data }
  }
  return undefined
}

/** 线上帧 → 连接层要的字节口径；字段模式在这里切片。 */
function materialize(
  parts: CanAddressParts,
  frame: CanFrame,
  request: { bytes: number; bit: boolean },
): Uint8Array {
  if (parts.byte === undefined) {
    if (request.bit) return bitsOf(frame.data, request.bytes)
    const out = new Uint8Array(request.bytes)
    out.set(frame.data.slice(0, Math.min(frame.data.length, request.bytes)))
    return out
  }
  const start = parts.byte
  if (request.bit) {
    // 位模式：请求 bytes 是位个数，从该字节的 bit 位起逐位展开。
    const out = new Uint8Array(request.bytes)
    const bit = parts.bit ?? 0
    for (let index = 0; index < request.bytes; index += 1) {
      const absolute = start * 8 + bit + index
      const byteValue = frame.data[absolute >> 3] ?? 0
      out[index] = (byteValue >> (absolute & 7)) & 1
    }
    return out
  }
  const out = new Uint8Array(request.bytes)
  for (let index = 0; index < request.bytes; index += 1) {
    out[index] = frame.data[start + index] ?? 0
  }
  return out
}

function bitsOf(data: Uint8Array, bits: number): Uint8Array {
  const out = new Uint8Array(bits)
  for (let index = 0; index < bits; index += 1) {
    out[index] = ((data[index >> 3] ?? 0) >> (index & 7)) & 1
  }
  return out
}

export class CanSession implements PlcSession {
  private seq = 0
  private readonly defaultCanId: number | undefined

  constructor(
    private readonly context: PlcSessionContext,
    defaultCanId?: number,
  ) {
    this.defaultCanId = defaultCanId
  }

  async connect(): Promise<void> {
    // CAN 网关没有协议层握手：链路通即就绪。设备在不在，读一次才知道。
  }

  close(): void {
    // 传输由连接层关闭。
  }

  private nextSeq(): number {
    this.seq = (this.seq + 1) & 0xff
    return this.seq
  }

  private async roundTrip(canId: number, data: Uint8Array): Promise<CanFrame> {
    const seq = this.nextSeq()
    const request = buildCanFrame({ seq, canId, data })
    const parser: FrameParser = (buffer) => {
      const frame = scanCanFrame(buffer, seq, canId)
      if (frame === undefined) return undefined
      return new Uint8Array(frame.data)
    }
    const payload = await this.context.transport.transact(request, parser, this.context.timeoutMs)
    // 响应可能比 8 字节短（设备只回有效数据）；补齐到 8 字节，帧内取位按整帧读。
    const data8 = new Uint8Array(CAN_MAX_DATA_BYTES)
    data8.set(payload.slice(0, CAN_MAX_DATA_BYTES))
    return { seq, canId, data: data8 }
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const parts = parseCanParts(request.address)
    const frame = await this.roundTrip(parts.canId, new Uint8Array(0))
    return materialize(parts, frame, { bytes: request.bytes, bit: request.bit })
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const parts = parseCanParts(request.address)
    if (parts.byte === undefined) {
      if (request.payload.length > CAN_MAX_DATA_BYTES) {
        throw new PlcError({
          code: "PROTOCOL_ERROR",
          message: `CAN 单帧数据域最多 ${CAN_MAX_DATA_BYTES} 字节：${parts.canonical}`,
          detail: { bytes: request.payload.length },
        })
      }
      if (request.bit) {
        // 整帧位写：payload 每字节 0/1，从帧首 bit0 起叠加到读回的当前值上。
        const current = await this.roundTrip(parts.canId, new Uint8Array(0))
        const data = new Uint8Array(CAN_MAX_DATA_BYTES)
        data.set(current.data)
        for (let index = 0; index < request.payload.length; index += 1) {
          const value = request.payload[index] ?? 0
          const byteIndex = index >> 3
          if (byteIndex >= CAN_MAX_DATA_BYTES) break
          const mask = 1 << (index & 7)
          data[byteIndex] = value === 0 ? data[byteIndex]! & ~mask & 0xff : data[byteIndex]! | mask
        }
        await this.roundTrip(parts.canId, data)
        return
      }
      await this.roundTrip(parts.canId, request.payload)
      return
    }
    // 帧内取位 / 取字节：先读后改再写回，沿用 CAN 的「整帧发布」语义。
    const current = await this.roundTrip(parts.canId, new Uint8Array(0))
    const data = new Uint8Array(CAN_MAX_DATA_BYTES)
    data.set(current.data)
    const bit = parts.bit ?? 0
    if (request.bit) {
      for (let index = 0; index < request.payload.length; index += 1) {
        const absolute: number = parts.byte * 8 + bit + index
        const byteIndex: number = absolute >> 3
        const mask = (1 << (absolute & 7)) & 0xff
        data[byteIndex] = request.payload[index] === 0
          ? (data[byteIndex] ?? 0) & ~mask & 0xff
          : (data[byteIndex] ?? 0) | mask
      }
    } else {
      for (let index = 0; index < request.payload.length; index += 1) {
        if (parts.byte + index >= CAN_MAX_DATA_BYTES) break
        data[parts.byte + index] = request.payload[index]!
      }
    }
    await this.roundTrip(parts.canId, data)
  }
}

function parseCanParts(address: PlcAddress): CanAddressParts {
  try {
    return parseCanAddressParts(address.raw)
  } catch (error) {
    throw new PlcError({
      code: "INVALID_ADDRESS",
      message: `CAN 地址不合法：${address.raw}（${error instanceof Error ? error.message : String(error)}）`,
      detail: { raw: address.raw },
    })
  }
}

/** `can-id` 连接参数 → 默认帧号；只接受裸帧号，带 `.x` / `#` 的是配置错误。 */
function parseDefaultCanId(text: unknown): number | undefined {
  if (typeof text !== "string" && typeof text !== "number") return undefined
  if (typeof text === "number") {
    if (!Number.isInteger(text) || text < 0 || text > CAN_ID_MAX) {
      throw new PlcError({ code: "INVALID_VALUE", message: `连接参数 can-id 不合法：${text}` })
    }
    return text
  }
  const value = text.trim()
  if (value === "") return undefined
  let parsed: CanAddressParts
  try {
    parsed = parseCanAddressParts(value)
  } catch (error) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `连接参数 can-id 不合法：${value}（${error instanceof Error ? error.message : String(error)}）`,
    })
  }
  if (parsed.byte !== undefined || parsed.data !== undefined) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `连接参数 can-id 只能写帧号，不能带 .x / #：${value}`,
    })
  }
  return parsed.canId
}

export interface CanDriverOptions {
  readonly protocol: string
  readonly transportKind: CanTransportKind
  readonly defaultPort?: number
}

/**
 * CAN 原始帧驱动。
 *
 * 同一份驱动代码按协议名产出 UDP / 串口 / TCP 三个变体：线上帧格式完全相同，
 * 差别只在网关怎么连（`can-udp` 走 UDP、`can` 走串口、`can-tcp` 走 TCP）。
 */
export function createCanDriver(options: CanDriverOptions): PlcDriver {
  return {
    protocol: options.protocol,
    transportKind: options.transportKind,
    ...(options.defaultPort === undefined ? {} : { defaultPort: options.defaultPort }),
    defaultDataFormat: "ABCD",
    capabilities: CAN_CAPABILITIES,
    connectionHandshake: false,
    connectionParameters: canConnectionParameters(),
    connectionParameterExclusions: ["zero-based", "byte-order"],
    parseAddress(raw: string, defaults: PlcAddressDefaults): PlcAddress {
      return parseCanAddress(raw, defaults, options.protocol)
    },
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    addressUnit(_address: PlcAddress, bit: boolean): PlcAddressUnit {
      return bit ? "bit" : "byte"
    },
    createSession(context: PlcSessionContext): PlcSession {
      return new CanSession(context, parseDefaultCanId(context.protocolParams?.["can-id"]))
    },
  }
}

export const canDrivers: readonly PlcDriver[] = [
  createCanDriver({ protocol: "can-tcp", transportKind: "tcp", defaultPort: 502 }),
  createCanDriver({ protocol: "can-udp", transportKind: "udp", defaultPort: 502 }),
  createCanDriver({ protocol: "can", transportKind: "serial" }),
]

export { parseCanAddressParts } from "../../../shared/can.ts"
export type { CanAddressParts } from "../../../shared/can.ts"
