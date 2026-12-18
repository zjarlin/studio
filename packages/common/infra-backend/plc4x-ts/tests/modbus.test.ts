import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { createModbusDriver, parseModbusAddress } from "../backend/drivers/modbus/index.ts"
import { PlcError } from "../shared/errors.ts"
import type { PlcTag } from "../shared/tag.ts"
import { FakeTransport, hex, toHex } from "./fake-transport.ts"

/** 造一个能应答 Modbus TCP 的设备：按请求功能码回固定数据。 */
function modbusTcpDevice(state: {
  holding?: number[]
  input?: number[]
  coils?: boolean[]
  exception?: number
}) {
  return (frame: Uint8Array): Uint8Array => {
    const transactionId = frame.subarray(0, 2)
    const unit = frame[6] ?? 1
    const pdu = frame.subarray(7)
    const functionCode = pdu[0] ?? 0
    if (state.exception !== undefined) {
      return concat(
        transactionId,
        hex("0000"),
        hex("0003"),
        Uint8Array.of(unit, functionCode | 0x80, state.exception),
      )
    }
    if (functionCode === 3 || functionCode === 4) {
      const start = ((pdu[1] ?? 0) << 8) | (pdu[2] ?? 0)
      const count = ((pdu[3] ?? 0) << 8) | (pdu[4] ?? 0)
      const source = functionCode === 3 ? (state.holding ?? []) : (state.input ?? [])
      const body: number[] = []
      for (let index = 0; index < count; index += 1) {
        const value = source[start + index] ?? 0
        body.push((value >>> 8) & 0xff, value & 0xff)
      }
      const pduOut = Uint8Array.of(functionCode, body.length, ...body)
      return concat(
        transactionId,
        hex("0000"),
        be16(pduOut.length + 1),
        Uint8Array.of(unit),
        pduOut,
      )
    }
    if (functionCode === 1 || functionCode === 2) {
      const start = ((pdu[1] ?? 0) << 8) | (pdu[2] ?? 0)
      const count = ((pdu[3] ?? 0) << 8) | (pdu[4] ?? 0)
      const source = state.coils ?? []
      const packed = new Uint8Array(Math.ceil(count / 8))
      for (let index = 0; index < count; index += 1) {
        if (source[start + index] === true)
          packed[index >> 3] = (packed[index >> 3] ?? 0) | (1 << (index & 7))
      }
      const pduOut = Uint8Array.of(functionCode, packed.length, ...packed)
      return concat(
        transactionId,
        hex("0000"),
        be16(pduOut.length + 1),
        Uint8Array.of(unit),
        pduOut,
      )
    }
    // 写：原样回显前 5 个 PDU 字节（功能码 5/6/15/16 都是这个形状）。
    const echo = pdu.slice(0, functionCode === 15 || functionCode === 16 ? 5 : 5)
    return concat(transactionId, hex("0000"), be16(echo.length + 1), Uint8Array.of(unit), echo)
  }
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function be16(value: number): Uint8Array {
  return Uint8Array.of((value >>> 8) & 0xff, value & 0xff)
}

function connection(options: {
  tags?: PlcTag[]
  station?: number
  dataFormat?: "ABCD" | "BADC" | "CDAB" | "DCBA"
}) {
  const driver = createModbusDriver({
    protocol: "modbus-tcp",
    transportKind: "tcp",
    framing: "mbap",
  })
  const state = {
    holding: [0, 0, 0x1234, 0x8000, 0x0001, 0x0002, 0x0005],
    coils: [true, false, true],
  }
  const transport = new FakeTransport(modbusTcpDevice(state))
  const conn = new PlcConnectionImpl({
    id: "test",
    driver,
    transport,
    reconnect: false,
    ...(options.tags === undefined ? {} : { tags: options.tags }),
    ...(options.station === undefined ? {} : { station: options.station }),
    ...(options.dataFormat === undefined ? {} : { dataFormat: options.dataFormat }),
  })
  return { conn, transport, state }
}

describe("Modbus 地址解析", () => {
  test("手册写法：区由数字段决定，段内零基", () => {
    const holding = parseModbusAddress("40001")
    expect(holding.area).toBe("holding")
    expect(holding.offset).toBe(0)
    expect(holding.zeroBased).toBe(false)

    expect(parseModbusAddress("30005").area).toBe("input")
    expect(parseModbusAddress("30005").offset).toBe(4)
    expect(parseModbusAddress("10001").area).toBe("discrete")
    expect(parseModbusAddress("10001").offset).toBe(0)
  })

  test("显式区名写法：零基", () => {
    const address = parseModbusAddress("holding:7")
    expect(address.area).toBe("holding")
    expect(address.offset).toBe(7)
    expect(address.zeroBased).toBe(true)
    expect(parseModbusAddress("coil:3").area).toBe("coil")
    expect(parseModbusAddress("input:2").area).toBe("input")
  })

  test("前缀：站号、功能码、写码、字节序", () => {
    const address = parseModbusAddress("s=2;x=1;w=5;format=DCBA;40001.3")
    expect(address.station).toBe(2)
    expect(address.bit).toBe(3)
    expect(address.options?.functionCode).toBe(1)
    expect(address.options?.writeCode).toBe(5)
    expect(address.options?.format).toBe("DCBA")
    // x=1 表示线圈区：40001 不再按手册段解释，而是按功能码区 + 原值偏移。
    expect(address.area).toBe("coil")
  })

  test("非法地址抛 INVALID_ADDRESS", () => {
    expect(() => parseModbusAddress("abc")).toThrow(PlcError)
    expect(() => parseModbusAddress("40001.16")).toThrow(/位号/u)
    expect(() => parseModbusAddress("s=x;1")).toThrow(/需要整数/u)
    expect(() => parseModbusAddress("format=XX;1")).toThrow(/字节序/u)
    expect(() => parseModbusAddress("40001")).not.toThrow()
  })

  test("小数段越界拒绝", () => {
    expect(() => parseModbusAddress("40001.20")).toThrow(/0\.\.15/u)
  })
})

describe("Modbus TCP 读", () => {
  test("读保持寄存器 uint16（ABCD 大端）", async () => {
    const { conn } = connection({
      tags: [{ id: "v", address: "holding:2", dataType: "uint16", dataFormat: "ABCD" }],
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x1234)
    expect(sample.dataType).toBe("uint16")
    expect(sample.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/u)
  })

  test("int16 负数按有符号解", async () => {
    const { conn } = connection({
      tags: [{ id: "v", address: "holding:3", dataType: "int16", dataFormat: "ABCD" }],
    })
    expect((await conn.read("v")).value).toBe(-32768)
  })

  test("读线圈：每字节一位，返回布尔数组", async () => {
    const { conn } = connection({
      tags: [{ id: "c", address: "coil:0", dataType: "bool", length: 3 }],
    })
    const sample = await conn.read("c")
    expect(sample.value).toEqual([true, false, true])
  })

  test("寄存器内位读：holding:2.4 → 0x1234 的 bit4 = 1", async () => {
    const { conn } = connection({
      tags: [{ id: "b", address: "holding:2.4", dataType: "bool" }],
    })
    expect((await conn.read("b")).value).toBe(true)
  })

  test("异常响应变成 bad 样本，不抛", async () => {
    const driver = createModbusDriver({
      protocol: "modbus-tcp",
      transportKind: "tcp",
      framing: "mbap",
    })
    const transport = new FakeTransport(modbusTcpDevice({ exception: 2 }))
    const conn = new PlcConnectionImpl({
      id: "t",
      driver,
      transport,
      reconnect: false,
      tags: [{ id: "v", address: "holding:0", dataType: "uint16" }],
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.value).toBeUndefined()
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    expect(sample.error?.message).toContain("非法数据地址")
  })

  test("短报文（截断）变 bad，不产生 NaN", async () => {
    const driver = createModbusDriver({
      protocol: "modbus-tcp",
      transportKind: "tcp",
      framing: "mbap",
    })
    const transport = new FakeTransport(() => hex("0001 0000 0005 01 03 02 00"))
    const conn = new PlcConnectionImpl({
      id: "t",
      driver,
      transport,
      reconnect: false,
      tags: [{ id: "v", address: "holding:0", dataType: "uint16" }],
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
  })

  test("未注册的点位字符串直接抛 NOT_FOUND（不猜类型）", async () => {
    const { conn } = connection({})
    await expect(conn.read("40001")).rejects.toThrow(/未注册的点位/u)
  })

  test("临时按地址读：显式给 dataType", async () => {
    const { conn } = connection({})
    const sample = await conn.read({ address: "holding:2", dataType: "uint16", dataFormat: "ABCD" })
    expect(sample.value).toBe(0x1234)
  })
})

describe("Modbus TCP 写", () => {
  test("单寄存器写用功能码 6，帧形状正确", async () => {
    const { conn, transport } = connection({
      tags: [
        {
          id: "w",
          address: "holding:2",
          dataType: "uint16",
          access: "readwrite",
          dataFormat: "ABCD",
        },
      ],
    })
    const sample = await conn.write("w", 0x1234)
    expect(sample.quality).toBe("good")
    const frame = transport.sent[0]?.frame
    expect(frame).toBeDefined()
    // MBAP(7) + 功能码 6 + 地址(2) + 值(2)
    expect(toHex(frame!.subarray(7))).toBe("0600021234")
  })

  test("双寄存器写用功能码 16", async () => {
    const { conn, transport } = connection({
      tags: [
        {
          id: "w",
          address: "holding:2",
          dataType: "uint32",
          access: "readwrite",
          dataFormat: "ABCD",
        },
      ],
    })
    await conn.write("w", 0x11223344)
    const pdu = transport.sent[0]!.frame.subarray(7)
    expect(toHex(pdu.subarray(0, 5))).toBe("1000020002")
    expect(toHex(pdu.subarray(5))).toBe("0411223344")
  })

  test("线圈写用功能码 5", async () => {
    const { conn, transport } = connection({
      tags: [{ id: "c", address: "coil:1", dataType: "bool", access: "readwrite" }],
    })
    await conn.write("c", true)
    expect(toHex(transport.sent[0]!.frame.subarray(7))).toBe("050001ff00")
  })

  test("只读点位写入抛 INVALID_VALUE（不从地址推断可写）", async () => {
    const { conn } = connection({
      tags: [{ id: "r", address: "holding:2", dataType: "uint16" }],
    })
    await expect(conn.write("r", 1)).rejects.toThrow(/未声明可写/u)
  })

  test("离散输入区不可写", async () => {
    const { conn } = connection({
      tags: [{ id: "d", address: "discrete:0", dataType: "bool", access: "readwrite" }],
    })
    const sample = await conn.write("d", true)
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("UNSUPPORTED_ADDRESS")
  })

  test("写入值越界：发报文之前就失败", async () => {
    const { conn, transport } = connection({
      tags: [{ id: "w", address: "holding:2", dataType: "uint16", access: "readwrite" }],
    })
    await expect(conn.write("w", 70000)).rejects.toThrow(/超出范围/u)
    expect(transport.sent).toHaveLength(0)
  })
})

describe("Modbus 帧格式", () => {
  test("RTU 帧带 CRC16，且能解回", async () => {
    const driver = createModbusDriver({
      protocol: "modbus-rtu",
      transportKind: "serial",
      framing: "rtu",
    })
    // 设备回：站号 1、fc 3、2 字节、值 0x0005、CRC
    const payload = hex("01 03 02 00 05")
    const crc = crc16(payload)
    const transport = new FakeTransport(() => concat(payload, crc))
    const conn = new PlcConnectionImpl({
      id: "rtu",
      driver,
      transport,
      reconnect: false,
      tags: [{ id: "v", address: "holding:0", dataType: "uint16", dataFormat: "ABCD" }],
    })
    const sample = await conn.read("v")
    expect(sample.value).toBe(5)
    const request = transport.sent[0]!.frame
    expect(toHex(request.subarray(0, 6))).toBe("010300000001")
    expect(toHex(request.subarray(6))).toBe(toHex(crc16(request.subarray(0, 6))))
  })

  test("ASCII 帧以 ':' 开头、LRC 结尾、CRLF 结束", async () => {
    const driver = createModbusDriver({
      protocol: "modbus-ascii-over-tcp",
      transportKind: "tcp",
      framing: "ascii",
    })
    const transport = new FakeTransport(() => {
      const body = hex("01 03 02 00 05")
      const checksum = lrc(body)
      return Uint8Array.from(`:${toHex(body)}${checksum}\r\n`, (char) => char.charCodeAt(0))
    })
    const conn = new PlcConnectionImpl({
      id: "ascii",
      driver,
      transport,
      reconnect: false,
      tags: [{ id: "v", address: "holding:0", dataType: "uint16", dataFormat: "ABCD" }],
    })
    const sample = await conn.read("v")
    expect(sample.value).toBe(5)
    const text = String.fromCharCode(...transport.sent[0]!.frame)
    expect(text.startsWith(":")).toBe(true)
    expect(text.endsWith("\r\n")).toBe(true)
  })

  test("事务号不匹配的共享网关广播被跳过，继续读取本事务响应", async () => {
    const driver = createModbusDriver({
      protocol: "modbus-tcp",
      transportKind: "tcp",
      framing: "mbap",
    })
    const reply = modbusTcpDevice({ holding: [5] })
    const noise = hex("00ff 0000 0005 01 03 02 00 09")
    const transport = new FakeTransport((frame) => concat(noise, reply(frame)))
    const conn = new PlcConnectionImpl({
      id: "t",
      driver,
      transport,
      reconnect: false,
      tags: [{ id: "v", address: "holding:0", dataType: "uint16" }],
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(5)
  })
})

function crc16(data: Uint8Array): Uint8Array {
  let crc = 0xffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1
    }
  }
  return Uint8Array.of(crc & 0xff, (crc >>> 8) & 0xff)
}

function lrc(data: Uint8Array): string {
  let sum = 0
  for (const byte of data) sum = (sum + byte) & 0xff
  return ((0x100 - sum) & 0xff).toString(16).toUpperCase().padStart(2, "0")
}
