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
import { FrameBuilder, FrameReader } from "../frame.ts"
import type { PlcDataType } from "../../shared/types.ts"
import type { DeviceAddressScanOptions } from "../../shared/device/contract.ts"
import { runAddressScan, type AddressCandidate, type AddressScanSource } from "./address-scan.ts"
import { PLC_DEVICE_AREAS } from "../../shared/plc-areas.ts"

/**
 * GE SRTP（Service Request Transport Protocol，即 Ethernet Global Data 之外的
 * 「SRTP / CCM」通道，GE 又称 `SRTP` 或 `GE Ethernet`）。
 *
 * 上游实现：`ts-communication/src/ge/GeSRTPNet.ts`。这次移植做了三件事：
 * 1. 把 `Buffer` 换成 `Uint8Array` + `FrameBuilder`，并补上越界检查；
 * 2. 把「按区选数据码（DataCode）」从写死的 `parseGeSRTPAddress(input, length, isBit)`
 *    改成**地址解析只认区，位/字由请求决定**——同一个 `I1` 读位与读字节的数据码不同，
 *    而 `PlcDriver.parseAddress` 拿不到 `request.bit`，硬塞进地址会在读位时用错码；
 * 3. `responseContent` 里 0xD4 分支只有固定 6 字节数据，上游会「补 0 到请求长度」静默
 *    掩盖短帧；这里改成**短帧告警 + 补 0**（保留兼容），长度不符本身仍然是坏的。
 */

/** 位访问的数据码。GE 的位区用 70/72/76/74/84/86 这组。 */
const BIT_CODES: Readonly<Record<string, number>> = {
  I: 70,
  Q: 72,
  M: 76,
  T: 74,
  S: 84,
  G: 86,
}

/** 字节访问的数据码。同一块区换成字节/字访问时数据码完全不同——两套表不能混。 */
const BYTE_CODES: Readonly<Record<string, number>> = {
  I: 16,
  Q: 18,
  M: 22,
  T: 20,
  S: 30,
  G: 56,
}

/** 特殊区：SA/SB/SC 各自有独立的位码与字码。 */
const SPECIAL_CODES: Readonly<Record<string, readonly [number, number]>> = {
  SA: [78, 24],
  SB: [80, 26],
  SC: [82, 28],
}

/** `R` / `AI` / `AQ` 是纯寄存器区：只能按字访问，长度以**字**（2 字节）为单位。 */
const WORD_ONLY_AREAS: Readonly<Record<string, number>> = { R: 8, AI: 10, AQ: 12 }

const GE_AREAS = [
  ...Object.keys(BIT_CODES),
  ...Object.keys(SPECIAL_CODES),
  ...Object.keys(WORD_ONLY_AREAS),
] as const

/**
 * 解析 GE 地址：`区名 + 十进制编号`，编号是 **PLC 侧 1 起**（`%R1` 是第一个寄存器）。
 *
 * 结果里的 `offset` 已经减 1（报文是 0 起），同时把原始编号放进 `options.plcNumber`：
 * 现场核对点表时看的是 `R1`，日志里不能只剩一个 0。
 */
export function parseGeAddress(raw: string, defaults: PlcAddressDefaults = {}): PlcAddress {
  const text = raw.trim()
  const match = /^([A-Za-z]+)(\d+)$/u.exec(text)
  if (match === null) {
    throw invalidAddress(raw, "GE 地址格式应为「区名 + 数字」，例如 R1 / AI5 / I1 / M10")
  }
  const area = (match[1] ?? "").toUpperCase()
  const number = Number(match[2])
  if (!(GE_AREAS as readonly string[]).includes(area)) {
    throw invalidAddress(raw, `不支持的 GE 区：${area}（支持 ${GE_AREAS.join("/")}）`)
  }
  const limits = PLC_AREA_LIMITS.ge
  if (!Number.isSafeInteger(number) || number < limits.min || number > limits.max) {
    throw invalidAddress(raw, `GE${limits.label}必须在 ${limits.min}..${limits.max}`)
  }
  return createAddress(
    {
      protocol: "ge-srtp",
      raw,
      area,
      offset: number - 1,
      // 报文里已经是 0 起，所以 offset 是零基；原始 1 起的编号另存，避免回显时差一。
      zeroBased: true,
      options: { plcNumber: number },
    },
    defaults,
  )
}

