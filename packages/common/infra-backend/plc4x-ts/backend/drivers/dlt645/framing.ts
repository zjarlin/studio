import { PlcError } from "../../../shared/errors.ts"
import type { FrameParser } from "../../transport.ts"
import { FrameBuilder } from "../../frame.ts"
import { dlt645MeterBytes, dlt645MeterText } from "./address.ts"

/**
 * DL/T 645-2007 的帧。
 *
 * ```
 * FE×N | 68H | A0..A5 (6B BCD) | 68H | C | L | DATA | CS | 16H
 * ```
 *
 * 两条**只在实现里存在**的规则，写在这里免得每个调用方再猜：
 * 1. 数据域每个字节传输前后都要 ±33H（读请求的 DI、应答的数据项、写请求的密码与数值）；
 * 2. `CS` 从第一个 `68H` 起累加到 `L`（含 `L`）取低 8 位，**不含**前导 `FE`。
 */
export const DLT645_DATA_OFFSET = 0x33

/** 常用控制码。应答 = 请求 | 0x80（正常）或 请求 | 0xC0（异常）。 */
export const DLT645_CONTROL = {
  read: 0x11,
  readNext: 0x12,
  readAddress: 0x13,
  write: 0x14,
  freeze: 0x16,
  changePassword: 0x18,
  close: 0x1c,
  open: 0x1d,
} as const

/** 数据域加偏移（组帧用）。 */
export function withDataOffset(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length)
  for (let index = 0; index < bytes.length; index += 1) {
    out[index] = ((bytes[index] ?? 0) + DLT645_DATA_OFFSET) & 0xff
  }
  return out
}

/** 数据域去偏移（收帧用）。 */
export function withoutDataOffset(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length)
  for (let index = 0; index < bytes.length; index += 1) {
    out[index] = ((bytes[index] ?? 0) - DLT645_DATA_OFFSET) & 0xff
  }
  return out
}

/** DI 文本（`02010100`）→ 线上顺序 `DI0 DI1 DI2 DI3`（低字节先传）。 */
export function dlt645DiBytes(di: string): Uint8Array {
  const bytes = new Uint8Array(4)
  for (let index = 0; index < 4; index += 1) {
    // di 是 DI3 DI2 DI1 DI0 的书写顺序，线上反过来。
    bytes[index] = Number.parseInt(di.slice(6 - index * 2, 8 - index * 2), 16)
  }
  return bytes
}

/** 组一个读数据请求帧（控制码 11H）。 */
export function buildDlt645ReadFrame(options: {
  readonly meter: string
  readonly di: string
  readonly wakeupBytes: number
}): Uint8Array {
  const data = withDataOffset(dlt645DiBytes(options.di))
  return assembleFrame(dlt645MeterBytes(options.meter), DLT645_CONTROL.read, data, options.wakeupBytes)
}

/**
 * 控制命令的报文布局。
 *
 * 标准（645-2007）里**动作由控制码区分**：跳闸 `1CH`、合闸 `1DH`，数据域只有
 * 密码（4）+ 操作者（4）。但现场确实存在另一类表：控制码固定 `1CH`，动作放在
 * 数据域首字节的「控制命令字」里。这两种不是同一件事，必须显式选，而不是猜。
 */
export type Dlt645ControlLayout = "code" | "word"

export const DLT645_CONTROL_LAYOUTS: ReadonlySet<string> = new Set(["code", "word"])

/** 组一个控制命令帧（跳闸 / 合闸）。 */
export function buildDlt645ControlFrame(options: {
  readonly meter: string
  /** 控制码：`code` 布局下按动作取 1CH/1DH；`word` 布局下固定 1CH。 */
  readonly control: number
  readonly password: Uint8Array
  readonly operatorCode: Uint8Array
  /** `word` 布局的控制命令字；`code` 布局不传。 */
  readonly commandByte?: number
  readonly wakeupBytes: number
}): Uint8Array {
  const prefix = options.commandByte === undefined ? 0 : 1
  const body = new Uint8Array(prefix + 8)
  if (options.commandByte !== undefined) body[0] = options.commandByte & 0xff
  body.set(options.password, prefix)
  body.set(options.operatorCode, prefix + 4)
  return assembleFrame(
    dlt645MeterBytes(options.meter),
    options.control,
    withDataOffset(body),
    options.wakeupBytes,
  )
}

