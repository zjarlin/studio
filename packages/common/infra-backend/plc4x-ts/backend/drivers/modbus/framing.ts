import { PlcError } from "../../../shared/errors.ts"
import type { FrameParser } from "../../transport.ts"
import {
  asciiToBytes,
  bytesToAscii,
  crc16Modbus,
  fromHexUpper,
  lrcModbus,
  toHexUpper,
} from "../../frame.ts"

/**
 * Modbus 的三种「框」（frame）：
 *
 * | 名字 | 头 | 尾 | 用在 |
 * | --- | --- | --- | --- |
 * | `mbap` | 事务号 + 协议号 + 长度 + 单元号 | 无 | TCP / UDP |
 * | `rtu` | 站号 | CRC16 | 串口 RTU，也被「RTU over TCP」复用 |
 * | `ascii` | `:` | LRC + CRLF | 串口 ASCII，也被「ASCII over TCP」复用 |
 *
 * 帧格式和「是不是 TCP」**没有关系**：RTU over TCP 就是 TCP 上跑 RTU 帧。
 * 所以这里按帧格式分，不按传输分。
 *
 * 类型本身住在 `shared/modbus.ts`：帧格式还决定站号区间（`unit-id` 的上界），
 * 而那个区间要给浏览器侧的表单用 —— 定义留在 backend 会让前端 import 到
 * `node:net`。这里只做再导出，`ModbusSession` 等内部代码的 import 一行不用改。
 */
export type { ModbusFraming } from "../../../shared/modbus.ts"
import type { ModbusFraming } from "../../../shared/modbus.ts"

/** 事务号。只在 `mbap` 有意义：一条连接上递增，用于丢弃上一次超时的迟到响应。 */
export interface ModbusIdCounter {
  next(): number
}

export function createIdCounter(): ModbusIdCounter {
  let current = 0
  return {
    next(): number {
      const id = current
      current = (current + 1) & 0xffff
      return id
    },
  }
}

/** 组帧：把 PDU 包成线上字节。 */
export function wrapPdu(
  framing: ModbusFraming,
  pdu: Uint8Array,
  station: number,
  transactionId: number,
): Uint8Array {
  if (framing === "mbap") {
    const out = new Uint8Array(7 + pdu.length)
    out[0] = (transactionId >>> 8) & 0xff
    out[1] = transactionId & 0xff
    // 协议号恒 0：字节 2、3 已是 0。
    const length = pdu.length + 1
    out[4] = (length >>> 8) & 0xff
    out[5] = length & 0xff
    out[6] = station
    out.set(pdu, 7)
    return out
  }
  if (framing === "rtu") {
    const body = new Uint8Array(1 + pdu.length)
    body[0] = station
    body.set(pdu, 1)
    const crc = crc16Modbus(body)
    const out = new Uint8Array(body.length + 2)
    out.set(body, 0)
    out.set(crc, body.length)
    return out
  }
  const body = new Uint8Array(1 + pdu.length)
  body[0] = station
  body.set(pdu, 1)
  const hex = toHexUpper(body)
  const text = `:${hex}${lrcModbus(body)}\r\n`
  return asciiToBytes(text)
}

export interface ResponseExpectation {
  readonly framing: ModbusFraming
  readonly station: number
  readonly transactionId: number
  /** 期望的功能码（异常响应是 `功能码 | 0x80`）。 */
  readonly functionCode: number
  /** 读响应里 `byteCount` 之后的字节数；写响应为 0。用于 RTU 定长判断。 */
  readonly expectedDataBytes?: number
}

/**
 * 收帧：从累积缓冲切出 PDU 并校验。
 *
 * 三层校验的顺序是刻意的：**长度 → 事务号/站号 → 异常码**。
 * 反过来的话，一条迟到的旧响应会先被当成异常码解释，日志里全是误导信息。
 */
export function responseParser(expect: ResponseExpectation): FrameParser {
  return (buffer) => {
    if (expect.framing === "mbap") return parseMbap(buffer, expect)
    if (expect.framing === "rtu") return parseRtu(buffer, expect)
    return parseAscii(buffer, expect)
  }
}

