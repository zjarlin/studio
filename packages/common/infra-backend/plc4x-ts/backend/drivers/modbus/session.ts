import type { PlcAddress } from "../../../shared/address.ts"
import { PlcError } from "../../../shared/errors.ts"
import { MODBUS_ADDRESS_LIMITS } from "../../../shared/modbus.ts"
import { PLC_WORD_MAX_BIT } from "../../../shared/types.ts"
import type {
  PlcReadRequest,
  PlcSession,
  PlcSessionContext,
  PlcWriteRequest,
} from "../../contract.ts"
import { FrameBuilder } from "../../frame.ts"
import { createIdCounter, responseParser, wrapPdu, type ModbusFraming } from "./framing.ts"
import { isBitArea, readCodeFor } from "./address.ts"

export interface ModbusSessionOptions {
  readonly framing: ModbusFraming
  /** 默认站号。地址里显式写了 `s=` 时以地址为准。0 表示广播：只发不收。 */
  readonly defaultStation: number
}

/** 批量读归一化后的一块：同站同功能码下按首地址排序合并。 */
interface BatchReadChunk {
  readonly index: number
  readonly station: number
  readonly functionCode: number
  readonly start: number
  readonly count: number
  /** 寄存器内位读：起始位在首寄存器内的偏移与位数；其他读法为 0。 */
  readonly bitOffset: number
  readonly bitCount: number
  /** 普通寄存器读期望的字节数。 */
  readonly expectedBytes: number
}

interface BatchRange {
  start: number
  end: number
  readonly chunks: BatchReadChunk[]
}

interface BatchRegisterWrite {
  readonly station: number
  readonly functionCode: number
  readonly start: number
  readonly payload: Uint8Array
  /** 点表显式写了 `w=`：写码是现场约定，不能因为批量合并被顶掉。 */
  readonly explicitCode: boolean
}

interface BatchBitWrite {
  readonly station: number
  readonly start: number
  readonly values: Uint8Array
}

/**
 * Modbus 会话（四种帧格式共用）。
 *
 * 与上游的差别（都是修正，不是重写）：
 * 1. 上游解析了 `40001.3` 里的 `bit` 却从没用过；这里真正实现了寄存器内位读写；
 * 2. 上游读响应只校验功能码，这里还校验字节数与事务号/站号/CRC/LRC；
 * 3. 异常码翻译成中文并带上异常号，现场不用再查手册。
 */
export class ModbusSession implements PlcSession {
  private readonly ids = createIdCounter()

  constructor(
    private readonly context: PlcSessionContext,
    private readonly options: ModbusSessionOptions,
  ) {}

  async connect(): Promise<void> {
    // Modbus 没有协议层握手：TCP 连上即就绪。
  }

  close(): void {
    // 传输由连接层负责关闭。
  }