/** 组一个写数据请求帧（控制码 14H）。数值按 BCD 低字节先传。 */
export function buildDlt645WriteFrame(options: {
  readonly meter: string
  readonly di: string
  readonly password: Uint8Array
  readonly operatorCode: Uint8Array
  readonly value: Uint8Array
  readonly wakeupBytes: number
}): Uint8Array {
  const body = new Uint8Array(12 + options.value.length)
  body.set(dlt645DiBytes(options.di), 0)
  body.set(options.password, 4)
  body.set(options.operatorCode, 8)
  body.set(options.value, 12)
  return assembleFrame(
    dlt645MeterBytes(options.meter),
    DLT645_CONTROL.write,
    withDataOffset(body),
    options.wakeupBytes,
  )
}

function assembleFrame(
  meter: Uint8Array,
  control: number,
  data: Uint8Array,
  wakeupBytes: number,
): Uint8Array {
  const wakeup = Math.max(0, Math.min(8, Math.trunc(wakeupBytes)))
  const builder = new FrameBuilder()
  for (let index = 0; index < wakeup; index += 1) builder.u8(0xfe)
  const start = builder.length
  builder.u8(0x68).bytes(meter).u8(0x68).u8(control).u8(data.length).bytes(data)
  const frame = builder.u8(0).u8(0x16).toBytes()
  const sum = checksum(frame, start, frame.length - 3)
  frame[frame.length - 2] = sum
  return frame
}

/** CS = 从第一个 68H 到 L（含）的累加和低 8 位。 */
function checksum(frame: Uint8Array, start: number, endInclusive: number): number {
  let sum = 0
  for (let index = start; index <= endInclusive; index += 1) sum = (sum + (frame[index] ?? 0)) & 0xff
  return sum
}

export interface Dlt645Expectation {
  readonly meter: Uint8Array
  /** 请求的控制码（应答是它 | 0x80 / 0xC0）。 */
  readonly control: number
  /** 期望的数据域字节数；`undefined` 表示不校验（数据块长度由表决定）。 */
  readonly expectedDataBytes?: number
  readonly di?: string
}

/**
 * 收帧。
 *
 * 与 Modbus 的 `responseParser` 同一个取向：**先帧界，再地址，最后错误码**。
 * 反过来的话，一条迟到的旧响应会先被当成错误码解释，日志里全是误导信息。
 */
export function dlt645Parser(expect: Dlt645Expectation): FrameParser {
  return (buffer) => {
    const start = findFrameStart(buffer)
    if (start === undefined) {
      if (buffer.length > 32) {
        throw new PlcError({
          code: "PROTOCOL_ERROR",
          message: `DL/T 645 报文找不到帧起始符 68H（已收到 ${buffer.length} 字节）`,
          detail: { length: buffer.length },
        })
      }
      return undefined
    }
    if (buffer.length < start + 10) return undefined
    const length = buffer[start + 9] ?? 0
    const total = start + 10 + length + 2
    if (buffer.length < total) return undefined

    const expected = checksum(buffer, start, start + 9 + length)
    const actual = buffer[start + 10 + length] ?? 0
    if (expected !== actual) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `DL/T 645 校验和错误：期望 ${expected.toString(16).toUpperCase()}，收到 ${actual.toString(16).toUpperCase()}`,
        detail: { expected, actual },
      })
    }
    if (buffer[total - 1] !== 0x16) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `DL/T 645 结束符不是 16H：${(buffer[total - 1] ?? 0).toString(16).toUpperCase()}`,
      })
    }

    const meter = buffer.slice(start + 1, start + 7)
    if (expect.meter.some((byte, index) => byte !== meter[index])) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `DL/T 645 表号不匹配：期望 ${dlt645MeterText(expect.meter)}，收到 ${dlt645MeterText(meter)}`,
        detail: {
          expected: dlt645MeterText(expect.meter),
          received: dlt645MeterText(meter),
        },
      })
    }

    const control = buffer[start + 8] ?? 0
    const rawData = buffer.slice(start + 10, start + 10 + length)
    if (control === ((expect.control | 0xc0) & 0xff)) {
      throw new PlcError({
        code: "DEVICE_ERROR",
        message: `DL/T 645 异常应答：${dlt645ErrorText(rawData[0] ?? 0)}`,
        detail: {
          control,
          errorCode: rawData[0] ?? 0,
          di: expect.di ?? "",
          meter: dlt645MeterText(meter),
        },
      })
    }
    if (control !== ((expect.control | 0x80) & 0xff)) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `DL/T 645 控制码不匹配：期望 ${((expect.control | 0x80) & 0xff).toString(16).toUpperCase()}，收到 ${control.toString(16).toUpperCase()}`,
        detail: { expected: (expect.control | 0x80) & 0xff, received: control },
      })
    }
    if (expect.expectedDataBytes !== undefined && rawData.length !== expect.expectedDataBytes) {
      throw new PlcError({
        code: "PROTOCOL_ERROR",
        message: `DL/T 645 数据长度不符：期望 ${expect.expectedDataBytes} 字节，收到 ${rawData.length} 字节（DI ${expect.di ?? "?"}）`,
        detail: { expected: expect.expectedDataBytes, received: rawData.length },
      })
    }
    return withoutDataOffset(rawData)
  }
}

