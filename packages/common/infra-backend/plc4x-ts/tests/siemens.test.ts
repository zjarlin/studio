import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { siemensDrivers, parseSiemensAddress } from "../backend/drivers/siemens.ts"
import { PlcError } from "../shared/errors.ts"
import type { PlcTag } from "../shared/tag.ts"
import { FakeTransport, hex, toHex } from "./fake-transport.ts"

const s7 = siemensDrivers[0]!

/** COTP 连接确认（CC）：TPKT 4 + COTP 18 = 22 字节；`[4]=0x11`、`[5]=0xD0` 是会话的判据。 */
function cotpConfirm(): Uint8Array {
  const out = new Uint8Array(22)
  out.set([0x03, 0x00, 0x00, 0x16, 0x11, 0xd0], 0)
  out[6] = 0x00
  out[7] = 0x01
  out[8] = 0x00
  out[9] = 0x01
  out[10] = 0x00
  return out
}

/** 一条 S7 应答：TPKT + COTP(DT) + S7 头 + 参数 + 数据。 */
function s7Response(options: {
  id: number
  parameter: readonly number[]
  data?: readonly number[]
  errorClass?: number
  errorCode?: number
}): Uint8Array {
  const parameter = Uint8Array.from(options.parameter)
  const data = Uint8Array.from(options.data ?? [])
  const total = 4 + 3 + 12 + parameter.length + data.length
  const out = new Uint8Array(total)
  out.set([0x03, 0x00, (total >>> 8) & 0xff, total & 0xff, 0x02, 0xf0, 0x80], 0)
  const s7Start = 7
  out[s7Start] = 0x32
  out[s7Start + 1] = 0x03
  out[s7Start + 2] = 0x00
  out[s7Start + 3] = 0x00
  out[s7Start + 4] = (options.id >>> 8) & 0xff
  out[s7Start + 5] = options.id & 0xff
  out[s7Start + 6] = (parameter.length >>> 8) & 0xff
  out[s7Start + 7] = parameter.length & 0xff
  out[s7Start + 8] = (data.length >>> 8) & 0xff
  out[s7Start + 9] = data.length & 0xff
  out[s7Start + 10] = options.errorClass ?? 0
  out[s7Start + 11] = options.errorCode ?? 0
  out.set(parameter, s7Start + 12)
  out.set(data, s7Start + 12 + parameter.length)
  return out
}

/** Setup Communication 的成功应答：功能码 0xF0 + 保留字节 + 三个 16 位参数。 */
function setupAck(id: number): Uint8Array {
  return s7Response({ id, parameter: [0xf0, 0x00, 0x00, 0x01, 0x00, 0x01, 0x01, 0xe0] })
}

/** 读应答的数据区：返回码 0xFF + transportSize + 长度 + 载荷。 */
function readPayload(bytes: Uint8Array, transportSize = 0x04): number[] {
  return [0xff, transportSize, 0x00, bytes.length, ...bytes]
}

function connection(options: {
  tags: PlcTag[]
  responder: (frame: Uint8Array, index: number) => Uint8Array
  driver?: (typeof siemensDrivers)[number]
  protocolParams?: Readonly<Record<string, string | number | boolean>>
}) {
  let exchanges = 0
  const transport = new FakeTransport((frame) => {
    const index = exchanges
    exchanges += 1
    return options.responder(frame, index)
  })
  const conn = new PlcConnectionImpl({
    id: "s7",
    driver: options.driver ?? s7,
    transport,
    reconnect: false,
    tags: options.tags,
    ...(options.protocolParams === undefined ? {} : { protocolParams: options.protocolParams }),
  })
  return { conn, transport }
}

/** 握手：第 0 条是 COTP CR，第 1 条是 Setup Communication。 */
function handshakeResponder(id: number) {
  return (frame: Uint8Array, index: number): Uint8Array => {
    if (index === 0) return cotpConfirm()
    return setupAck(id)
  }
}