/** 该地址按位访问时是否合法。位读只在位区可用，`R/AI/AQ` 直接拒。 */
function isBitArea(area: string | undefined): boolean {
  if (area === undefined) return false
  return BIT_CODES[area] !== undefined || SPECIAL_CODES[area] !== undefined
}

function codeFor(area: string | undefined, bit: boolean): number {
  if (area === undefined) {
    throw new PlcError({ code: "INVALID_ADDRESS", message: "GE 地址缺少区名" })
  }
  if (bit) {
    const bitCode = BIT_CODES[area] ?? SPECIAL_CODES[area]?.[0]
    if (bitCode === undefined) {
      throw unsupportedAddress(area, `${area} 区不支持位读写（只能按字访问）`)
    }
    return bitCode
  }
  const byteCode = BYTE_CODES[area] ?? SPECIAL_CODES[area]?.[1] ?? WORD_ONLY_AREAS[area]
  if (byteCode === undefined) {
    throw unsupportedAddress(area, `未知的 GE 区：${area}`)
  }
  return byteCode
}

/** 长度字段对 `R/AI/AQ` 是「字数」，其余区是「字节/位个数」。 */
function lengthUnits(code: number, bytes: number): number {
  return code === 8 || code === 10 || code === 12 ? Math.max(1, Math.ceil(bytes / 2)) : bytes
}

/** 响应固定头 56 字节；`[4..5]` 是后续数据长度（小端）。 */
const GE_HEADER = 56

export class GeSrtpSession implements PlcSession {
  private messageId = 0
  private connected = false

  constructor(private readonly context: PlcSessionContext) {}

  /**
   * GE 的建链握手：发一帧 56 字节全 0，等 56 字节回来。
   * 这一步不能省——不做的话第一条真实请求会被当成握手包，设备直接断链。
   */
  async connect(): Promise<void> {
    if (this.connected) return
    const probe = new Uint8Array(GE_HEADER)
    await this.context.transport.transact(
      probe,
      (buffer) => {
        if (buffer.length < GE_HEADER) return undefined
        const kind = buffer[0]
        if (kind !== 1 && kind !== 2 && kind !== 3) {
          throw new PlcError({
            code: "PROTOCOL_ERROR",
            message: `GE 握手响应类型非法：${kind}`,
            detail: { kind },
          })
        }
        return buffer.slice(0, GE_HEADER)
      },
      this.context.timeoutMs,
    )
    this.connected = true
  }

