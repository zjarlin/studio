import { PlcError } from "../../../shared/errors.ts"
import { abCipTypeSpecOfCode, type AbCipTypeSpec } from "../../../shared/ab.ts"
import { asciiToBytes } from "../../frame.ts"

const EIP_HEADER_SIZE = 24

export const EIP_REGISTER_SESSION = 0x0065
export const EIP_SEND_RR_DATA = 0x006f
export const CIP_READ_TAG = 0x4c
export const CIP_WRITE_TAG = 0x4d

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

function eipFrame(command: number, session: number, senderContext: Uint8Array, payload: Uint8Array): Uint8Array {
  if (senderContext.length !== 8) {
    throw new PlcError({ code: "INTERNAL", message: "EtherNet/IP sender context 必须是 8 字节" })
  }
  const out = new Uint8Array(EIP_HEADER_SIZE + payload.length)
  out.set(u16le(command), 0)
  out.set(u16le(payload.length), 2)
  out.set(u32le(session), 4)
  out.set(senderContext, 12)
  out.set(payload, EIP_HEADER_SIZE)
  return out
}

export function encodeRegisterSession(senderContext: Uint8Array = new Uint8Array(8)): Uint8Array {
  return eipFrame(EIP_REGISTER_SESSION, 0, senderContext, Uint8Array.of(1, 0, 0, 0))
}

export function encodeSendRRData(
  session: number,
  cip: Uint8Array,
  senderContext: Uint8Array = new Uint8Array(8),
): Uint8Array {
  const payload = new Uint8Array(8 + 4 + 4 + cip.length)
  // Interface Handle(4) + Timeout(2) + Item Count(2) 固定为 0 / 0 / 2。
  payload[6] = 2
  payload[8] = 0x00
  payload[9] = 0x00
  payload[10] = 0x00
  payload[11] = 0x00
  payload[12] = 0xb2
  payload[13] = 0x00
  payload.set(u16le(cip.length), 14)
  payload.set(cip, 16)
  return eipFrame(EIP_SEND_RR_DATA, session, senderContext, payload)
}

/** 按 EIP 24 字节头里的 little-endian 长度切帧。 */
export function eipParser(buffer: Uint8Array): Uint8Array | undefined {
  if (buffer.length < EIP_HEADER_SIZE) return undefined
  const payloadLength = readU16le(buffer, 2)
  const total = EIP_HEADER_SIZE + payloadLength
  if (buffer.length < total) return undefined
  return buffer.slice(0, total)
}

export interface EipFrameInfo {
  readonly command: number
  readonly payloadLength: number
  readonly session: number
  readonly status: number
  readonly senderContext: Uint8Array
  readonly payload: Uint8Array
}

export function decodeEipFrame(frame: Uint8Array): EipFrameInfo {
  if (frame.length < EIP_HEADER_SIZE) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "EtherNet/IP 报文不足 24 字节" })
  }
  const payloadLength = readU16le(frame, 2)
  const end = EIP_HEADER_SIZE + payloadLength
  if (frame.length < end) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "EtherNet/IP 报文长度不足" })
  }
  return {
    command: readU16le(frame, 0),
    payloadLength,
    session: readU32le(frame, 4),
    status: readU32le(frame, 8),
    senderContext: frame.slice(12, 20),
    payload: frame.slice(EIP_HEADER_SIZE, end),
  }
}

function pathSegment(tag: string): Uint8Array {
  const bytes = asciiToBytes(tag)
  if (bytes.length > 255) {
    throw new PlcError({ code: "INVALID_ADDRESS", message: `EtherNet/IP 路径段超过 255 字节：${tag}` })
  }
  const out = new Uint8Array(2 + bytes.length + (bytes.length % 2))
  out[0] = 0x91
  out[1] = bytes.length
  out.set(bytes, 2)
  return out
}

