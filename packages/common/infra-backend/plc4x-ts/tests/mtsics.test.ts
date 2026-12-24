import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import { parseMtsicsAddress } from "../backend/drivers/mtsics/address.ts"
import { convertPlc4xAddress } from "../shared/plc4x-address.ts"
import { normalizeProtocolName } from "../shared/uri.ts"
import { bytesToAscii } from "../backend/frame.ts"
import { FakeTransport } from "./fake-transport.ts"

function connection(
  transport: FakeTransport,
  address: string,
  dataType: "float" | "bool" | "string",
  access: "read" | "readwrite" = "read",
) {
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === "mtsics")
  if (driver === undefined) throw new Error("缺少 mtsics 驱动")
  return new PlcConnectionImpl({
    id: "w",
    driver,
    transport,
    uri: "mtsics://fake:1701",
    reconnect: false,
    tags: [{ id: "t", address, dataType, access, ...(dataType === "string" ? { length: 16 } : {}) }],
  })
}

describe("MT-SICS 地址与换算", () => {
  test("ProtoForge 名称 toledo 归一到 mtsics", () => {
    expect(normalizeProtocolName("toledo")).toBe("mtsics")
    expect(parseMtsicsAddress("net_weight").area).toBe("net")
    expect(parseMtsicsAddress("stable_flag").area).toBe("stable")
  })

  test("数值点、状态点和命令点各有明确类型约束", () => {
    expect(convertPlc4xAddress("net", "mtsics")).toEqual({
      address: "net",
      dataType: "float",
      length: 1,
    })
    expect(convertPlc4xAddress("stable:BOOL", "mtsics")).toEqual({
      address: "stable",
      dataType: "bool",
      length: 1,
    })
    expect(convertPlc4xAddress("tare:FLOAT32", "mtsics", "write").dataType).toBe("float")
    expect(convertPlc4xAddress("zero:BOOL", "mtsics", "write").dataType).toBe("bool")
    expect(() => convertPlc4xAddress("stable:FLOAT32", "mtsics")).toThrow(/只能是 BOOL/u)
    expect(() => convertPlc4xAddress("net:INT32", "mtsics")).toThrow(/FLOAT32 \/ FLOAT64/u)
    expect(() => convertPlc4xAddress("identify:FLOAT32", "mtsics")).toThrow(/只能是 STRING/u)
    expect(() => convertPlc4xAddress("net", "mtsics", "write")).toThrow(/只读/u)
    expect(() => convertPlc4xAddress("tare", "mtsics", "read")).toThrow(/不能读取/u)
  })
})

describe("MT-SICS 会话（ProtoForge SICS 行为）", () => {
  test("读净重：SI 响应解析为 FLOAT32", async () => {
    const transport = new FakeTransport(() => new TextEncoder().encode("SI S     12.345 kg\r\n"))
    const conn = connection(transport, "net", "float")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBeCloseTo(12.345)
    expect(bytesToAscii(transport.sent[0]!.frame)).toBe("SI\r\n")
    await conn.close()
  })

  test("动态状态与稳定状态映射为 BOOL", async () => {
    const transport = new FakeTransport(() => new TextEncoder().encode("SI D     12.345 kg\r\n"))
    const conn = connection(transport, "stable", "bool")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(false)
    await conn.close()
  })

  test("写皮重发送 TAR 数值，写清零/清皮发送 SICS 命令", async () => {
    const tareTransport = new FakeTransport(() => new TextEncoder().encode("TAR A\r\n"))
    const tare = connection(tareTransport, "tare", "float", "readwrite")
    await tare.connect()
    const tareResult = await tare.write("t", 2.5)
    expect(tareResult.quality).toBe("good")
    expect(bytesToAscii(tareTransport.sent[0]!.frame)).toBe("TAR 2.5\r\n")
    await tare.close()

    const zeroTransport = new FakeTransport(() => new TextEncoder().encode("Z A\r\n"))
    const zero = connection(zeroTransport, "zero", "bool", "readwrite")
    await zero.connect()
    expect((await zero.write("t", true)).quality).toBe("good")
    expect(bytesToAscii(zeroTransport.sent[0]!.frame)).toBe("Z\r\n")
    await zero.close()
  })

  test("I0 标识响应作为 STRING 返回", async () => {
    const transport = new FakeTransport(() =>
      new TextEncoder().encode('I0 A "ProtoForge"\r\n'),
    )
    const conn = connection(transport, "identify", "string")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe("ProtoForge")
    await conn.close()
  })

  test("ES 响应转成 bad 样本", async () => {
    const transport = new FakeTransport(() => new TextEncoder().encode("ES\r\n"))
    const conn = connection(transport, "net", "float")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    await conn.close()
  })
})