  private stationOf(address: PlcAddress): number {
    return address.station ?? this.options.defaultStation
  }

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const area = request.address.area
    const offset = request.address.offset
    const station = this.stationOf(request.address)
    if (isBitArea(area)) {
      const functionCode = area === "coil" ? 1 : 2
      return await this.readBits(functionCode, offset, request.bytes, station)
    }
    const functionCode = request.address.options?.functionCode ?? readCodeFor(area)
    const code = functionCode === 4 ? 4 : 3
    if (request.bit) {
      // 寄存器内位读：位号跨寄存器时按「连续位」解释（`40001.15` 读 2 位会跨到 40002）。
      const bits = request.bytes
      const base = offset * 16 + (request.address.bit ?? 0)
      const firstRegister = Math.floor(base / 16)
      const lastRegister = Math.floor((base + bits - 1) / 16)
      const registers = await this.readRegisters(
        code,
        firstRegister,
        lastRegister - firstRegister + 1,
        station,
      )
      const out = new Uint8Array(bits)
      for (let index = 0; index < bits; index += 1) {
        const absolute = base + index
        const registerIndex = Math.floor(absolute / 16) - firstRegister
        const bitIndex = absolute % 16
        const high = registers[registerIndex * 2] ?? 0
        const low = registers[registerIndex * 2 + 1] ?? 0
        out[index] = (((high << 8) | low) & (1 << bitIndex)) !== 0 ? 1 : 0
      }
      return out
    }
    const quantity = Math.ceil(request.bytes / 2)
    return await this.readRegisters(code, offset, quantity, station)
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const area = request.address.area
    const offset = request.address.offset
    const station = this.stationOf(request.address)
    if (request.bit) {
      if (isBitArea(area)) {
        await this.writeBits(area === "coil" ? true : false, offset, request.payload, station)
        return
      }
      const bit = request.address.bit ?? 0
      if (request.payload.length !== 1) {
        throw new PlcError({
          code: "UNSUPPORTED_OPERATION",
          message: "寄存器内位写一次只支持 1 位（读-改-写），多位请按寄存器整体写",
          detail: { bits: request.payload.length },
        })
      }
      const desired = (request.payload[0] ?? 0) !== 0
      // 寄存器内位写：读-改-写。没有用功能码 22（掩码写）：22 在部分老设备上不支持，
      // 而读改写只需 3 和 6，覆盖面更广。
      const current = await this.readRegisters(3, offset, 1, station)
      const updated = writeRegisterBit(current, bit, desired)
      await this.writeRegisters(6, offset, updated, station)
      return
    }
    if (request.payload.length % 2 !== 0) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `Modbus 寄存器写入需要偶数字节，实际 ${request.payload.length}`,
      })
    }
    // 默认写码：单个寄存器用 6（上游 `DisableFunctionCode06=false` 的默认行为），
    // 多寄存器才用 16。点表里显式 `w=` 时以点表为准。
    const quantity = Math.ceil(request.payload.length / 2)
    const explicit = request.address.options?.writeCode
    const functionCode =
      explicit === 6 && quantity === 1 ? 6 : explicit === 16 ? 16 : quantity === 1 ? 6 : 16
    await this.writeRegisters(functionCode, offset, request.payload, station)
  }

  /**
   * 协议层批量读：按「站号 + 功能码」分组，把相邻寄存器/位合并成一次报文。
   *
   * 合并只发生在同区同功能码且地址连续时；跨站、跨区、跨功能码仍逐批发，
   * 但对上层保持一次调用、返回顺序与入参一致。单帧放不下的合并区间再按
   * `MODBUS_ADDRESS_LIMITS` 切片，不需要调用方预先知道设备上限。
   */
  async readMany(requests: readonly PlcReadRequest[]): Promise<readonly Uint8Array[]> {
    if (requests.length === 0) return []
    const results: Uint8Array[] = new Array(requests.length)
    const groups = new Map<string, BatchReadChunk[]>()
    requests.forEach((request, index) => {
      const chunk = this.readChunkOf(request, index)
      if (chunk === undefined || chunk.count <= 0) {
        results[index] = new Uint8Array(0)
        return
      }
      const key = `${chunk.station}:${chunk.functionCode}`
      const list = groups.get(key) ?? []
      list.push(chunk)
      groups.set(key, list)
    })
    for (const [key, list] of groups) {
      const separator = key.indexOf(":")
      const station = Number(key.slice(0, separator))
      const functionCode = Number(key.slice(separator + 1))
      const sorted = [...list].sort((a, b) => a.start - b.start)
      // 相邻（start === end）与重叠（start < end）都可合并：读是幂等的，
      // 重叠段各取自己那一份即可，不会因为合并而改变点位值。
      const ranges: BatchRange[] = []
      for (const chunk of sorted) {
        const last = ranges[ranges.length - 1]
        if (last !== undefined && chunk.start <= last.end) {
          last.end = Math.max(last.end, chunk.start + chunk.count)
          last.chunks.push(chunk)
        } else {
          ranges.push({ start: chunk.start, end: chunk.start + chunk.count, chunks: [chunk] })
        }
      }
      for (const range of ranges) {
        const data = await this.readRange(
          functionCode,
          range.start,
          range.end - range.start,
          station,
        )
        for (const chunk of range.chunks) {
          results[chunk.index] = this.sliceReadResult(chunk, data, chunk.start - range.start)
        }
      }
    }
    return results
  }

  private readChunkOf(request: PlcReadRequest, index: number): BatchReadChunk | undefined {
    if (request.bytes <= 0) return undefined
    const area = request.address.area
    const offset = request.address.offset
    const station = this.stationOf(request.address)
    if (isBitArea(area)) {
      return {
        index,
        station,
        functionCode: area === "coil" ? 1 : 2,
        start: offset,
        count: request.bytes,
        bitOffset: 0,
        bitCount: 0,
        expectedBytes: request.bytes,
      }
    }
    const declared = request.address.options?.functionCode ?? readCodeFor(area)
    const functionCode = declared === 4 ? 4 : 3
    if (request.bit) {
      // 寄存器内位读与单点 read() 同一口径：按「连续位」跨寄存器解释。
      const base = offset * 16 + (request.address.bit ?? 0)
      const start = Math.floor(base / 16)
      const last = Math.floor((base + request.bytes - 1) / 16)
      return {
        index,
        station,
        functionCode,
        start,
        count: last - start + 1,
        bitOffset: base - start * 16,
        bitCount: request.bytes,
        expectedBytes: request.bytes,
      }
    }
    return {
      index,
      station,
      functionCode,
      start: offset,
      count: Math.ceil(request.bytes / 2),
      bitOffset: 0,
      bitCount: 0,
      expectedBytes: request.bytes,
    }
  }

  private async readRange(
    functionCode: number,
    start: number,
    count: number,
    station: number,
  ): Promise<Uint8Array> {
    const limit =
      functionCode <= 2
        ? MODBUS_ADDRESS_LIMITS.maxBitsPerRequest
        : MODBUS_ADDRESS_LIMITS.maxRegistersPerRequest
    const parts: Uint8Array[] = []
    let cursor = start
    let remaining = count
    while (remaining > 0) {
      const slice = Math.min(remaining, limit)
      parts.push(
        functionCode <= 2
          ? await this.readBits(functionCode, cursor, slice, station)
          : await this.readRegisters(functionCode, cursor, slice, station),
      )
      cursor += slice
      remaining -= slice
    }
    return concatBytes(parts)
  }

  private sliceReadResult(chunk: BatchReadChunk, data: Uint8Array, rel: number): Uint8Array {
    if (chunk.functionCode <= 2) {
      const out = new Uint8Array(chunk.count)
      for (let index = 0; index < chunk.count; index += 1) {
        out[index] = data[rel + index] ?? 0
      }
      return out
    }
    if (chunk.bitCount > 0) {
      const out = new Uint8Array(chunk.bitCount)
      const base = rel * 16 + chunk.bitOffset
      for (let index = 0; index < chunk.bitCount; index += 1) {
        const absolute = base + index
        const registerIndex = Math.floor(absolute / 16)
        const bitIndex = absolute % 16
        const high = data[registerIndex * 2] ?? 0
        const low = data[registerIndex * 2 + 1] ?? 0
        out[index] = (((high << 8) | low) & (1 << bitIndex)) !== 0 ? 1 : 0
      }
      return out
    }
    const byteOffset = rel * 2
    return data.slice(byteOffset, byteOffset + chunk.expectedBytes)
  }

  /**
   * 协议层批量写：相邻寄存器/位分别合并成 FC16 / FC15；
   * 寄存器内位写（读-改-写）无法合并，仍在同一会话调用内逐点发。
   */
  async writeMany(requests: readonly PlcWriteRequest[]): Promise<void> {
    if (requests.length === 0) return
    const registers: BatchRegisterWrite[] = []
    const bits: BatchBitWrite[] = []
    const registerBitUpdates: PlcWriteRequest[] = []
    for (const request of requests) {
      const station = this.stationOf(request.address)
      const offset = request.address.offset
      if (request.bit) {
        if (isBitArea(request.address.area)) {
          if (request.address.area !== "coil") {
            throw new PlcError({
              code: "UNSUPPORTED_ADDRESS",
              message: "离散输入（discrete）是只读区，不能写",
            })
          }
          bits.push({ station, start: offset, values: request.payload })
        } else {
          registerBitUpdates.push(request)
        }
        continue
      }
      if (request.payload.length === 0) {
        throw new PlcError({ code: "INVALID_VALUE", message: "写寄存器需要至少一个值" })
      }
      if (request.payload.length % 2 !== 0) {
        throw new PlcError({
          code: "INVALID_VALUE",
          message: `Modbus 寄存器写入需要偶数字节，实际 ${request.payload.length}`,
        })
      }
      const quantity = Math.ceil(request.payload.length / 2)
      const explicit = request.address.options?.writeCode
      const functionCode =
        explicit === 6 && quantity === 1 ? 6 : explicit === 16 ? 16 : quantity === 1 ? 6 : 16
      registers.push({
        station,
        functionCode,
        start: offset,
        payload: request.payload,
        explicitCode: explicit === 6 || explicit === 16,
      })
    }
    for (const request of registerBitUpdates) await this.write(request)
    await this.flushBitWrites(bits)
    await this.flushRegisterWrites(registers)
  }

  private async flushBitWrites(writes: readonly BatchBitWrite[]): Promise<void> {
    const groups = new Map<number, BatchBitWrite[]>()
    for (const write of writes) {
      const list = groups.get(write.station) ?? []
      list.push(write)
      groups.set(write.station, list)
    }
    for (const [station, list] of groups) {
      // 用 Map 按位地址去重：后写覆盖前写，与逐点写的顺序语义一致。
      const cells = new Map<number, number>()
      for (const write of list) {
        write.values.forEach((value, index) => {
          cells.set(write.start + index, value !== 0 ? 1 : 0)
        })
      }
      const sorted = [...cells.entries()].sort((a, b) => a[0] - b[0])
      let segment: { start: number; values: number[] } | undefined
      const flush = async (): Promise<void> => {
        if (segment === undefined) return
        const payload = Uint8Array.from(segment.values)
        if (payload.length === 1) {
          const value = (payload[0] ?? 0) !== 0 ? 0xff00 : 0x0000
          const pdu = new FrameBuilder().u8(5).u16be(segment.start).u16be(value).toBytes()
          await this.call(pdu, 5, station)
        } else {
          const packed = packBits(payload)
          const pdu = new FrameBuilder()
            .u8(15)
            .u16be(segment.start)
            .u16be(payload.length)
            .u8(packed.length)
            .bytes(packed)
            .toBytes()
          await this.call(pdu, 15, station)
        }
        segment = undefined
      }
      for (const [address, value] of sorted) {
        if (segment !== undefined && address === segment.start + segment.values.length) {
          segment.values.push(value)
        } else {
          await flush()
          segment = { start: address, values: [value] }
        }
      }
      await flush()
    }
  }

  private async flushRegisterWrites(writes: readonly BatchRegisterWrite[]): Promise<void> {
    const groups = new Map<number, BatchRegisterWrite[]>()
    for (const write of writes) {
      const list = groups.get(write.station) ?? []
      list.push(write)
      groups.set(write.station, list)
    }
    for (const [station, list] of groups) {
      // 按寄存器地址去重，后写覆盖前写；不跨空洞合并，避免抹掉未点名的寄存器。
      const cells = new Map<
        number,
        { data: Uint8Array; force16: boolean; code6Only: boolean }
      >()
      for (const write of list) {
        for (let index = 0; index < write.payload.length / 2; index += 1) {
          cells.set(write.start + index, {
            data: write.payload.slice(index * 2, index * 2 + 2),
            // 显式 w=16（或多寄存器）必须 FC16；显式 w=6 必须保持 FC6。
            force16: write.functionCode === 16,
            code6Only: write.explicitCode && write.functionCode === 6,
          })
        }
      }
      const sorted = [...cells.entries()].sort((a, b) => a[0] - b[0])
      let segment:
        | { start: number; parts: Uint8Array[]; force16: boolean; code6Only: boolean }
        | undefined
      const flush = async (): Promise<void> => {
        const pending = segment
        if (pending === undefined) return
        // 默认单寄存器写仍走 FC6（老设备兼容）；只有真正合并出多寄存器或点表要求时才 FC16。
        const code = pending.force16 || pending.parts.length > 1 ? 16 : 6
        await this.writeRegisters(code, pending.start, concatBytes(pending.parts), station)
        segment = undefined
      }
      for (const [address, cell] of sorted) {
        const current = segment
        const canJoin =
          current !== undefined &&
          !current.code6Only &&
          !cell.code6Only &&
          address === current.start + current.parts.length
        if (current !== undefined && canJoin) {
          current.parts.push(cell.data)
          current.force16 = current.force16 || cell.force16
        } else {
          await flush()
          segment = {
            start: address,
            parts: [cell.data],
            force16: cell.force16,
            code6Only: cell.code6Only,
          }
        }
      }
      await flush()
    }
  }

  /** 功能码 1/2：读位，返回**每字节一位**的 0/1 序列。 */
  private async readBits(
    functionCode: number,
    offset: number,
    bits: number,
    station: number,
  ): Promise<Uint8Array> {
    if (bits <= 0) return new Uint8Array(0)
    // 单帧位上限来自 `shared/modbus.ts`（与点位编辑器的容量校验同一份）。
    const quantity = Math.min(bits, MODBUS_ADDRESS_LIMITS.maxBitsPerRequest)
    const pdu = new FrameBuilder().u8(functionCode).u16be(offset).u16be(quantity).toBytes()
    const response = await this.call(pdu, functionCode, station)
    const byteCount = response[1] ?? 0
    const data = response.subarray(2, 2 + byteCount)
    const out = new Uint8Array(bits)
    for (let index = 0; index < bits; index += 1) {
      const byte = data[index >> 3] ?? 0
      out[index] = (byte & (1 << (index & 7))) !== 0 ? 1 : 0
    }
    return out
  }

  /** 功能码 3/4：读寄存器，返回大端字节序的原始字节（字节序转换在上层）。 */
  private async readRegisters(
    functionCode: number,
    offset: number,
    quantity: number,
    station: number,
  ): Promise<Uint8Array> {
    if (quantity <= 0) return new Uint8Array(0)
    const pdu = new FrameBuilder().u8(functionCode).u16be(offset).u16be(quantity).toBytes()
    const response = await this.call(pdu, functionCode, station)
    const byteCount = response[1] ?? 0
    const expected = quantity * 2
    if (byteCount !== expected) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `Modbus 读寄存器返回字节数不符：期望 ${expected}，收到 ${byteCount}`,
        detail: { expected, received: byteCount, quantity },
      })
    }
    const data = response.subarray(2, 2 + byteCount)
    if (data.length !== byteCount) {
      throw new PlcError({ code: "PROTOCOL_ERROR", message: "Modbus 读寄存器响应被截断" })
    }
    return data.slice()
  }

  /** 功能码 5/15：写位。`payload` 每字节一位。 */
  private async writeBits(
    coil: boolean,
    offset: number,
    payload: Uint8Array,
    station: number,
  ): Promise<void> {
    if (!coil) {
      throw new PlcError({
        code: "UNSUPPORTED_ADDRESS",
        message: "离散输入（discrete）是只读区，不能写",
      })
    }
    if (payload.length === 0) {
      throw new PlcError({ code: "INVALID_VALUE", message: "写位需要至少一个值" })
    }
    if (payload.length === 1) {
      const value = (payload[0] ?? 0) !== 0 ? 0xff00 : 0x0000
      const pdu = new FrameBuilder().u8(5).u16be(offset).u16be(value).toBytes()
      await this.call(pdu, 5, station)
      return
    }
    const packed = packBits(payload)
    const pdu = new FrameBuilder()
      .u8(15)
      .u16be(offset)
      .u16be(payload.length)
      .u8(packed.length)
      .bytes(packed)
      .toBytes()
    await this.call(pdu, 15, station)
  }

  /** 功能码 6/16：写寄存器。 */
  private async writeRegisters(
    functionCode: number,
    offset: number,
    payload: Uint8Array,
    station: number,
  ): Promise<void> {
    if (payload.length === 0) {
      throw new PlcError({ code: "INVALID_VALUE", message: "写寄存器需要至少一个值" })
    }
    const quantity = Math.ceil(payload.length / 2)
    if (functionCode === 6 && quantity === 1) {
      const pdu = new FrameBuilder().u8(6).u16be(offset).bytes(payload.subarray(0, 2)).toBytes()
      await this.call(pdu, 6, station)
      return
    }
    const padded = payload.length % 2 === 0 ? payload : Uint8Array.from([...payload, 0])
    const pdu = new FrameBuilder()
      .u8(16)
      .u16be(offset)
      .u16be(quantity)
      .u8(padded.length)
      .bytes(padded)
      .toBytes()
    await this.call(pdu, 16, station)
  }

  /**
   * 一次往返。`station === 0` 走广播（只发不收）——写功能码才允许广播，
   * 读广播没有任何意义，直接拒。
   */
  private async call(pdu: Uint8Array, functionCode: number, station: number): Promise<Uint8Array> {
    if (station === 0) {
      if (functionCode <= 4) {
        throw new PlcError({ code: "INVALID_VALUE", message: "广播站号不能用于读操作" })
      }
      await this.context.transport.send(wrapPdu(this.options.framing, pdu, 0, 0))
      return new Uint8Array(0)
    }
    const transactionId = this.ids.next()
    const frame = wrapPdu(this.options.framing, pdu, station, transactionId)
    return await this.context.transport.transact(
      frame,
      responseParser({
        framing: this.options.framing,
        station,
        transactionId,
        functionCode,
      }),
      this.context.timeoutMs,
    )
  }
}

