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

  async read(request: PlcReadRequest): Promise<Uint8Array> {
    const area = request.address.area
    const offset = request.address.offset
    if (isBitArea(area)) {
      const functionCode = area === "coil" ? 1 : 2
      return await this.readBits(functionCode, offset, request.bytes, request)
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
        request,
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
    return await this.readRegisters(code, offset, quantity, request)
  }

  async write(request: PlcWriteRequest): Promise<void> {
    const area = request.address.area
    const offset = request.address.offset
    if (request.bit) {
      if (isBitArea(area)) {
        await this.writeBits(area === "coil" ? true : false, offset, request.payload, request)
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
      const current = await this.readRegisters(3, offset, 1, request)
      const updated = writeRegisterBit(current, bit, desired)
      await this.writeRegisters(6, offset, updated, request)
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
    await this.writeRegisters(functionCode, offset, request.payload, request)
  }

  /** 功能码 1/2：读位，返回**每字节一位**的 0/1 序列。 */
  private async readBits(
    functionCode: number,
    offset: number,
    bits: number,
    request: PlcReadRequest,
  ): Promise<Uint8Array> {
    if (bits <= 0) return new Uint8Array(0)
    // 单帧位上限来自 `shared/modbus.ts`（与点位编辑器的容量校验同一份）。
    const quantity = Math.min(bits, MODBUS_ADDRESS_LIMITS.maxBitsPerRequest)
    const pdu = new FrameBuilder().u8(functionCode).u16be(offset).u16be(quantity).toBytes()
    const response = await this.call(pdu, functionCode, request)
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
    request: PlcReadRequest,
  ): Promise<Uint8Array> {
    if (quantity <= 0) return new Uint8Array(0)
    const pdu = new FrameBuilder().u8(functionCode).u16be(offset).u16be(quantity).toBytes()
    const response = await this.call(pdu, functionCode, request)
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
    request: PlcWriteRequest,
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
      await this.call(pdu, 5, request)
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
    await this.call(pdu, 15, request)
  }

  /** 功能码 6/16：写寄存器。 */
  private async writeRegisters(
    functionCode: number,
    offset: number,
    payload: Uint8Array,
    request: PlcWriteRequest,
  ): Promise<void> {
    if (payload.length === 0) {
      throw new PlcError({ code: "INVALID_VALUE", message: "写寄存器需要至少一个值" })
    }
    const quantity = Math.ceil(payload.length / 2)
    if (functionCode === 6 && quantity === 1) {
      const pdu = new FrameBuilder().u8(6).u16be(offset).bytes(payload.subarray(0, 2)).toBytes()
      await this.call(pdu, 6, request)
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
    await this.call(pdu, 16, request)
  }

  /**
   * 一次往返。`station === 0` 走广播（只发不收）——写功能码才允许广播，
   * 读广播没有任何意义，直接拒。
   */
  private async call(
    pdu: Uint8Array,
    functionCode: number,
    request: PlcReadRequest | PlcWriteRequest,
  ): Promise<Uint8Array> {
    const station = request.address.station ?? this.options.defaultStation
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
