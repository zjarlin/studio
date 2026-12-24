import { PlcError } from "../../../shared/errors.ts"

const BVLC_VERSION = 0x81
const BVLC_ORIGINAL_UNICAST = 0x0a
const BVLC_ORIGINAL_BROADCAST = 0x0b
const NPDU_VERSION = 0x01

export const BACNET_READ_PROPERTY = 0x0c
export const BACNET_WRITE_PROPERTY = 0x0f
export const BACNET_PROPERTY_PRESENT_VALUE = 85

export interface BacnetResponse {
  readonly kind: "complex-ack" | "simple-ack" | "error" | "reject"
  readonly invokeId: number
  readonly service: number
  readonly value?: Uint8Array
  readonly errorClass?: number
  readonly errorCode?: number
}

function u16be(value: number): [number, number] {
  return [(value >>> 8) & 0xff, value & 0xff]
}

function u32be(value: number): [number, number, number, number] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]
}

function contextUnsigned(tag: number, value: number): Uint8Array {
  if (value < 0) throw new PlcError({ code: "INVALID_VALUE", message: `BACnet 上下文值不能为负：${value}` })
  let width = 1
  while (width < 4 && value > 0xff ** width) width += 1
  const bytes = new Uint8Array(1 + width)
  bytes[0] = (tag << 4) | 0x08 | width
  for (let index = 0; index < width; index += 1) {
    bytes[1 + index] = (value >>> ((width - index - 1) * 8)) & 0xff
  }
  return bytes
}

function wrapBvlc(apdu: Uint8Array): Uint8Array {
  const length = 4 + 2 + apdu.length
  const out = new Uint8Array(length)
  out.set([BVLC_VERSION, BVLC_ORIGINAL_UNICAST, ...u16be(length), NPDU_VERSION, 0x00])
  out.set(apdu, 6)
  return out
}

function objectIdentifier(objectType: number, instance: number): Uint8Array {
  const value = (((objectType & 0x3ff) << 22) | (instance & 0x3fffff)) >>> 0
  return new Uint8Array(u32be(value))
}

export function encodeBacnetReadProperty(args: {
  readonly objectType: number
  readonly instance: number
  readonly propertyId: number
  readonly invokeId: number
}): Uint8Array {
  const obj = objectIdentifier(args.objectType, args.instance)
  const prop = contextUnsigned(1, args.propertyId)
  const apdu = new Uint8Array(4 + 5 + prop.length)
  apdu.set([0x00, 0x05, args.invokeId & 0xff, BACNET_READ_PROPERTY], 0)
  apdu[4] = 0x0c
  apdu.set(obj, 5)
  apdu.set(prop, 9)
  return wrapBvlc(apdu)
}

/** 写属性载荷已由连接层按默认 ABCD 编成大端字节。 */
export function encodeBacnetWriteProperty(args: {
  readonly objectType: number
  readonly instance: number
  readonly propertyId: number
  readonly invokeId: number
  readonly bit: boolean
  readonly payload: Uint8Array
}): Uint8Array {
  let appValue: Uint8Array
  if (args.bit) {
    if (args.payload.length !== 1) {
      throw new PlcError({ code: "INVALID_VALUE", message: "BACnet 布尔写只接受 1 字节" })
    }
    appValue = Uint8Array.of(args.payload[0] === 0 ? 0x10 : 0x11)
  } else if (args.payload.length === 4) {
    appValue = new Uint8Array(5)
    appValue[0] = 0x44
    appValue.set(args.payload, 1)
  } else if (args.payload.length === 8) {
    appValue = new Uint8Array(9)
    appValue[0] = 0x55
    appValue.set(args.payload, 1)
  } else {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `BACnet 写属性只支持 REAL(4) / DOUBLE(8) / BOOL：收到 ${args.payload.length} 字节`,
      detail: { bytes: args.payload.length },
    })
  }
  const obj = objectIdentifier(args.objectType, args.instance)
  const prop = contextUnsigned(1, args.propertyId)
  const apdu = new Uint8Array(4 + 5 + prop.length + 1 + appValue.length + 1)
  apdu.set([0x00, 0x05, args.invokeId & 0xff, BACNET_WRITE_PROPERTY], 0)
  let at = 4
  apdu[at++] = 0x0c
  apdu.set(obj, at)
  at += 4
  apdu.set(prop, at)
  at += prop.length
  // ProtoForge 的 golden 用 0x2E/0x2F 包住属性值；本仓库按该线级契约测试。
  apdu[at++] = 0x2e
  apdu.set(appValue, at)
  at += appValue.length
  apdu[at] = 0x2f
  return wrapBvlc(apdu)
}