/** 符号 tag 按 `.` 拆段，纯数字成员使用 CIP member segment；每段补偶字节对齐。 */
export function encodeCipTagPath(tag: string): Uint8Array {
  const parts = tag.split(".").filter((part) => part.length > 0)
  if (parts.length === 0) throw new PlcError({ code: "INVALID_ADDRESS", message: "EtherNet/IP tag 名为空" })
  const encoded = parts.map((part) =>
    /^\d+$/u.test(part) && Number(part) <= 0xff ? Uint8Array.of(0x28, Number(part)) : pathSegment(part),
  )
  let length = 0
  for (const part of encoded) length += part.length
  if (length % 2 !== 0) length += 1
  if (length / 2 > 255) {
    throw new PlcError({ code: "INVALID_ADDRESS", message: `EtherNet/IP 路径过长：${tag}` })
  }
  const out = new Uint8Array(length)
  let cursor = 0
  for (const part of encoded) {
    out.set(part, cursor)
    cursor += part.length
  }
  return out
}

export function encodeCipReadTag(tag: string, elements = 1): Uint8Array {
  const path = encodeCipTagPath(tag)
  const out = new Uint8Array(2 + path.length + 2)
  out[0] = CIP_READ_TAG
  out[1] = path.length / 2
  out.set(path, 2)
  out.set(u16le(elements), 2 + path.length)
  return out
}

export function encodeCipWriteTag(
  tag: string,
  typeCode: number,
  payload: Uint8Array,
  elements = 1,
): Uint8Array {
  const path = encodeCipTagPath(tag)
  const out = new Uint8Array(2 + path.length + 4 + payload.length)
  out[0] = CIP_WRITE_TAG
  out[1] = path.length / 2
  out.set(path, 2)
  let at = 2 + path.length
  out.set(u16le(typeCode), at)
  at += 2
  out.set(u16le(elements), at)
  at += 2
  out.set(payload, at)
  return out
}

/** SendRRData 里只有 Unconnected Data Item（0x00B2）承载 CIP，Null Address Item 必须无数据。 */
export function unconnectedCipOf(frame: Uint8Array): Uint8Array {
  const eip = decodeEipFrame(frame)
  if (eip.command !== EIP_SEND_RR_DATA) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `EtherNet/IP 响应命令不是 SendRRData：0x${eip.command.toString(16)}`,
    })
  }
  if (eip.status !== 0) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `EtherNet/IP 头状态非零：0x${eip.status.toString(16)}`,
      detail: { status: eip.status },
    })
  }
  const body = eip.payload
  if (body.length < 8) throw new PlcError({ code: "PROTOCOL_ERROR", message: "SendRRData 载荷过短" })
  let offset = 6
  const count = readU16le(body, offset)
  offset += 2
  for (let index = 0; index < count; index += 1) {
    if (offset + 4 > body.length) break
    const type = readU16le(body, offset)
    const length = readU16le(body, offset + 2)
    offset += 4
    if (offset + length > body.length) break
    if (type === 0x00b2) return body.slice(offset, offset + length)
    offset += length
  }
  throw new PlcError({ code: "PROTOCOL_ERROR", message: "SendRRData 缺少 Unconnected Data Item" })
}

export interface CipReply {
  readonly service: number
  readonly status: number
  readonly body: Uint8Array
}

export function decodeCipReply(cip: Uint8Array, expectedService: number): CipReply {
  if (cip.length < 4) throw new PlcError({ code: "PROTOCOL_ERROR", message: "CIP 响应不足 4 字节" })
  const service = cip[0] ?? 0
  if (service !== (expectedService | 0x80)) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `CIP 响应服务非法：期望 0x${(expectedService | 0x80).toString(16)}，收到 0x${service.toString(16)}`,
      detail: { expectedService, service },
    })
  }
  const status = cip[2] ?? 0
  const additionalWords = cip[3] ?? 0
  const start = 4 + additionalWords * 2
  if (start > cip.length) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "CIP 附加状态长度越界" })
  }
  return { service, status, body: cip.slice(start) }
}

export interface CipReadValue {
  readonly type: AbCipTypeSpec | undefined
  readonly typeCode: number
  readonly value: Uint8Array
}

export function decodeCipReadValue(reply: CipReply): CipReadValue {
  if (reply.body.length < 2) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "CIP Read Tag 响应缺少类型码" })
  }
  const typeCode = readU16le(reply.body, 0)
  return {
    typeCode,
    type: abCipTypeSpecOfCode(typeCode),
    value: reply.body.slice(2),
  }
}

export function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

