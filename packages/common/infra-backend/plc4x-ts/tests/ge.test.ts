import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { geDrivers, parseGeAddress } from "../backend/drivers/ge.ts"
import { PlcError } from "../shared/errors.ts"
import type { PlcTag } from "../shared/tag.ts"
import { FakeTransport, hex, toHex } from "./fake-transport.ts"

/** 造一个 56 字节 GE 响应头：类型 3、消息号回显、状态码 0。 */
function geResponse(options: {
  id: number
  responseType: number
  data?: Uint8Array
  status?: number
}): Uint8Array {
  const data = options.data ?? new Uint8Array(0)
  const out = new Uint8Array(56 + data.length)
  out[0] = 3
  out[2] = options.id & 0xff
  out[3] = (options.id >>> 8) & 0xff
  out[4] = data.length & 0xff
  out[5] = (data.length >>> 8) & 0xff
  out[31] = options.responseType
  const status = options.status ?? 0
  out[42] = status & 0xff
  out[43] = (status >>> 8) & 0xff
  out.set(data, 56)
  return out
}

/** 握手帧是 56 字节全 0；这里只回一个合法的空确认。 */
function handshake(): Uint8Array {
  const out = new Uint8Array(56)
  out[0] = 3
  return out
}

function connection(options: {
  tags: PlcTag[]
  data?: Uint8Array
  responseType?: number
  status?: number
}) {
  const transport = new FakeTransport((frame) => {
    const id = (frame[2] ?? 0) | ((frame[3] ?? 0) << 8)
    // 全 0 的 56 字节 = 建链握手。
    if (frame.length === 56 && frame.every((byte) => byte === 0)) return handshake()
    return geResponse({
      id,
      responseType: options.responseType ?? 0x94,
      ...(options.data === undefined ? {} : { data: options.data }),
      ...(options.status === undefined ? {} : { status: options.status }),
    })
  })
  const conn = new PlcConnectionImpl({
    id: "ge",
    driver: geDrivers[0]!,
    transport,
    reconnect: false,
    tags: options.tags,
  })
  return { conn, transport }
}

describe("GE 地址解析", () => {
  test("寄存器区 1 起 → 报文 0 起", () => {
    const r1 = parseGeAddress("R1")
    expect(r1.area).toBe("R")
    expect(r1.offset).toBe(0)
    expect(r1.zeroBased).toBe(true)
    expect(r1.options?.plcNumber).toBe(1)

    expect(parseGeAddress("AI5").offset).toBe(4)
    expect(parseGeAddress("AQ2").area).toBe("AQ")
  })

  test("位区与特殊区都认", () => {
    expect(parseGeAddress("I1").area).toBe("I")
    expect(parseGeAddress("Q10").area).toBe("Q")
    expect(parseGeAddress("M3").area).toBe("M")
    expect(parseGeAddress("SA1").area).toBe("SA")
    expect(parseGeAddress("SC7").area).toBe("SC")
    // 小写也要能用：现场点表大小写混写很常见。
    expect(parseGeAddress("r10").area).toBe("R")
  })

  test("非法地址抛 INVALID_ADDRESS", () => {
    for (const raw of ["ZZ1", "R0", "R65537", "R", "1R"]) {
      expect(() => parseGeAddress(raw)).toThrow(PlcError)
    }
  })
})