/** 从 UDP 缓冲中按 BVLC 长度切出一条完整报文。 */
export function bacnetParser(buffer: Uint8Array): Uint8Array | undefined {
  if (buffer.length < 4) return undefined
  if (buffer[0] !== BVLC_VERSION) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `BACnet BVLC 版本非法：0x${(buffer[0] ?? 0).toString(16)}`,
    })
  }
  const length = ((buffer[2] ?? 0) << 8) | (buffer[3] ?? 0)
  if (length < 6) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `BACnet BVLC 长度非法：${length}` })
  }
  if (buffer.length < length) return undefined
  return buffer.slice(0, length)
}

function apduOffset(frame: Uint8Array): number {
  if (frame.length < 8 || frame[4] !== NPDU_VERSION) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet NPDU 头非法" })
  }
  const control = frame[5] ?? 0
  let offset = 6
  if ((control & 0x80) !== 0) {
    if (offset + 3 > frame.length) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 目标网络字段截断" })
    offset += 2
    const addressLength = frame[offset] ?? 0
    offset += 1 + addressLength
  }
  if ((control & 0x20) !== 0) {
    if (offset + 3 > frame.length) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 源网络字段截断" })
    offset += 2
    const addressLength = frame[offset] ?? 0
    offset += 1 + addressLength + 1
  }
  if (offset >= frame.length) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 报文缺少 APDU" })
  return offset
}

interface ApplicationTag {
  readonly tag: number
  readonly lengthCode: number
  readonly value: Uint8Array
  readonly next: number
}

function readContextUnsigned(bytes: Uint8Array, start: number, expectedTag: number): {
  readonly value: number
  readonly next: number
} {
  const header = bytes[start]
  if (header === undefined || (header & 0x08) === 0 || header >>> 4 !== expectedTag) {
    throw new PlcError({
      code: "PROTOCOL_ERROR",
      message: `BACnet 缺少上下文标签 ${expectedTag}`,
    })
  }
  const length = header & 0x07
  if (length < 1 || length > 4 || start + 1 + length > bytes.length) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 上下文整数字段非法" })
  }
  let value = 0
  for (let index = 0; index < length; index += 1) {
    value = value * 256 + bytes[start + 1 + index]!
  }
  return { value, next: start + 1 + length }
}

function decodeApplicationTag(bytes: Uint8Array, start: number): ApplicationTag {
  const first = bytes[start]
  if (first === undefined) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 应用值缺失" })
  }
  if ((first & 0x08) !== 0) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 属性值不是应用标签" })
  }
  const tag = first >>> 4
  const lengthCode = first & 0x07
  if (lengthCode === 6 || lengthCode === 7) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 应用标签不能是开闭标签" })
  }
  if (tag === 1) {
    return { tag, lengthCode, value: new Uint8Array(0), next: start + 1 }
  }
  let offset = start + 1
  let length = lengthCode
  if (lengthCode === 5) {
    const marker = bytes[offset]
    if (marker === undefined) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 应用长度缺失" })
    offset += 1
    if (marker <= 253) {
      length = marker
    } else if (marker === 254) {
      if (offset + 2 > bytes.length) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 应用长度截断" })
      length = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0)
      offset += 2
    } else {
      if (offset + 4 > bytes.length) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 应用长度截断" })
      length = (((bytes[offset] ?? 0) << 24) | ((bytes[offset + 1] ?? 0) << 16)
        | ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0)) >>> 0
      offset += 4
    }
  }
  const end = offset + length
  if (end > bytes.length) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 应用值截断" })
  return { tag, lengthCode, value: bytes.slice(offset, end), next: end }
}

export function decodeBacnetResponse(frame: Uint8Array): BacnetResponse {
  if (frame[0] !== BVLC_VERSION) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 响应 BVLC 版本不是 0x81" })
  }
  if (frame[1] !== BVLC_ORIGINAL_UNICAST && frame[1] !== BVLC_ORIGINAL_BROADCAST) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `BACnet 响应 BVLC 类型非法：0x${(frame[1] ?? 0).toString(16)}` })
  }
  const offset = apduOffset(frame)
  const apdu = frame.subarray(offset)
  const pduType = (apdu[0] ?? 0) & 0xf0
  if (pduType === 0x30) {
    if (apdu.length < 3) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet ComplexACK 过短" })
    const invokeId = apdu[1] ?? 0
    const service = apdu[2] ?? 0
    const objectTag = readContextUnsigned(apdu, 3, 0)
    const propertyTag = readContextUnsigned(apdu, objectTag.next, 1)
    let opening = propertyTag.next
    if ((apdu[opening] ?? 0) >>> 4 === 2 && (apdu[opening]! & 0x08) !== 0) {
      opening = readContextUnsigned(apdu, opening, 2).next
    }
    if (apdu[opening] !== 0x3e) {
      throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet ComplexACK 缺少属性值" })
    }
    const app = decodeApplicationTag(apdu, opening + 1)
    if (apdu[app.next] !== 0x3f) {
      throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet ComplexACK 缺少属性值结束标记" })
    }
    return { kind: "complex-ack", invokeId, service, value: apdu.slice(opening + 1, app.next) }
  }
  if (pduType === 0x20) {
    if (apdu.length < 3) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet SimpleACK 过短" })
    return { kind: "simple-ack", invokeId: apdu[1] ?? 0, service: apdu[2] ?? 0 }
  }
  if (pduType === 0x50) {
    if (apdu.length < 7) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet Error PDU 过短" })
    return {
      kind: "error",
      invokeId: apdu[1] ?? 0,
      service: apdu[2] ?? 0,
      errorClass: apdu[4] ?? 0,
      errorCode: apdu[6] ?? 0,
    }
  }
  if (pduType === 0x60) {
    return { kind: "reject", invokeId: apdu[1] ?? 0, service: 0, errorCode: apdu[2] ?? 0 }
  }
  throw new PlcError({ code: "PROTOCOL_ERROR", message: `不支持的 BACnet APDU 类型：0x${pduType.toString(16)}` })
}

