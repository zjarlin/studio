import { PlcError } from "../../../shared/errors.ts"

const MAGIC = Uint8Array.of(0x44, 0x42, 0x50, 0x00)

export const FANUC_DBP_CONNECT = 0x0016
export const FANUC_DBP_DISCONNECT = 0x0014

function u16le(value: number): [number, number] {
  return [value & 0xff, (value >>> 8) & 0xff]
}

function u32le(value: number): [number, number, number, number] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]
}

function readU16le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)
}

function readU32le(bytes: Uint8Array, offset: number): number {
  return (((bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)
    | ((bytes[offset + 2] ?? 0) << 16) | ((bytes[offset + 3] ?? 0) << 24)) >>> 0)
}

export function encodeDbpRequest(command: number, body: Uint8Array = new Uint8Array(0)): Uint8Array {
  const payloadLength = 8 + body.length
  const out = new Uint8Array(8 + payloadLength)
  out.set(MAGIC, 0)
  out.set(u32le(payloadLength), 4)
  out.set([0, 0], 8)
  out.set(u16le(4 + body.length), 10)
  out.set(u16le(command), 12)
  out.set(u16le(body.length), 14)
  out.set(body, 16)
  return out
}

export function fanucParser(buffer: Uint8Array): Uint8Array | undefined {
  if (buffer.length < 8) return undefined
  if (buffer[0] !== MAGIC[0] || buffer[1] !== MAGIC[1] || buffer[2] !== MAGIC[2] || buffer[3] !== MAGIC[3]) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "FANUC DBP 魔数不是 DBP\\0" })
  }
  const payloadLength = readU32le(buffer, 4)
  if (payloadLength < 8 || payloadLength > 1 << 20) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `FANUC DBP 载荷长度非法：${payloadLength}` })
  }
  const total = 8 + payloadLength
  if (buffer.length < total) return undefined
  return buffer.slice(0, total)
}

export interface DbpResponse {
  readonly code: number
  readonly data: Uint8Array
  readonly frame: Uint8Array
}

export function decodeDbpResponse(frame: Uint8Array): DbpResponse {
  if (frame.length < 16) throw new PlcError({ code: "PROTOCOL_ERROR", message: "FANUC DBP 响应过短" })
  const payloadLength = readU32le(frame, 4)
  if (payloadLength < 8 || frame.length < 8 + payloadLength) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "FANUC DBP 响应长度不符" })
  }
  const payload = frame.subarray(8, 8 + payloadLength)
  const code = readU16le(payload, 4)
  const dataLength = readU16le(payload, 6)
  if (8 + dataLength > payload.length) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "FANUC DBP 数据区截断" })
  }
  return { code, data: payload.slice(8, 8 + dataLength), frame }
}

export function encodeDbpU16Pair(first: number, second: number): Uint8Array {
  return Uint8Array.of(...u16le(first), ...u16le(second))
}


