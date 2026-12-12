import { PlcError } from "../../../shared/errors.ts"
import type { FrameParser } from "../../transport.ts"
import { FrameBuilder } from "../../frame.ts"
import { cjt188MeterBytes, cjt188MeterText } from "./address.ts"

/**
 * CJ/T 188 的帧。
 *
 * ```
 * FE×N | 68H | T (表类型) | A0..A6 (7B BCD) | C | L | DATA | CS | 16H
 * ```
 *
 * 三条与 645 不同的地方：
 * 1. **没有 +33H 偏移**。数据域就是 BCD/二进制原值，加偏移会把水量读成天文数字；
 * 2. 多一字节**表类型**（`10H` 冷水表…），它属于设备，不属于点位；
 * 3. 数据标识 2 字节，**文本顺序即线上顺序**（`901F` → `90 1F`）。
 */
export const CJT188_CONTROL = {
  read: 0x01,
  readNext: 0x02,
  readAddress: 0x03,
  write: 0x04,
  readKeyVersion: 0x09,
  writeAddress: 0x15,
  sync: 0x16,
} as const

/** 表类型字节（CJ/T 188-2004/2018 通用段）。 */
export const CJT188_METER_TYPES: Readonly<Record<number, string>> = {
  0x10: "冷水水表",
  0x11: "热水水表",
  0x12: "直饮水水表",
  0x13: "中水水表",
  0x20: "热量表（含冷热量表）",
  0x30: "燃气表",
}

/** 表类型描述，日志用。 */
export function cjt188MeterTypeText(type: number): string {
  if (type >= 0x20 && type <= 0x29) return "热量表"
  if (type >= 0x30 && type <= 0x39) return "燃气表"
  return CJT188_METER_TYPES[type] ?? `未知表类型 0x${type.toString(16).toUpperCase()}`
}

/** DI 文本（`901F`）→ 线上两字节（顺序不翻转）。 */
export function cjt188DiBytes(di: string): Uint8Array {
  return Uint8Array.of(Number.parseInt(di.slice(0, 2), 16), Number.parseInt(di.slice(2, 4), 16))
}

/** 组一个读数据请求帧（控制码 01H）。 */
export function buildCjt188ReadFrame(options: {
  readonly meter: string
  readonly di: string
  readonly meterType: number
  readonly wakeupBytes: number
}): Uint8Array {
  const wakeup = Math.max(0, Math.min(8, Math.trunc(options.wakeupBytes)))
  const data = cjt188DiBytes(options.di)
  const builder = new FrameBuilder()
  for (let index = 0; index < wakeup; index += 1) builder.u8(0xfe)
  const start = builder.length
  builder
    .u8(0x68)
    .u8(options.meterType)
    .bytes(cjt188MeterBytes(options.meter))
    .u8(0x68)
    .u8(CJT188_CONTROL.read)
    .u8(data.length)
    .bytes(data)
  const frame = builder.u8(0).u8(0x16).toBytes()
  frame[frame.length - 2] = checksum(frame, start, frame.length - 3)
  return frame
}

function checksum(frame: Uint8Array, start: number, endInclusive: number): number {
  let sum = 0
  for (let index = start; index <= endInclusive; index += 1) sum = (sum + (frame[index] ?? 0)) & 0xff
  return sum
}

export interface Cjt188Expectation {
  readonly meter: Uint8Array
  /** 请求控制码；应答是它 | 0x80（正常）或 | 0xC0（异常）。 */
  readonly control: number
  readonly expectedDataBytes?: number
  readonly di?: string
}

/**
 * 收帧。校验顺序与 645 一致：帧界 → 表号 → 控制码 → 数据长度。
 *
 * 188 的异常应答把错误码放在数据域首字节，且**不**加 33H。
 */
export function cjt188Parser(expect: Cjt188Expectation): FrameParser {
  return (buffer) => {
    const start = findFrameStart(buffer)
    if (start === undefined) {
      if (buffer.length > 32) {
        throw new PlcError({
          code: "PROTOCOL_ERROR",
          message: `CJ/T 188 报文找不到帧起始符 68H（已收到 ${buffer.length} 字节）`,
          detail: { length: buffer.length },
        })
      }
      return undefined
    }
    if (buffer.length < start + 12) return undefined
    const length = buffer[start + 11] ?? 0
    const total = start + 14 + length
    if (buffer.length < total) return undefined

    const expected = checksum(buffer, start, start + 11 + length)
    const actual = buffer[start + 12 + length] ?? 0
    if (expected !== actual) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `CJ/T 188 校验和错误：期望 ${expected.toString(16).toUpperCase()}，收到 ${actual.toString(16).toUpperCase()}`,
        detail: { expected, actual },
      })
    }
    if (buffer[total - 1] !== 0x16) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `CJ/T 188 结束符不是 16H：${(buffer[total - 1] ?? 0).toString(16).toUpperCase()}`,
      })
    }

    const meter = buffer.slice(start + 2, start + 9)
    if (expect.meter.some((byte, index) => byte !== meter[index])) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `CJ/T 188 表号不匹配：期望 ${cjt188MeterText(expect.meter)}，收到 ${cjt188MeterText(meter)}`,
        detail: { expected: cjt188MeterText(expect.meter), received: cjt188MeterText(meter) },
      })
    }

    const control = buffer[start + 10] ?? 0
    const data = buffer.slice(start + 12, start + 12 + length)
    if (control === ((expect.control | 0xc0) & 0xff)) {
      throw new PlcError({
        code: "DEVICE_ERROR",
        message: `CJ/T 188 异常应答：错误码 0x${(data[0] ?? 0).toString(16).toUpperCase().padStart(2, "0")}`,
        detail: { control, errorCode: data[0] ?? 0, di: expect.di ?? "" },
      })
    }
    if (control !== ((expect.control | 0x80) & 0xff)) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `CJ/T 188 控制码不匹配：期望 ${((expect.control | 0x80) & 0xff).toString(16).toUpperCase()}，收到 ${control.toString(16).toUpperCase()}`,
        detail: { expected: (expect.control | 0x80) & 0xff, received: control },
      })
    }
    if (expect.expectedDataBytes !== undefined && data.length !== expect.expectedDataBytes) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `CJ/T 188 数据长度不符：期望 ${expect.expectedDataBytes} 字节，收到 ${data.length} 字节（DI ${expect.di ?? "?"}）`,
        detail: { expected: expect.expectedDataBytes, received: data.length },
      })
    }
    return data
  }
}

/** 跳过前导 FE，定位 `68H T A0..A6 68H` 的帧首。 */
function findFrameStart(buffer: Uint8Array): number | undefined {
  for (let index = 0; index + 10 < buffer.length; index += 1) {
    if (buffer[index] === 0x68 && buffer[index + 9] === 0x68) return index
  }
  return undefined
}