function bigEndianBigInt(bytes: Uint8Array, signed: boolean): bigint {
  if (bytes.length === 0 || bytes.length > 8) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `BACnet 整数长度不支持：${bytes.length}` })
  }
  let value = 0n
  for (const byte of bytes) value = (value << 8n) | BigInt(byte)
  if (signed && (bytes[0]! & 0x80) !== 0) value -= 1n << BigInt(bytes.length * 8)
  return value
}

function encodeBigIntWidth(value: bigint, width: number): Uint8Array {
  const bits = BigInt(width * 8)
  const minimum = -(1n << (bits - 1n))
  const maximum = (1n << bits) - 1n
  if (value < minimum || value > maximum) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `BACnet 数值 ${value} 超出 ${width} 字节范围` })
  }
  const normalized = value < 0n ? (1n << bits) + value : value
  const out = new Uint8Array(width)
  for (let index = width - 1; index >= 0; index -= 1) {
    out[index] = Number(normalized >> BigInt((width - index - 1) * 8) & 0xffn)
  }
  return out
}

function encodeFloat64(value: number): Uint8Array {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setFloat64(0, value, false)
  return out
}

/** 把 BACnet 应用值（已被 ComplexACK 解出一层）转换成连接层要的原始大端字节。 */
export function normalizeBacnetValue(
  bytes: Uint8Array,
  requestedBytes: number,
  bit: boolean,
): Uint8Array {
  if (bytes.length === 0) {
    throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet 应用值为空" })
  }
  const tag = decodeApplicationTag(bytes, 0)
  if (bit) {
    if (tag.tag === 1) return Uint8Array.of(tag.lengthCode === 1 ? 1 : 0)
    if (tag.tag === 9 || tag.tag === 2 || tag.tag === 3) {
      return Uint8Array.of(bigEndianBigInt(tag.value, tag.tag === 3) === 0n ? 0 : 1)
    }
    if (tag.tag === 4 && tag.value.length === 4) {
      const value = new DataView(tag.value.buffer, tag.value.byteOffset, 4).getFloat32(0, false)
      return Uint8Array.of(value === 0 ? 0 : 1)
    }
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `BACnet 值不是布尔量（tag ${tag.tag}）` })
  }
  if (tag.tag === 4) {
    if (tag.value.length !== 4) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet REAL 不是 4 字节" })
    if (requestedBytes === 4) return tag.value.slice()
    if (requestedBytes === 8) {
      const value = new DataView(tag.value.buffer, tag.value.byteOffset, 4).getFloat32(0, false)
      return encodeFloat64(value)
    }
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `BACnet REAL 不能填满 ${requestedBytes} 字节请求` })
  }
  if (tag.tag === 5) {
    if (tag.value.length !== 8) throw new PlcError({ code: "PROTOCOL_ERROR", message: "BACnet DOUBLE 不是 8 字节" })
    if (requestedBytes === 8) return tag.value.slice()
    if (requestedBytes === 4) {
      const value = new DataView(tag.value.buffer, tag.value.byteOffset, 8).getFloat64(0, false)
      const out = new Uint8Array(4)
      new DataView(out.buffer).setFloat32(0, value, false)
      return out
    }
    throw new PlcError({ code: "PROTOCOL_ERROR", message: `BACnet DOUBLE 不能填满 ${requestedBytes} 字节请求` })
  }
  if (tag.tag === 2 || tag.tag === 3 || tag.tag === 9) {
    const value = bigEndianBigInt(tag.value, tag.tag === 3)
    return encodeBigIntWidth(value, requestedBytes)
  }
  if (tag.tag === 7) {
    const body = tag.value.length > 0 ? tag.value.subarray(1) : tag.value
    const out = new Uint8Array(requestedBytes)
    out.set(body.subarray(0, requestedBytes))
    return out
  }
  throw new PlcError({ code: "PROTOCOL_ERROR", message: `不支持的 BACnet 应用标签：${tag.tag}` })
}