  close(): void {
    // 传输由连接层关闭；这里没有额外的会话状态要清。
    this.connected = false
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const code = codeFor(request.address.area, request.bit)
    const units = lengthUnits(code, request.bytes)
    if (!request.bit && (code === 8 || code === 10 || code === 12) && request.bytes % 2 !== 0) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `${request.address.area} 区按字访问，读取字节数必须是偶数，实际 ${request.bytes}`,
      })
    }
    const frame = this.readFrame(code, request.address.offset, units)
    const data = await this.transact(frame)
    if (request.bit) {
      // 位区响应是「每字节 8 位、bit0 在前」的打包位，契约要求每字节一位。
      return unpackBits(data, request.bytes)
    }
    if (data.length < request.bytes) {
      // 上游在这里补 0，结果是一条「值全 0、质量 good」的假数据；这里直接判坏，
      // 由连接层落成 quality: bad，现场才能看出是设备少发了字节而不是信号真的为零。
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `GE 响应数据短于请求：期望 ${request.bytes} 字节，收到 ${data.length} 字节`,
        detail: { expected: request.bytes, received: data.length, area: request.address.area },
      })
    }
    return data.slice(0, request.bytes)
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const code = codeFor(request.address.area, request.bit)
    if (
      !request.bit &&
      (code === 8 || code === 10 || code === 12) &&
      request.payload.length % 2 !== 0
    ) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `${request.address.area} 区按字写入，payload 必须是偶数字节`,
        detail: { bytes: request.payload.length },
      })
    }
    // 位写的 payload 是「每字节一位」；GE 线上是「每字节 8 位」，要重新打包。
    // 起点就是地址里的位号，所以数据从 bit0 开始对齐，不做整字节前导补位
    // （上游 `Write` 里补了前导 false 却没有把地址回退到字节边界，属于双重偏移，这里不跟）。
    const payload = request.bit ? packBits(request.payload) : request.payload
    const units = request.bit ? request.payload.length : lengthUnits(code, payload.length)
    await this.transact(this.writeFrame(code, request.address.offset, units, payload), true)
  }

  /** 读请求：56 字节固定头，功能码 6 / 类型 0xC0。 */
  private readFrame(code: number, address: number, length: number): Uint8Array {
    const id = this.nextId()
    const bytes = new Uint8Array(GE_HEADER)
    bytes[0] = 2
    bytes[2] = id & 0xff
    bytes[3] = (id >>> 8) & 0xff
    bytes[9] = 1
    bytes[17] = 1
    bytes[30] = 6
    bytes[31] = 0xc0
    bytes[36] = 16
    bytes[37] = 14
    bytes[40] = 1
    bytes[41] = 1
    bytes[42] = 4
    bytes[43] = code
    bytes[44] = address & 0xff
    bytes[45] = (address >>> 8) & 0xff
    bytes[46] = length & 0xff
    bytes[47] = (length >>> 8) & 0xff
    return bytes
  }

  /** 写请求：56 字节头 + 数据，功能码 9 / 类型 0x80。 */
  private writeFrame(code: number, address: number, length: number, value: Uint8Array): Uint8Array {
    const id = this.nextId()
    const builder = new FrameBuilder()
    const head = new Uint8Array(GE_HEADER)
    head[0] = 2
    head[2] = id & 0xff
    head[3] = (id >>> 8) & 0xff
    // 写帧的 [4..5] 是数据长度（小端），读帧这里是 0。
    head[4] = value.length & 0xff
    head[5] = (value.length >>> 8) & 0xff
    head[9] = 2
    head[17] = 2
    head[30] = 9
    head[31] = 0x80
    head[36] = 16
    head[37] = 14
    head[40] = 1
    head[41] = 1
    head[42] = 2
    head[48] = 1
    head[49] = 1
    head[50] = 7
    head[51] = code
    head[52] = address & 0xff
    head[53] = (address >>> 8) & 0xff
    head[54] = length & 0xff
    head[55] = (length >>> 8) & 0xff
    return builder.bytes(head).bytes(value).toBytes()
  }

  private nextId(): number {
    const id = this.messageId
    this.messageId = (this.messageId + 1) & 0xffff
    return id
  }

  /** 一次往返：校验消息号 → 校验响应类型 → 取状态码与数据。 */
  private async transact(frame: Uint8Array, expectAck = false): Promise<Uint8Array> {
    const id = (frame[2] ?? 0) | ((frame[3] ?? 0) << 8)
    const expectedData = (frame[4] ?? 0) | ((frame[5] ?? 0) << 8)
    const response = await this.context.transport.transact(
      frame,
      (buffer) => {
        // TCP 分段是常态：头还没收全就继续等，不能当成「帧非法」。
        if (buffer.length < GE_HEADER) return undefined
        const size = (buffer[4] ?? 0) | ((buffer[5] ?? 0) << 8)
        const total = GE_HEADER + size
        if (buffer.length < total) return undefined
        const receivedId = (buffer[2] ?? 0) | ((buffer[3] ?? 0) << 8)
        if (receivedId !== id) {
          throw new PlcError({
            code: "PROTOCOL_ERROR",
            message: `GE 响应消息号不匹配：期望 ${id}，收到 ${receivedId}`,
            detail: { expected: id, received: receivedId },
          })
        }
        return buffer.slice(0, total)
      },
      this.context.timeoutMs,
    )
    if (response[0] !== 3) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `GE 响应类型应为 3，实际 ${response[0] ?? -1}`,
      })
    }
    const reader = new FrameReader(response)
    reader.skip(31)
    const responseType = reader.u8()
    reader.skip(10)
    const status = reader.u16le()
    if (status !== 0) {
      throw new PlcError({
        code: "DEVICE_ERROR",
        message: `GE 操作失败，状态码 ${status}（0x${status.toString(16)}）`,
        detail: { status, responseType },
      })
    }
    if (responseType === 0xd4) {
      // 0xD4 是「读字节」响应：数据固定落在 44..50（上游同样只取这 6 字节）。
      return response.slice(44, 50)
    }
    if (responseType === 0x94) {
      return response.slice(GE_HEADER)
    }
    if (expectAck) {
      // GE 的写确认是 0x54（部分固件用 0x94 空数据回执）。除此之外一律拒绝：
      // 「任何类型 + status=0 都算成功」会把读响应误当写成功，写失败就查不出来了。
      if (responseType === 0x54 || responseType === 0x94) return new Uint8Array(0)
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `GE 写应答类型非法：0x${responseType.toString(16)}`,
        detail: { responseType },
      })
    }
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `GE 响应类型非法：0x${responseType.toString(16)}`,
      detail: { responseType, expectedData },
    })
  }
}

