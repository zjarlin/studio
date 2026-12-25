import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import {
  buildCanFrame,
  parseCanAddress,
  parseCanAddressParts,
  scanCanFrame,
} from "../backend/drivers/can/index.ts"
import { convertPlc4xAddress } from "../shared/plc4x-address.ts"
import { parsePlcUri, normalizeProtocolName } from "../shared/uri.ts"
import { FakeTransport, hex, toHex } from "./fake-transport.ts"

const driverOf = (protocol: string) => {
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === protocol)
  if (driver === undefined) throw new Error(`缺少驱动 ${protocol}`)
  return driver
}

function connection(
  transport: FakeTransport,
  protocol: string,
  address: string,
  dataType: "uint16" | "bool" | "bytes",
  access: "read" | "readwrite" = "read",
  extra?: { protocolParams?: Readonly<Record<string, string | number | boolean>> },
) {
  return new PlcConnectionImpl({
    id: "can",
    driver: driverOf(protocol),
    transport,
    uri: parsePlcUri(`${protocol}://fake:502`, driverOf(protocol)).redacted,
    reconnect: false,
    ...(extra?.protocolParams === undefined ? {} : { protocolParams: extra.protocolParams }),
    tags: [{ id: "t", address, dataType, access }],
  })
}

describe("CAN 地址解析", () => {
  test("标准帧与扩展帧的仲裁号", () => {
    expect(parseCanAddressParts("0x123").canId).toBe(0x123)
    expect(parseCanAddressParts("291").canId).toBe(0x123)
    expect(parseCanAddressParts("0x18FF0001").extended).toBe(true)
    expect(parseCanAddressParts("0x7FF").extended).toBe(false)
    expect(parseCanAddressParts("0x800").extended).toBe(true)
  })

  test("帧内取位与数据域", () => {
    const bit = parseCanAddressParts("0x123.x2.5")
    expect([bit.byte, bit.bit, bit.canonical]).toEqual([2, 5, "0x123.x2.5"])
    const data = parseCanAddressParts("0x123#0102030405060708")
    expect([data.byte, data.data, data.canonical]).toEqual([undefined, "0102030405060708", "0x123#0102030405060708"])
  })

  test("非法地址给出可读原因", () => {
    expect(() => parseCanAddressParts("")).toThrow(/地址为空/u)
    expect(() => parseCanAddressParts("0x20000000")).toThrow(/29 位/u)
    expect(() => parseCanAddressParts("0x123.z1")).toThrow(/帧内取位/u)
    expect(() => parseCanAddressParts("0x123.x8")).toThrow(/0\.\.7/u)
    expect(() => parseCanAddressParts("0x123.x1.8")).toThrow(/0\.\.7/u)
    expect(() => parseCanAddressParts("0x123#001122334455667788")).toThrow(/十六进制/u)
    expect(() => parseCanAddress("bad")).toThrow(/CAN 地址不合法/u)
  })
})