function parseMbap(buffer: Uint8Array, expect: ResponseExpectation): Uint8Array | undefined {
  if (buffer.length < 6) return undefined
  const transactionId = ((buffer[0] ?? 0) << 8) | (buffer[1] ?? 0)
  const length = ((buffer[4] ?? 0) << 8) | (buffer[5] ?? 0)
  if (buffer.length < 6 + length) return undefined
  if (transactionId !== expect.transactionId) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `Modbus 事务号不匹配：期望 ${expect.transactionId}，收到 ${transactionId}`,
      detail: { expected: expect.transactionId, received: transactionId },
    })
  }
  const unit = buffer[6]
  if (unit !== undefined && expect.station > 0 && unit !== expect.station) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `Modbus 单元号不匹配：期望 ${expect.station}，收到 ${unit}`,
      detail: { expected: expect.station, received: unit },
    })
  }
  const pdu = buffer.slice(7, 6 + length)
  checkPdu(pdu, expect.functionCode)
  return pdu
}

function parseRtu(buffer: Uint8Array, expect: ResponseExpectation): Uint8Array | undefined {
  if (buffer.length < 5) return undefined
  const station = buffer[0]
  if (station !== undefined && expect.station > 0 && station !== expect.station) {
    // 站号不对不能直接报错：总线上可能有别的从站，等到写满预期长度再判。
    if (buffer.length < 8) return undefined
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `Modbus RTU 站号不匹配：期望 ${expect.station}，收到 ${station}`,
      detail: { expected: expect.station, received: station },
    })
  }
  const functionCode = buffer[1] ?? 0
  let total: number
  if ((functionCode & 0x80) !== 0) {
    total = 5
  } else if (functionCode === 1 || functionCode === 2 || functionCode === 3 || functionCode === 4) {
    const byteCount = buffer[2] ?? 0
    total = 3 + byteCount + 2
  } else {
    total = 8
  }
  if (buffer.length < total) return undefined
  const body = buffer.slice(0, total - 2)
  const crc = crc16Modbus(body)
  if ((buffer[total - 2] ?? 0) !== (crc[0] ?? 0) || (buffer[total - 1] ?? 0) !== (crc[1] ?? 0)) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "Modbus RTU CRC 校验失败" })
  }
  const pdu = body.slice(1)
  checkPdu(pdu, expect.functionCode)
  return pdu
}

function parseAscii(buffer: Uint8Array, expect: ResponseExpectation): Uint8Array | undefined {
  const text = bytesToAscii(buffer)
  const end = text.indexOf("\r\n")
  if (end < 0) return undefined
  const frame = text.slice(0, end)
  if (!frame.startsWith(":")) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "Modbus ASCII 帧缺少起始 ':'" })
  }
  if (frame.length < 5) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "Modbus ASCII 帧过短" })
  }
  const bytes = fromHexUpper(frame.slice(1))
  const lrc = frame.slice(-2)
  const body = bytes.slice(0, bytes.length - 1)
  if (lrcModbus(body) !== lrc) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "Modbus ASCII LRC 校验失败" })
  }
  const station = body[0] ?? 0
  if (expect.station > 0 && station !== expect.station) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `Modbus ASCII 站号不匹配：期望 ${expect.station}，收到 ${station}`,
      detail: { expected: expect.station, received: station },
    })
  }
  const pdu = body.slice(1)
  checkPdu(pdu, expect.functionCode)
  return pdu
}

/** 异常响应是「功能码 | 0x80 + 异常码」，在这里统一转成 `DEVICE_ERROR`。 */
export function checkPdu(pdu: Uint8Array, functionCode: number): void {
  if (pdu.length < 2) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `Modbus 响应 PDU 过短：${pdu.length} 字节`,
    })
  }
  const received = pdu[0] ?? 0
  if (received === (functionCode | 0x80)) {
    const exception = pdu[1] ?? 0
    throw new PlcError({
      code: "DEVICE_ERROR",
      message: `Modbus 异常响应 ${exception}（${MODBUS_EXCEPTIONS[exception] ?? "未知异常"}）`,
      detail: { functionCode, exception },
    })
  }
  if (received !== functionCode) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `Modbus 功能码不匹配：期望 ${functionCode}，收到 ${received}`,
      detail: { expected: functionCode, received },
    })
  }
}

/** Modbus 标准异常码。日志里给中文，现场不必再翻手册。 */
export const MODBUS_EXCEPTIONS: Readonly<Record<number, string>> = {
  1: "非法功能码",
  2: "非法数据地址",
  3: "非法数据值",
  4: "从站设备故障",
  5: "确认（处理中）",
  6: "从站设备忙",
  8: "存储奇偶校验错",
  10: "网关路径不可用",
  11: "网关目标设备无响应",
}