describe("GE SRTP 读写", () => {
  test("读字：报文头与数据码逐字节正确", async () => {
    const { conn, transport } = connection({
      tags: [{ id: "v", address: "R1", dataType: "uint16" }],
      // GE 默认 DCBA（线上小端）：要让值等于 0x1234，线上必须是 34 12。
      data: hex("34 12"),
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x1234)

    // 握手帧 + 真实读请求。
    const request = transport.sent[1]!.frame
    expect(request).toHaveLength(56)
    expect(request[0]).toBe(2)
    expect(request[30]).toBe(6)
    expect(request[31]).toBe(0xc0)
    expect(request[42]).toBe(4)
    expect(request[43]).toBe(8) // R 区字码
    expect(toHex(request.subarray(44, 48))).toBe("00000100") // 地址 0、长度 1 字（小端）
  })

  test("读位：数据码换位表，返回每字节一位", async () => {
    const { conn, transport } = connection({
      tags: [{ id: "b", address: "I1", dataType: "bool", length: 3 }],
      data: hex("05"),
    })
    const sample = await conn.read("b")
    expect(sample.value).toEqual([true, false, true])
    const request = transport.sent[1]!.frame
    expect(request[43]).toBe(70) // I 区位码
    expect(toHex(request.subarray(44, 48))).toBe("00000300") // 地址 0、3 位
  })

  test("R 区不支持位读", async () => {
    const { conn } = connection({
      tags: [{ id: "b", address: "R1", dataType: "bool" }],
      data: hex("01"),
    })
    const sample = await conn.read("b")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("UNSUPPORTED_ADDRESS")
  })

  test("写字：写帧头 + 数据", async () => {
    const { conn, transport } = connection({
      tags: [{ id: "w", address: "R1", dataType: "uint16", access: "readwrite" }],
      responseType: 0x54,
    })
    const sample = await conn.write("w", 0x1234)
    expect(sample.quality).toBe("good")
    const request = transport.sent[1]!.frame
    expect(request[0]).toBe(2)
    expect(request[30]).toBe(9)
    expect(request[31]).toBe(0x80)
    expect(request[42]).toBe(2)
    expect(request[51]).toBe(8)
    expect(toHex(request.subarray(52, 56))).toBe("00000100")
    expect(toHex(request.subarray(56))).toBe("3412") // DCBA：线上小端
  })

  test("写位：payload 每字节一位，线上每字节 8 位", async () => {
    const { conn, transport } = connection({
      tags: [{ id: "b", address: "I1", dataType: "bool", length: 8, access: "readwrite" }],
      responseType: 0x54,
    })
    await conn.write("b", [true, false, true, false, false, false, false, true])
    const request = transport.sent[1]!.frame
    expect(request[51]).toBe(70)
    expect(request[54]).toBe(8) // 位个数
    expect(toHex(request.subarray(56))).toBe("85")
  })

  test("状态码非 0 变成 DEVICE_ERROR", async () => {
    const { conn } = connection({
      tags: [{ id: "v", address: "R1", dataType: "uint16" }],
      data: new Uint8Array(2),
      status: 5,
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    expect(sample.error?.message).toContain("5")
  })

  test("响应类型非法变成 PROTOCOL_ERROR", async () => {
    const { conn } = connection({
      tags: [{ id: "v", address: "R1", dataType: "uint16" }],
      data: hex("12 34"),
      responseType: 0x12,
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("PROTOCOL_ERROR")
  })

  test("消息号不匹配被丢弃", async () => {
    const transport = new FakeTransport((frame) => {
      if (frame.length === 56 && frame.every((byte) => byte === 0)) return handshake()
      return geResponse({ id: 0x7fff, responseType: 0x94, data: hex("12 34") })
    })
    const conn = new PlcConnectionImpl({
      id: "ge",
      driver: geDrivers[0]!,
      transport,
      reconnect: false,
      tags: [{ id: "v", address: "R1", dataType: "uint16" }],
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("PROTOCOL_ERROR")
  })

  test("截断响应（不足 56 字节）不产生 NaN", async () => {
    const transport = new FakeTransport((frame) => {
      if (frame.length === 56 && frame.every((byte) => byte === 0)) return handshake()
      return hex("03 00 00")
    })
    const conn = new PlcConnectionImpl({
      id: "ge",
      driver: geDrivers[0]!,
      transport,
      reconnect: false,
      tags: [{ id: "v", address: "R1", dataType: "uint16" }],
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.value).toBeUndefined()
  })
})