describe("S7 地址解析", () => {
  test("DB 写法：字节偏移 + 位号", () => {
    const dbb = parseSiemensAddress("DB1.DBB10")
    expect(dbb.area).toBe("DB")
    expect(dbb.db).toBe(1)
    expect(dbb.offset).toBe(10)

    const dbx = parseSiemensAddress("db1.dbx0.3")
    expect(dbx.offset).toBe(0)
    expect(dbx.bit).toBe(3)

    // 无宽度后缀的 DB1.0 等价 DBX。
    expect(parseSiemensAddress("DB1.0").offset).toBe(0)
  })

  test("位区与特殊区", () => {
    const i = parseSiemensAddress("I0.0")
    expect(i.area).toBe("I")
    expect(i.bit).toBe(0)
    expect(parseSiemensAddress("Q4.7").bit).toBe(7)
    expect(parseSiemensAddress("M10").area).toBe("M")
    expect(parseSiemensAddress("V100").area).toBe("V")
    expect(parseSiemensAddress("SM0.1").area).toBe("SM")
    expect(parseSiemensAddress("PIW256").area).toBe("P")
    expect(parseSiemensAddress("T1").area).toBe("T")
  })

  test("model 前缀决定机型，未知机型直接拒", () => {
    expect(parseSiemensAddress("model=S1500;DB1.0").options?.model).toBe("S1500")
    // 合并后驱动缺省机型是 S200Smart；S1200 由连接参数 model 或地址前缀指定。
    expect(parseSiemensAddress("DB1.0").options?.model).toBe("S200Smart")
    expect(parseSiemensAddress("DB1.0", {}, "S1200").options?.model).toBe("S1200")
    expect(() => parseSiemensAddress("model=S9999;DB1.0")).toThrow(PlcError)
    expect(() => parseSiemensAddress("foo=1;DB1.0")).toThrow(PlcError)
  })

  test("非法地址与位号越界", () => {
    for (const raw of ["", "ZZ1", "I0.8", "DB1.DBX0.9", "0.0"]) {
      expect(() => parseSiemensAddress(raw)).toThrow(PlcError)
    }
  })
})

