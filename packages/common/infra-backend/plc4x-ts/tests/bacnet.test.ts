import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import {
  encodeBacnetReadProperty,
  encodeBacnetWriteProperty,
} from "../backend/drivers/bacnet/framing.ts"
import { parseBacnetAddress } from "../backend/drivers/bacnet/address.ts"
import { convertPlc4xAddress } from "../shared/plc4x-address.ts"
import { FakeTransport, hex, toHex } from "./fake-transport.ts"

function frame(apdu: readonly number[]): Uint8Array {
  const length = 6 + apdu.length
  return Uint8Array.of(0x81, 0x0a, (length >>> 8) & 0xff, length & 0xff, 0x01, 0x00, ...apdu)
}

function complexAck(invokeId: number, appValue: readonly number[]): Uint8Array {
  return frame([
    0x30,
    invokeId,
    0x0c,
    0x0c,
    0x00,
    0x40,
    0x00,
    0x01,
    0x19,
    0x55,
    0x3e,
    ...appValue,
    0x3f,
  ])
}

function connection(
  transport: FakeTransport,
  address: string,
  dataType: "float" | "bool" | "uint16",
  access: "read" | "readwrite" = "read",
) {
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === "bacnet")
  if (driver === undefined) throw new Error("缺少 bacnet 驱动")
  return new PlcConnectionImpl({
    id: "b",
    driver,
    transport,
    uri: "bacnet://fake:47808",
    reconnect: false,
    tags: [{ id: "t", address, dataType, access }],
  })
}

describe("BACnet 地址与换算", () => {
  test("对象类型、实例与属性支持目录写法及数字 ID", () => {
    const parsed = parseBacnetAddress("analog-input:1/present-value")
    expect(parsed.area).toBe("analog-input")
    expect(parsed.offset).toBe(1)
    expect(parsed.options).toMatchObject({ objectType: 0, propertyId: 85 })
    expect(parseBacnetAddress("0:1:85").options).toMatchObject({ objectType: 0, propertyId: 85 })
    expect(parseBacnetAddress("analogOutput,1,presentValue").options).toMatchObject({
      objectType: 1,
      propertyId: 85,
    })
    expect(parseBacnetAddress("binary-output:4/pv").options).toMatchObject({ objectType: 4 })
  })

  test("平台地址按对象类型给默认类型，写输入对象直接拒绝", () => {
    expect(convertPlc4xAddress("analog-input:1/present-value", "bacnet")).toEqual({
      address: "analog-input:1/present-value",
      dataType: "float",
      length: 1,
    })
    expect(convertPlc4xAddress("binary-output:2/present-value", "bacnet").dataType).toBe("bool")
    expect(() => convertPlc4xAddress("binary-input:2/present-value", "bacnet", "write")).toThrow(
      /只读|不能写入/u,
    )
    expect(() => convertPlc4xAddress("analog-input:1/present-value:BOOL", "bacnet")).toThrow(
      /不能是 BOOL/u,
    )
    expect(() => convertPlc4xAddress("analog-input:1/present-value:INT16", "bacnet")).toThrow(
      /FLOAT32 \/ FLOAT64/u,
    )
    expect(() => convertPlc4xAddress("analog-input:1/object-name", "bacnet")).toThrow(
      /只支持 present-value/u,
    )
  })
})

describe("BACnet 线级向量（ProtoForge golden）", () => {
  test("ReadProperty 请求与 ComplexACK 浮点值", async () => {
    const expected = hex(
      "810a001101000005000c0c004000011955",
    )
    expect(
      toHex(
        encodeBacnetReadProperty({
          objectType: 1,
          instance: 1,
          propertyId: 85,
          invokeId: 0,
        }),
      ),
    ).toBe(toHex(expected))

    const transport = new FakeTransport((request) =>
      complexAck(request[8] ?? 0, [0x44, 0x41, 0xbc, 0x00, 0x00]),
    )
    const conn = connection(transport, "analog-output:1/present-value", "float")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBeCloseTo(23.5)
    expect(toHex(transport.sent[0]!.frame)).toBe(toHex(expected))
    await conn.close()
  })

  test("WriteProperty 请求与 SimpleACK 回写", async () => {
    const expected = hex(
      "810a001801000005000f0c0040000119552e4441a800002f",
    )
    expect(
      toHex(
        encodeBacnetWriteProperty({
          objectType: 1,
          instance: 1,
          propertyId: 85,
          invokeId: 0,
          bit: false,
          payload: hex("41a80000"),
        }),
      ),
    ).toBe(toHex(expected))

    const transport = new FakeTransport((request) => frame([0x20, request[8] ?? 0, 0x0f]))
    const conn = connection(transport, "analog-output:1/present-value", "float", "readwrite")
    await conn.connect()
    const sample = await conn.write("t", 21)
    expect(sample.quality).toBe("good")
    expect(toHex(transport.sent[0]!.frame)).toBe(toHex(expected))
    await conn.close()
  })

  test("ProtoForge 二进制对象返回 ENUMERATED 0/1，连接层归一为 BOOL", async () => {
    const transport = new FakeTransport((request) =>
      complexAck(request[8] ?? 0, [0x91, 0x01]),
    )
    const conn = connection(transport, "binary-output:1/present-value", "bool")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(true)
    await conn.close()
  })

  test("BACnet Error PDU 转成 DEVICE_ERROR", async () => {
    const transport = new FakeTransport((request) =>
      frame([0x50, request[8] ?? 0, 0x0c, 0x91, 1, 0x91, 31]),
    )
    const conn = connection(transport, "analog-input:9/present-value", "float")
    await conn.connect()
    const sample = await conn.read("t")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    await conn.close()
  })
})