/** 每字节一位（bit0 在前）打包。 */
export function packBits(values: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(values.length / 8))
  for (let index = 0; index < values.length; index += 1) {
    if ((values[index] ?? 0) !== 0) out[index >> 3] = (out[index >> 3] ?? 0) | (1 << (index & 7))
  }
  return out
}

/** 从两个大端字节里取第 `bit` 位（0 = 最低位，与 Modbus 手册一致）。 */
export function readRegisterBit(register: Uint8Array, bit: number): boolean {
  if (bit < 0 || bit > PLC_WORD_MAX_BIT) {
    throw new PlcError({
      code: "INVALID_ADDRESS",
      message: `寄存器内位号必须在 0..${PLC_WORD_MAX_BIT}：${bit}`,
    })
  }
  const value = ((register[0] ?? 0) << 8) | (register[1] ?? 0)
  return (value & (1 << bit)) !== 0
}

/** 改写两个大端字节里的第 `bit` 位。 */
export function writeRegisterBit(register: Uint8Array, bit: number, desired: boolean): Uint8Array {
  if (bit < 0 || bit > PLC_WORD_MAX_BIT) {
    throw new PlcError({
      code: "INVALID_ADDRESS",
      message: `寄存器内位号必须在 0..${PLC_WORD_MAX_BIT}：${bit}`,
    })
  }
  const current = ((register[0] ?? 0) << 8) | (register[1] ?? 0)
  const next = desired ? current | (1 << bit) : current & ~(1 << bit)
  return Uint8Array.of((next >>> 8) & 0xff, next & 0xff)
}

/** 把多段字节拼成一段（批量读的分帧结果与批量写的连续寄存器段共用）。 */
function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0] ?? new Uint8Array(0)
  let total = 0
  for (const part of parts) total += part.length
  const out = new Uint8Array(total)
  let cursor = 0
  for (const part of parts) {
    out.set(part, cursor)
    cursor += part.length
  }
  return out
}