/** 把「每字节 8 位」的位区响应拆成「每字节一位」，长度 = `bits`。 */
export function unpackBits(packed: Uint8Array, bits: number): Uint8Array {
  const out = new Uint8Array(bits)
  for (let index = 0; index < bits; index += 1) {
    const byte = packed[index >> 3] ?? 0
    out[index] = (byte & (1 << (index & 7))) !== 0 ? 1 : 0
  }
  return out
}

/** 把「每字节一位」的 0/1 序列打回「每字节 8 位」。 */
export function packBits(values: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(values.length / 8))
  for (let index = 0; index < values.length; index += 1) {
    if ((values[index] ?? 0) !== 0) out[index >> 3] = (out[index >> 3] ?? 0) | (1 << (index & 7))
  }
  return out
}

const GE_CAPABILITIES: PlcCapabilities = {
  read: true,
  write: true,
  bitRead: true,
  bitWrite: true,
  /** SRTP 的长度字段是 16 位，但现场设备普遍按 1KB 左右封顶；超过由连接层切段。 */
  maxBytesPerRequest: 1024,
  addressScan: true,
  enumerable: true,
  exhaustive: true,
}

export function createGeDriver(port = 18245): PlcDriver {
  return {
    // 地址解析固定产出 `ge-srtp`，protocol 不能再由外部改，否则 parseAddress 与驱动名不一致。
    protocol: "ge-srtp",
    transportKind: "tcp",
    defaultPort: port,
    // 上游 `new ByteTransform(DataFormat.DCBA)`：GE 的线上字序是小端。
    defaultDataFormat: "DCBA",
    capabilities: GE_CAPABILITIES,
    // connect() 里发一条探测帧并等回包：收得到才算连上。
    connectionHandshake: true,
    parseAddress: parseGeAddress,
    byteWidth(type: PlcDataType): number {
      return scalarByteWidth(type)
    },
    // R/AI/AQ 按字寻址；I/Q/M/T/S/G 位读按位、字节读按字节（与上游一致）。
    addressUnit(address, bit): PlcAddressUnit {
      if (bit) return "bit"
      if (address.area === "R" || address.area === "AI" || address.area === "AQ") return "word"
      return "byte"
    },
    createSession(context: PlcSessionContext): PlcSession {
      return new GeSrtpSession(context)
    },
    scanAddresses(session: PlcSession, scanOptions: DeviceAddressScanOptions) {
      return scanGeAddresses(session, scanOptions)
    },
  }
}

/** GE SRTP 扫描：非 0 状态码里只有“地址无效”的明确状态才判缺失。 */
function scanGeAddresses(session: PlcSession, options: DeviceAddressScanOptions) {
  const source: AddressScanSource = {
    protocol: "ge-srtp",
    enumerable: true,
    exhaustive: true,
    candidates() {
      const out: AddressCandidate[] = []
      for (const area of PLC_DEVICE_AREAS.ge) {
        if (area.aliasOf !== undefined) continue
        const bit = area.boolOnly === true
        for (let offset = 1; offset <= Math.min(PLC_AREA_LIMITS.ge.max, 33); offset += 1) {
          out.push({ address: `${area.value}${offset}`, bytes: bit ? 1 : 2, bit })
        }
      }
      return out
    },
    async read(candidate) {
      const address = parseGeAddress(candidate.address, {})
      return await session.read({ address, bytes: candidate.bytes, bit: candidate.bit })
    },
    classify(error) {
      if (error instanceof PlcError && error.code === "DEVICE_ERROR") {
        const detail = error.detail as { status?: number } | undefined
        if (detail?.status === 0x02 || detail?.status === 0x03) return "not-found"
      }
      if (error instanceof PlcError && (error.code === "TIMEOUT" || error.code === "CONNECTION_LOST" || error.code === "NOT_CONNECTED" || error.code === "PROTOCOL_ERROR")) {
        return "unknown"
      }
      return "error"
    },
  }
  return runAddressScan(source, options)
}

export const geDrivers: readonly PlcDriver[] = [createGeDriver()]

export { isBitArea as isGeBitArea }