/** 跳过前导 FE，定位 `68H ... 68H` 的帧首。 */
function findFrameStart(buffer: Uint8Array): number | undefined {
  for (let index = 0; index + 8 < buffer.length; index += 1) {
    if (buffer[index] === 0x68 && buffer[index + 7] === 0x68) return index
  }
  return undefined
}

// BCD 编解码与 188 共用一份，避免两个表计协议各写一套（差一位的 bug 最难查）。
export { bcdToBigInt, bigIntToBcdBytes, bigIntToBytes } from "../meter/bcd.ts"

/** 6 位十进制密码 → 4 字节（PA + 3 字节 BCD）。 */
export function dlt645PasswordBytes(password: string, level = 0x02): Uint8Array {
  const digits = password.trim()
  if (!/^\d{1,6}$/u.test(digits)) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `DL/T 645 密码必须是 1–6 位数字：${password}`,
    })
  }
  const out = new Uint8Array(4)
  out[0] = level & 0xff
  const padded = digits.padStart(6, "0")
  out[1] = Number.parseInt(padded.slice(0, 2), 16)
  out[2] = Number.parseInt(padded.slice(2, 4), 16)
  out[3] = Number.parseInt(padded.slice(4, 6), 16)
  return out
}

/** 8 位十进制操作者代码 → 4 字节 BCD。 */
export function dlt645OperatorBytes(code: string): Uint8Array {
  const digits = code.trim()
  if (!/^\d{1,8}$/u.test(digits)) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `DL/T 645 操作者代码必须是 1–8 位数字：${code}`,
    })
  }
  const padded = digits.padStart(8, "0")
  const out = new Uint8Array(4)
  for (let index = 0; index < 4; index += 1) {
    out[index] = Number.parseInt(padded.slice(index * 2, index * 2 + 2), 16)
  }
  return out
}

/** 异常应答错误码 → 中文。现场不必再翻手册。 */
export function dlt645ErrorText(code: number): string {
  // 异常帧的数据域按标准是**不**加 33H 的错误码；部分表仍加了，所以两种都认。
  const normalized = code >= 0x33 && code <= 0x3c ? code - DLT645_DATA_OFFSET : code
  const table: Readonly<Record<number, string>> = {
    0x01: "其他错误",
    0x02: "无请求数据",
    0x03: "密码错误 / 未授权",
    0x04: "通信速率不能更改",
    0x05: "年时区数超",
    0x06: "日时段数超",
    0x07: "费率数超",
    0x08: "通讯超时",
  }
  const text = table[normalized]
  return text === undefined ? `错误码 ${normalized.toString(16).toUpperCase().padStart(2, "0")}` : text
}
