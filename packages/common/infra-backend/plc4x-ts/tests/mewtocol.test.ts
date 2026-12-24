import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import {
  decodeMewtocolResponse,
  encodeMewtocolRequest,
  mewtocolBcc,
} from "../backend/drivers/mewtocol/framing.ts"
import { parseMewtocolAddress } from "../backend/drivers/mewtocol/address.ts"
import { convertPlc4xAddress } from "../shared/plc4x-address.ts"
import { asciiToBytes, bytesToAscii } from "../backend/frame.ts"
import { FakeTransport, toHex } from "./fake-transport.ts"

function connection(
  transport: FakeTransport,
  address: string,
  dataType: "uint16" | "int16" | "float" | "bool",
  length = 1,
  access: "read" | "readwrite" = "read",
) {
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === "mewtocol")
  if (driver === undefined) throw new Error("缺少 mewtocol 驱动")
  return new PlcConnectionImpl({
    id: "m",
    driver,
    transport,
    uri: "mewtocol://fake:2049?station=1",
    protocolParams: { station: 1 },
    reconnect: false,
    tags: [{ id: "t", address, dataType, length, access }],
  })
}

function response(body: string): Uint8Array {
  return asciiToBytes(`${body}${mewtocolBcc(body)}\r`)
}

describe("MEWTOCOL 地址与字节序", () => {
  test("字区、接点区与站号前缀", () => {
    expect(parseMewtocolAddress("DT100").area).toBe("DT")
    expect(parseMewtocolAddress("D10").area).toBe("DT")
    expect(parseMewtocolAddress("LD5").area).toBe("LD")
    expect(parseMewtocolAddress("FL0").area).toBe("FL")
    expect(parseMewtocolAddress("R7").area).toBe("R")
    expect(parseMewtocolAddress("s=2;Y10").station).toBe(2)
    expect(parseMewtocolAddress("L0").bit).toBeUndefined()
  })

  test("非法站号与区直接拒绝", () => {
    expect(() => parseMewtocolAddress("DT100000")).toThrow(/0\.\.99999/u)
    expect(() => parseMewtocolAddress("Y10000")).toThrow(/0\.\.9999/u)
    expect(() => parseMewtocolAddress("ZZ1")).toThrow(/不支持/u)
  })

  test("平台地址换算把接点限制为 BOOL，并继承字区默认类型", () => {
    expect(convertPlc4xAddress("DT100:FLOAT32", "mewtocol")).toEqual({
      address: "DT100",
      dataType: "float",
      length: 1,
    })
    expect(convertPlc4xAddress("R0:BOOL", "mewtocol")).toEqual({
      address: "R0",
      dataType: "bool",
      length: 1,
    })
    expect(convertPlc4xAddress("DT0[0..3]:INT16", "mewtocol")).toMatchObject({
      address: "DT0",
      length: 4,
    })
    expect(() => convertPlc4xAddress("R0:INT16", "mewtocol")).toThrow(/只能是 BOOL/u)
    expect(() => convertPlc4xAddress("DT0:BOOL", "mewtocol")).toThrow(/不能按 BOOL/u)
  })
})

describe("MEWTOCOL 帧编解码（ProtoForge 线级向量）", () => {
  test("BCC 覆盖包含 % 的整段，低位字先发", () => {
    expect(mewtocolBcc("%01#RDD0000000000")).toBe("55")
    expect(bytesToAscii(encodeMewtocolRequest(1, "RD", "D0000000000"))).toBe(
      "%01#RDD000000000055\r",
    )
    expect(bytesToAscii(encodeMewtocolRequest(1, "WD", "D0001000010" + "0C00"))).toBe(
      "%01#WDD00010000100C0023\r",
    )
  })

  test("成功响应回显两字符命令，错误响应只有两位错误码", () => {
    const ok = decodeMewtocolResponse(response("%01$RD3412"))
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.command).toBe("RD")
      expect(toHex(ok.data)).toBe("33343132")
    }
    const bad = decodeMewtocolResponse(response("%01!21"))
    expect(bad).toEqual({ ok: false, station: 1, errorCode: "21" })
  })
})

describe("MEWTOCOL 会话", () => {
  test("读 uint16：发出 RDD 帧并保留低字节在前", async () => {
    const transport = new FakeTransport(() => response("%01$RD3412"))
    const conn = connection(transport, "DT0", "uint16")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x1234)
    expect(bytesToAscii(transport.sent[0]!.frame)).toBe("%01#RDD000000000055\r")
    await conn.close()
  })

  test("读 float32：两字低字在前，按默认 DCBA 还原", async () => {
    const transport = new FakeTransport(() => response("%01$RD00002A42"))
    const conn = connection(transport, "DT20", "float")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBeCloseTo(42.5)
    await conn.close()
  })

  test("写 uint16：WD 的负载按低字节在前", async () => {
    const transport = new FakeTransport(() => response("%01$WD"))
    const conn = connection(transport, "DT10", "int16", 1, "readwrite")
    await conn.connect()
    const sample = await conn.write("t", -25)
    expect(sample.quality).toBe("good")
    expect(bytesToAscii(transport.sent[0]!.frame)).toBe("%01#WDD0001000010E7FF22\r")
    await conn.close()
  })

  test("写 float32：低字先发，字内仍是低字节先发", async () => {
    const transport = new FakeTransport(() => response("%01$WD"))
    const conn = connection(transport, "DT20", "float", 1, "readwrite")
    await conn.connect()
    const sample = await conn.write("t", 42.5)
    expect(sample.quality).toBe("good")
    const payload = "%01#WDD000200002100002A42"
    expect(bytesToAscii(transport.sent[0]!.frame)).toBe(
      `${payload}${mewtocolBcc(payload)}\r`,
    )
    await conn.close()
  })

  test("单个接点读写分别使用 RCS / WCS", async () => {
    const reads = new FakeTransport(() => response("%01$RC1"))
    const conn = connection(reads, "R0", "bool")
    await conn.connect()
    const read = await conn.read("t")
    expect(read.value).toBe(true)
    expect(bytesToAscii(reads.sent[0]!.frame)).toBe("%01#RCSR000017\r")
    await conn.close()

    const writes = new FakeTransport(() => response("%01$WC"))
    const writer = connection(writes, "Y0", "bool", 1, "readwrite")
    await writer.connect()
    await writer.write("t", true)
    expect(bytesToAscii(writes.sent[0]!.frame)).toBe("%01#WCSY0000128\r")
    await writer.close()
  })

  test("设备错误响应转成 bad 样本", async () => {
    const transport = new FakeTransport(() => response("%01!40"))
    const conn = connection(transport, "DT0", "uint16")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    await conn.close()
  })
})

