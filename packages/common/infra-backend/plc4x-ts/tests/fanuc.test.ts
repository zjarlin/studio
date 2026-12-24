import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import { parseFanucAddress } from "../backend/drivers/fanuc/address.ts"
import { convertPlc4xAddress } from "../shared/plc4x-address.ts"
import { FakeTransport, toHex } from "./fake-transport.ts"

function le16(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff]
}

function le32(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]
}

function dbp(code: number, data: readonly number[]): Uint8Array {
  const payload = [
    0,
    0,
    ...le16(4 + data.length),
    ...le16(code),
    ...le16(data.length),
    ...data,
  ]
  return Uint8Array.of(0x44, 0x42, 0x50, 0x00, ...le32(payload.length), ...payload)
}

function connection(
  transport: FakeTransport,
  address: string,
  dataType: "uint16" | "int16" | "int32" | "string",
  length = 1,
) {
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === "fanuc")
  if (driver === undefined) throw new Error("缺少 fanuc 驱动")
  return new PlcConnectionImpl({
    id: "f",
    driver,
    transport,
    uri: "fanuc://fake:8193",
    reconnect: false,
    tags: [{ id: "t", address, dataType, length }],
  })
}

describe("FANUC 地址与换算", () => {
  test("字段、轴号与类型后缀都可解析", () => {
    expect(parseFanucAddress("status").area).toBe("status")
    expect(parseFanucAddress("absolute.2").offset).toBe(2)
    expect(parseFanucAddress("program_name").area).toBe("program-name")
    expect(() => parseFanucAddress("status.0")).toThrow(/没有轴号/u)
  })

  test("平台换算按字段给默认类型并拒绝写操作", () => {
    expect(convertPlc4xAddress("status:UINT16", "fanuc")).toEqual({
      address: "status",
      dataType: "uint16",
      length: 1,
    })
    expect(convertPlc4xAddress("absolute.1:INT32", "fanuc")).toEqual({
      address: "absolute-position.1",
      dataType: "int32",
      length: 1,
    })
    expect(convertPlc4xAddress("program-name:STRING(16)", "fanuc")).toEqual({
      address: "program-name",
      dataType: "string",
      length: 16,
    })
    expect(() => convertPlc4xAddress("status", "fanuc", "write")).toThrow(/只支持读取/u)
    expect(() => convertPlc4xAddress("status:INT32", "fanuc")).toThrow(/必须是 UINT16/u)
  })
})

describe("FANUC DBP 会话（ProtoForge 兼容）", () => {
  test("建链发送 DBP connect 0x0016", async () => {
    const transport = new FakeTransport(() => dbp(0, []))
    const conn = connection(transport, "status", "uint16")
    await conn.connect()
    expect(toHex(transport.sent[0]!.frame)).toBe("44425000080000000000040016000000")
    await conn.close()
  })

  test("读 CNC 状态并把状态码保留为 UINT16", async () => {
    const transport = new FakeTransport(() => dbp(0, [4, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]))
    const conn = connection(transport, "status", "uint16")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(4)
    expect(toHex(transport.sent[1]!.frame.subarray(12, 16))).toBe("98000000")
    await conn.close()
  })

  test("坐标读取把位置类型和轴号放进请求体", async () => {
    const transport = new FakeTransport((request) => {
      if ((request[12]! | (request[13]! << 8)) === 0x0016) return dbp(0, [])
      return dbp(0, le32(12345))
    })
    const conn = connection(transport, "absolute-position.2", "int32")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(12345)
    expect(toHex(transport.sent[1]!.frame.subarray(12, 20))).toBe("a200040000000200")
    await conn.close()
  })

  test("程序名按 STRING 返回，NUL 尾由连接层裁掉", async () => {
    const transport = new FakeTransport((request) => {
      if ((request[12]! | (request[13]! << 8)) === 0x0016) return dbp(0, [])
      return dbp(0, Array.from(new TextEncoder().encode("O1234")))
    })
    const conn = connection(transport, "program-name", "string", 16)
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe("O1234")
    await conn.close()
  })

  test("DBP 非零返回码转成 DEVICE_ERROR", async () => {
    const transport = new FakeTransport((request) => {
      if ((request[12]! | (request[13]! << 8)) === 0x0016) return dbp(0, [])
      return dbp(1, [])
    })
    const conn = connection(transport, "status", "uint16")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    await conn.close()
  })
})