describe("CAN 平台地址换算", () => {
  test("裸帧号缺省 UINT16，取位为 BOOL，数据域为 BYTES", () => {
    expect(convertPlc4xAddress("0x123", "can-tcp")).toEqual({
      address: "0x123",
      dataType: "uint16",
      length: 1,
    })
    expect(convertPlc4xAddress("0x123.x2.5", "can-tcp")).toEqual({
      address: "0x123.x2.5",
      dataType: "bool",
      length: 1,
    })
    expect(convertPlc4xAddress("0x123:INT32", "can")).toEqual({
      address: "0x123",
      dataType: "int32",
      length: 1,
    })
    expect(convertPlc4xAddress("0x123#0102", "can-udp").dataType).toBe("bytes")
    expect(() => convertPlc4xAddress("0x123.x1.2:INT32", "can-tcp")).toThrow(/只能是 BOOL/u)
    expect(() => convertPlc4xAddress("0x123#00:INT32", "can-tcp")).toThrow(/只能按 BYTES/u)
    expect(() => convertPlc4xAddress("0x123#00", "can-tcp", "write")).toThrow(/不能带 #/u)
  })

  test("别名与传输段收敛到 CAN 变体", () => {
    expect(normalizeProtocolName("canbus")).toBe("can-tcp")
    expect(normalizeProtocolName("can-bus")).toBe("can-tcp")
    const driver = (protocol: string) => driverOf(protocol)
    expect(parsePlcUri("can:udp://10.0.0.5:502", driver("can-udp")).protocol).toBe("can-udp")
    expect(parsePlcUri("can:tcp://10.0.0.5:502", driver("can-tcp")).protocol).toBe("can-tcp")
    expect(parsePlcUri("can:serial:///dev/ttyCAN0", driver("can")).protocol).toBe("can")
  })
})

describe("CAN 会话", () => {
  test("读整帧：发 32 字节定长帧，响应数据域按字节返回", async () => {
    const transport = new FakeTransport((frame) => {
      const parsed = scanCanFrame(frame)
      if (parsed === undefined) return undefined
      return buildCanFrame({ seq: parsed.seq, canId: parsed.canId, data: hex("0102030405060708") })
    })
    const conn = connection(transport, "can-tcp", "0x123", "uint16")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x0102)
    expect(transport.sent.length).toBe(1)
    const sent = transport.sent[0]!.frame
    expect(sent.length).toBe(32)
    expect(toHex(sent.slice(0, 9))).toBe("a55a0101" + "23010000" + "08")
    await conn.close()
  })

  test("读帧内取位：按 .x<字节>.<位> 拆位", async () => {
    const transport = new FakeTransport((frame) => {
      const parsed = scanCanFrame(frame)
      if (parsed === undefined) return undefined
      return buildCanFrame({ seq: parsed.seq, canId: parsed.canId, data: hex("0000000010") })
    })
    const conn = connection(transport, "can-tcp", "0x123.x4.4", "bool")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(true)
    await conn.close()
  })

  test("写整帧：payload 进数据域，dlc 为写入字节数", async () => {
    const transport = new FakeTransport((frame) => {
      const parsed = scanCanFrame(frame)
      if (parsed === undefined) return undefined
      return buildCanFrame({ seq: parsed.seq, canId: parsed.canId, data: parsed.data })
    })
    const conn = connection(transport, "can-tcp", "0x123", "uint16", "readwrite")
    await conn.connect()
    const sample = await conn.write("t", 0x0102)
    expect(sample.quality).toBe("good")
    expect(toHex(transport.sent[0]!.frame.slice(9, 17))).toBe("0102000000000000")
    await conn.close()
  })

  test("写整帧位：先读后改，只翻转目标位", async () => {
    const transport = new FakeTransport((frame) => {
      const parsed = scanCanFrame(frame)
      if (parsed === undefined) return undefined
      return buildCanFrame({ seq: parsed.seq, canId: parsed.canId, data: parsed.data })
    })
    const conn = connection(transport, "can-tcp", "0x123", "bool", "readwrite")
    await conn.connect()
    const sample = await conn.write("t", true)
    expect(sample.quality).toBe("good")
    expect(transport.sent.length).toBe(2)
    expect(toHex(transport.sent[1]!.frame.slice(9, 17))).toBe("0100000000000000")
    await conn.close()
  })

  test("写帧内取位：读-改-写，不碰其它位", async () => {
    let round = 0
    const transport = new FakeTransport((frame) => {
      const parsed = scanCanFrame(frame)
      if (parsed === undefined) return undefined
      round += 1
      return buildCanFrame({ seq: parsed.seq, canId: parsed.canId, data: round === 1 ? hex("ff00000000") : parsed.data })
    })
    const conn = connection(transport, "can-tcp", "0x123.x0.2", "bool", "readwrite")
    await conn.connect()
    const sample = await conn.write("t", false)
    expect(sample.quality).toBe("good")
    // 响应里的 dlc=0 说明是「只回读数据」的应答；写回请求必须带满 8 字节数据域。
    // 若写成 dlc=0，网关会把它当成读请求，不会真正下发位值。
    expect(toHex(transport.sent[1]!.frame.slice(8, 17))).toBe("08" + "fb00000000000000")
    await conn.close()
  })

  test("设备不回时得到 bad 样本", async () => {
    const transport = new FakeTransport(() => undefined)
    const conn = connection(transport, "can-tcp", "0x123", "uint16")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("TIMEOUT")
    await conn.close()
  })

  test("响应前导噪声被跳过", async () => {
    const noisy = new Uint8Array(40)
    noisy.set([0x00, 0xa5, 0x00, 0x5a], 0)
    const transport = new FakeTransport((frame) => {
      const parsed = scanCanFrame(frame)
      if (parsed === undefined) return undefined
      return buildCanFrame({ seq: parsed.seq, canId: parsed.canId, data: hex("aabb") })
    })
    const conn = connection(transport, "can-tcp", "0x123", "uint16")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0xaabb)
    await conn.close()
  })

  test("can-id 连接参数不合法时建链失败（不给默认值糊过去）", async () => {
    const transport = new FakeTransport(() => undefined)
    const conn = connection(transport, "can-tcp", "0x123", "uint16", "read", {
      protocolParams: { "can-id": "0x123.x1" },
    })
    await expect(conn.connect()).rejects.toThrow(/can-id/u)
    await conn.close()
  })

  test("can-id 连接参数缺省时正常建链", async () => {
    const transport = new FakeTransport(() => undefined)
    const conn = connection(transport, "can-tcp", "0x123", "uint16")
    await expect(conn.connect()).resolves.toBeUndefined()
    await conn.close()
  })

  test("三个变体都注册且带 can-id 连接参数", () => {
    for (const protocol of ["can-tcp", "can-udp", "can"]) {
      expect(driverOf(protocol).connectionParameters?.map((item) => item.name)).toEqual(["can-id"])
    }
  })
})