describe("S7 会话", () => {
  test("建链：COTP CR → CC，再 Setup Communication", async () => {
    const { conn, transport } = connection({ tags: [], responder: handshakeResponder(1) })
    await conn.connect()
    expect(conn.state).toBe("ready")

    const cr = transport.sent[0]!.frame
    expect(cr[0]).toBe(0x03)
    expect(cr[5]).toBe(0xe0) // CR（连接请求）
    // 缺省机型 S200Smart → 目标 TSAP 用 0x03 类型（S7 基本通信），槽位取连接参数缺省的 2。
    expect(toHex(cr.subarray(4, 22))).toBe("11e00000000100c0010ac1020100c2020302")

    const setup = transport.sent[1]!.frame
    // 功能码 0xF0 在参数区（TPKT 4 + COTP 3 + S7 请求头 10 = 17）。
    expect(setup[17]).toBe(0xf0)
    // 合并后缺省机型是 S200Smart，Setup Communication 里的 PDU 请求应为 240。
    expect(((setup[17 + 6] ?? 0) << 8) | (setup[17 + 7] ?? 0)).toBe(240)
  })

  test("连接参数 model 决定握手 PDU：S1200 请求 480，S200Smart 请求 240", async () => {
    for (const [model, expected] of [["S1200", 480], ["S1500", 480], ["S300", 240]] as const) {
      const { conn, transport } = connection({
        tags: [], protocolParams: { model }, responder: handshakeResponder(1),
      })
      await conn.connect()
      const setup = transport.sent[1]!.frame
      expect(((setup[17 + 6] ?? 0) << 8) | (setup[17 + 7] ?? 0)).toBe(expected)
      await conn.close()
    }
  })

  test("连接参数 model 进入地址解析：没有 model= 前缀的点位按连接机型解释", async () => {
    const { conn } = connection({
      tags: [{ id: "v", address: "DB1.DBW0", dataType: "uint16" }],
      protocolParams: { model: "S1200" },
      responder: (frame, index) => {
        if (index === 0) return cotpConfirm()
        if (index === 1) return setupAck(1)
        return s7Response({ id: 2, parameter: [0x04, 0x01], data: readPayload(hex("00 01")) })
      },
    })
    const address = conn.parseAddress("DB1.DBW0")
    expect(address.options?.model).toBe("S1200")
    // 逐点前缀仍然优先于连接级 model。
    expect(conn.parseAddress("model=S1500;DB1.DBW0").options?.model).toBe("S1500")
  })

  test("读字：数据项位地址 = 字节 × 8 + 位号", async () => {
    const { conn, transport } = connection({
      tags: [{ id: "v", address: "DB1.DBW4", dataType: "uint16" }],
      responder: (frame, index) => {
        if (index === 0) return cotpConfirm()
        if (index === 1) return setupAck(1)
        return s7Response({
          id: 2,
          parameter: [0x04, 0x01],
          data: readPayload(hex("12 34")),
        })
      },
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x1234)

    const read = transport.sent[2]!.frame
    expect(read[17]).toBe(0x04)
    // 数据项 12 字节：12 0A 10 02 / 长度 0002 / DB 0001 / 区码 84 / 位地址 000020。
    expect(toHex(read.subarray(19, 31))).toBe("120a10020002000184000020")
  })

  test("读位：请求 transportSize=01，响应按 bit0 展开", async () => {
    const { conn, transport } = connection({
      tags: [{ id: "b", address: "I0.1", dataType: "bool", length: 3 }],
      responder: (frame, index) => {
        if (index === 0) return cotpConfirm()
        if (index === 1) return setupAck(1)
        return s7Response({
          id: 2,
          parameter: [0x04, 0x01],
          // 位读的数据项：transportSize 0x03，长度是位个数。
          data: [0xff, 0x03, 0x00, 0x03, 0x05],
        })
      },
    })
    const sample = await conn.read("b")
    expect(sample.value).toEqual([true, false, true])

    const read = transport.sent[2]!.frame
    expect(read[22]).toBe(0x01) // transportSize = 位
    expect(toHex(read.subarray(28, 31))).toBe("000001") // 位地址 = 字节 0 × 8 + 位 1
  })

  test("写字：数据区头 00 04 + 位长度，奇数长度补 0", async () => {
    const { conn, transport } = connection({
      tags: [{ id: "w", address: "DB1.DBW0", dataType: "uint16", access: "readwrite" }],
      responder: (frame, index) => {
        if (index === 0) return cotpConfirm()
        if (index === 1) return setupAck(1)
        return s7Response({ id: 2, parameter: [0x05, 0x01], data: [0xff] })
      },
    })
    const sample = await conn.write("w", 0x1234)
    expect(sample.quality).toBe("good")
    const write = transport.sent[2]!.frame
    expect(write[17]).toBe(0x05)
    expect(toHex(write.subarray(31))).toBe("000400101234") // ABCD：字内高字节在前
  })

  test("设备错误类 → DEVICE_ERROR", async () => {
    const { conn } = connection({
      tags: [{ id: "v", address: "DB1.DBW0", dataType: "uint16" }],
      responder: (frame, index) => {
        if (index === 0) return cotpConfirm()
        if (index === 1) return setupAck(1)
        return s7Response({
          id: 2,
          parameter: [0x04, 0x01],
          data: [0xff, 0x04, 0x00, 0x02, 0x12, 0x34],
          errorClass: 0x85,
          errorCode: 0x05,
        })
      },
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("DEVICE_ERROR")
  })

  test("数据项返回码 0x0A（对象不存在）→ DEVICE_ERROR", async () => {
    const { conn } = connection({
      tags: [{ id: "v", address: "DB9.DBW0", dataType: "uint16" }],
      responder: (frame, index) => {
        if (index === 0) return cotpConfirm()
        if (index === 1) return setupAck(1)
        return s7Response({ id: 2, parameter: [0x04, 0x01], data: [0x0a, 0x00, 0x00, 0x00] })
      },
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    expect(sample.error?.message).toContain("对象不存在")
  })

  test("消息号不匹配 → PROTOCOL_ERROR", async () => {
    const { conn } = connection({
      tags: [{ id: "v", address: "DB1.DBW0", dataType: "uint16" }],
      responder: (frame, index) => {
        if (index === 0) return cotpConfirm()
        if (index === 1) return setupAck(1)
        return s7Response({
          id: 0x77,
          parameter: [0x04, 0x01],
          data: readPayload(hex("12 34")),
        })
      },
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("PROTOCOL_ERROR")
  })

  test("响应短于声明 → PROTOCOL_ERROR，不产出 NaN", async () => {
    const { conn } = connection({
      tags: [{ id: "v", address: "DB1.DBW0", dataType: "uint16" }],
      responder: (frame, index) => {
        if (index === 0) return cotpConfirm()
        if (index === 1) return setupAck(1)
        // 数据项声明 4 字节，实际只给 2 字节。
        return s7Response({
          id: 2,
          parameter: [0x04, 0x01],
          data: [0xff, 0x04, 0x00, 0x04, 0x12, 0x34],
        })
      },
    })
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.value).toBeUndefined()
  })
})
