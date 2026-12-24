import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import { parseAbAddress } from "../backend/drivers/ab/address.ts"
import { convertPlc4xAddress } from "../shared/plc4x-address.ts"
import { FakeTransport, toHex } from "./fake-transport.ts"

function le16(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff]
}

function le32(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]
}

function eip(
  command: number,
  session: number,
  context: Uint8Array,
  payload: readonly number[],
): Uint8Array {
  return Uint8Array.of(
    ...le16(command),
    ...le16(payload.length),
    ...le32(session),
    0,
    0,
    0,
    0,
    ...context,
    0,
    0,
    0,
    0,
    ...payload,
  )
}

function rrResponse(request: Uint8Array, cip: readonly number[]): Uint8Array {
  const payload = [
    0,
    0,
    0,
    0,
    0,
    0,
    ...le16(2),
    0,
    0,
    0,
    0,
    0xb2,
    0,
    ...le16(cip.length),
    ...cip,
  ]
  return eip(0x006f, request[4]! | (request[5]! << 8) | (request[6]! << 16) | (request[7]! << 24), request.slice(12, 20), payload)
}

function connection(
  transport: FakeTransport,
  address: string,
  dataType: "int32" | "float" | "bool",
  access: "read" | "readwrite" = "read",
) {
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === "ab-eth")
  if (driver === undefined) throw new Error("缺少 ab-eth 驱动")
  return new PlcConnectionImpl({
    id: "a",
    driver,
    transport,
    uri: "ab-eth://fake:44818",
    reconnect: false,
    tags: [{ id: "t", address, dataType, access }],
  })
}

describe("EtherNet/IP 地址与类型", () => {
  test("tag 名保留 Program:Main 这类冒号，仅末尾已知类型视为后缀", () => {
    expect(parseAbAddress("Tag1:FLOAT32").options).toMatchObject({ tag: "Tag1", cipType: 0xca })
    expect(parseAbAddress("Program:Main.CpuLoad").options).toMatchObject({
      tag: "Program:Main.CpuLoad",
    })
  })

  test("平台地址换算保留可写类型后缀", () => {
    expect(convertPlc4xAddress("Tag1", "ab-eth")).toEqual({
      address: "Tag1",
      dataType: "int32",
      length: 1,
    })
    expect(convertPlc4xAddress("Tag1:FLOAT32", "ab-eth")).toEqual({
      address: "Tag1:REAL",
      dataType: "float",
      length: 1,
    })
  })
})

describe("EtherNet/IP 会话（ProtoForge AB 线级向量）", () => {
  test("RegisterSession 后 SendRRData Read Tag 读出 DINT", async () => {
    const transport = new FakeTransport((request) => {
      const command = request[0]! | (request[1]! << 8)
      if (command === 0x0065) {
        return eip(
          0x0065,
          0x12345678,
          request.slice(12, 20),
          [1, 0, 0, 0],
        )
      }
      return rrResponse(request, [0xcc, 0, 0, 0, 0xc4, 0, ...le32(42)])
    })
    const conn = connection(transport, "Tag1", "int32")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(42)

    expect(toHex(transport.sent[0]!.frame)).toBe(
      "65000400000000000000000001000000000000000000000001000000",
    )
    expect(toHex(transport.sent[1]!.frame)).toBe(
      "6f001a007856341200000000020000000000000000000000000000000000020000000000b2000a004c039104546167310100",
    )
    await conn.close()
  })

  test("Write Tag 携带 CIP 类型码、元素数与 little-endian 数据", async () => {
    const transport = new FakeTransport((request) => {
      const command = request[0]! | (request[1]! << 8)
      if (command === 0x0065) return eip(0x0065, 7, request.slice(12, 20), [1, 0, 0, 0])
      return rrResponse(request, [0xcd, 0, 0, 0])
    })
    const conn = connection(transport, "Tag1:INT32", "int32", "readwrite")
    await conn.connect()
    const sample = await conn.write("t", 42)
    expect(sample.quality).toBe("good")
    const request = transport.sent[1]!.frame
    // CIP 从 EIP 头 24 + Interface/Timeout/Items 16 后开始。
    expect(toHex(request.subarray(40))).toBe(
      "4d03910454616731c40001002a000000",
    )
    await conn.close()
  })

  test("显式 FLOAT32 后缀写入时使用 CIP REAL 类型码", async () => {
    const transport = new FakeTransport((request) => {
      const command = request[0]! | (request[1]! << 8)
      if (command === 0x0065) return eip(0x0065, 8, request.slice(12, 20), [1, 0, 0, 0])
      return rrResponse(request, [0xcd, 0, 0, 0])
    })
    const conn = connection(transport, "Temperature:FLOAT32", "float", "readwrite")
    await conn.connect()
    const sample = await conn.write("t", 42.5)
    expect(sample.quality).toBe("good")
    const cip = transport.sent[1]!.frame.subarray(40)
    expect(toHex(cip)).toEndWith(`ca000100${toHex(Uint8Array.of(0, 0, 0x2a, 0x42))}`)
    await conn.close()
  })

  test("带冒号和控制结构成员的 tag 路径仍能读 BOOL", async () => {
    const transport = new FakeTransport((request) => {
      const command = request[0]! | (request[1]! << 8)
      if (command === 0x0065) return eip(0x0065, 9, request.slice(12, 20), [1, 0, 0, 0])
      return rrResponse(request, [0xcc, 0, 0, 0, 0xc1, 0, 1])
    })
    const conn = connection(transport, "Program:Main.Run:BOOL", "bool")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(true)
    await conn.close()
  })

  test("CIP 非零 GeneralStatus 转成 DEVICE_ERROR", async () => {
    const transport = new FakeTransport((request) => {
      const command = request[0]! | (request[1]! << 8)
      if (command === 0x0065) return eip(0x0065, 11, request.slice(12, 20), [1, 0, 0, 0])
      return rrResponse(request, [0xcc, 0, 0x04, 0])
    })
    const conn = connection(transport, "Missing", "int32")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    await conn.close()
  })
})

