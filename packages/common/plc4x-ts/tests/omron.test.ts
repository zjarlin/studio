import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { omronDrivers, parseOmronAddress } from "../backend/drivers/omron.ts"
import { PlcError } from "../shared/errors.ts"
import type { PlcTag } from "../shared/tag.ts"
import { FakeTransport, toHex } from "./fake-transport.ts"

const finsTcp = omronDrivers[0]!
const finsUdp = omronDrivers[1]!

/** 拼一条 FINS/TCP 外层帧：`FINS` + 长度(4, BE) + 载荷。 */
function tcpFrame(body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length)
  out.set([0x46, 0x49, 0x4e, 0x53], 0)
  out[4] = (body.length >>> 24) & 0xff
  out[5] = (body.length >>> 16) & 0xff
  out[6] = (body.length >>> 8) & 0xff
  out[7] = body.length & 0xff
  out.set(body, 8)
  return out
}

/** FINS 应答帧体：头 + MRC/SRC + 结束码 + 数据。 */
function responseBody(options: {
  da1: number
  sa1: number
  sid: number
  endCode?: number
  data?: readonly number[]
}): Uint8Array {
  const data = Uint8Array.from(options.data ?? [])
  const out = new Uint8Array(14 + data.length)
  // ICF 的应答位（0x40）必须置起，否则解码层会判协议错。
  out.set([0xc0, 0x00, 0x02, 0x00, options.da1, 0x00, 0x00, options.sa1, 0x00, options.sid], 0)
  out[10] = 0x01
  out[11] = 0x01
  const endCode = options.endCode ?? 0
  out[12] = (endCode >>> 8) & 0xff
  out[13] = endCode & 0xff
  out.set(data, 14)
  return out
}

/** 节点地址应答：命令码 0、错误码 0、客户端节点、服务器节点。 */
function nodeResponse(clientNode: number, serverNode: number): Uint8Array {
  const body = new Uint8Array(16)
  body[15] = serverNode
  body[11] = clientNode
  return tcpFrame(body)
}

/**
 * 一条「会说 FINS/TCP」的假设备：
 * 握手回固定节点号，之后按回调回命令应答（默认回结束码 0 + 给定数据）。
 */
class FinsTcpDevice {
  readonly transport: FakeTransport
  readonly clientNode = 7
  readonly serverNode = 3
  readonly requests: Uint8Array[] = []
  /** 每条命令应答的数据区；按请求顺序取，取完用 `defaultData`。 */
  readonly replies: Array<{ data?: number[]; endCode?: number }> = []
  private defaultData: number[] = []

  constructor(defaultData: readonly number[] = [0, 0]) {
    this.defaultData = [...defaultData]
    this.transport = new FakeTransport((frame) => {
      this.requests.push(frame.slice())
      // 握手帧载荷 12 字节（命令/错误码/客户端节点），命令帧载荷至少 14 字节。
      const body = frame.subarray(8)
      if (body.length === 12) return nodeResponse(this.clientNode, this.serverNode)
      const da1 = body[4] ?? 0
      const sa1 = body[7] ?? 0
      const sid = body[9] ?? 0
      const reply = this.replies.shift() ?? {}
      return tcpFrame(
        responseBody({
          da1,
          sa1,
          sid,
          ...(reply.endCode === undefined ? {} : { endCode: reply.endCode }),
          data: reply.data ?? this.defaultData,
        }),
      )
    })
  }

  /** 第 n 条命令帧的载荷（跳过握手）。 */
  command(index: number): Uint8Array {
    const frame = this.requests[index + 1]
    if (frame === undefined) throw new Error(`没有第 ${index} 条命令帧`)
    return frame.subarray(8)
  }
}

function connection(options: { device: FinsTcpDevice; tags: PlcTag[]; driver?: typeof finsTcp }) {
  return new PlcConnectionImpl({
    id: "omron",
    driver: options.driver ?? finsTcp,
    transport: options.device.transport,
    reconnect: false,
    tags: options.tags,
  })
}

describe("FINS 地址解析", () => {
  test("字地址与位号分开存放", () => {
    const word = parseOmronAddress("D100")
    expect(word.area).toBe("D")
    expect(word.offset).toBe(100)
    expect(word.bit).toBeUndefined()
    expect(word.options).toMatchObject({ wordCode: 0x82, bitCode: 0x02 })

    const bit = parseOmronAddress("D100.3")
    expect(bit.offset).toBe(100)
    expect(bit.bit).toBe(3)
    // 位号不能并进字地址：FINS 的位访问是「字地址 + 位号」两个字段。
    expect(bit.options?.bitCode).toBe(0x02)
  })

  test("别名归一：C→CIO、DM→D、E→EM", () => {
    expect(parseOmronAddress("C10").area).toBe("CIO")
    expect(parseOmronAddress("C10").options?.sourceArea).toBe("C")
    expect(parseOmronAddress("DM5").area).toBe("D")
    expect(parseOmronAddress("E1").area).toBe("EM")
    expect(parseOmronAddress("EM1").options?.wordCode).toBe(0xa0)
    expect(parseOmronAddress("TIM0").area).toBe("T")
    expect(parseOmronAddress("CNT0").area).toBe("CNT")
  })

  test("非法地址直接拒", () => {
    expect(() => parseOmronAddress("")).toThrow(PlcError)
    expect(() => parseOmronAddress("Z100")).toThrow(PlcError)
    expect(() => parseOmronAddress("D65536")).toThrow(PlcError)
    expect(() => parseOmronAddress("D1.16")).toThrow(PlcError)
    expect(() => parseOmronAddress("D-1")).toThrow(PlcError)
  })
})

describe("FINS/TCP 会话", () => {
  test("建链先做节点协商：帧字节、节点号回填", async () => {
    const device = new FinsTcpDevice([0x12, 0x34])
    const conn = connection({
      device,
      tags: [{ id: "d100", address: "D100", dataType: "uint16" }],
    })
    await conn.connect()
    // 握手帧：FINS + 长度 12 + 命令 0 + 错误码 0 + 客户端节点 0（交给设备分配）
    expect(toHex(device.requests[0]!)).toBe("46494e530000000c000000000000000000000000")
    await conn.close()
  })

  test("读字：DA1=服务器节点、SA1=设备分配的客户端节点、字地址与点数正确", async () => {
    const device = new FinsTcpDevice([0x12, 0x34])
    const conn = connection({
      device,
      tags: [{ id: "d100", address: "D100", dataType: "uint16" }],
    })
    const sample = await conn.read("d100")
    expect(sample.quality).toBe("good")
    // FINS 回的是「字内高字节在前」，CDAB 重排后按小端读 → 0x1234。
    expect(sample.value).toBe(0x1234)
    // 命令帧 ICF=0x80（0xC0 是应答位，写错方向设备会当垃圾丢掉）。
    // 逐字段：ICF 80 | RSV 00 | GCT 02 | DNA 00 | DA1 03 | DA2 00 | SNA 00 | SA1 07 |
    // SA2 00 | SID 01 | MRC 01 | SRC 01 | 区域字代码 82 | 字地址 0064 | 位号 00 | 点数 0001
    expect(toHex(device.command(0))).toBe(
      [
        0x80, 0x00, 0x02, 0x00, 0x03, 0x00, 0x00, 0x07, 0x00, 0x01, 0x01, 0x01, 0x82, 0x00, 0x64,
        0x00, 0x00, 0x01,
      ]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join(""),
    )
    await conn.close()
  })

  test("读位：位区代码 + 位号，每点一字节归一成 0/1", async () => {
    const device = new FinsTcpDevice([1, 0, 1])
    const conn = connection({
      device,
      tags: [{ id: "bits", address: "D100.2", dataType: "bool", length: 3 }],
    })
    const sample = await conn.read("bits")
    expect(sample.quality).toBe("good")
    expect(sample.value).toEqual([true, false, true])
    const command = device.command(0)
    // 位区代码 02 而不是字区 82；位号 2；点数 3
    expect(Array.from(command.subarray(12))).toEqual([0x02, 0x00, 0x64, 0x02, 0x00, 0x03])
    await conn.close()
  })

  test("位读跨字自动拆包：每条命令都不越字尾", async () => {
    const device = new FinsTcpDevice()
    device.replies.push({ data: [1, 0] }, { data: [1, 1] })
    const conn = connection({
      device,
      tags: [{ id: "bits", address: "D100.14", dataType: "bool", length: 4 }],
    })
    const sample = await conn.read("bits")
    expect(sample.value).toEqual([true, false, true, true])
    // 第 1 条：字 100 位 14，2 点；第 2 条：字 101 位 0，2 点
    expect(Array.from(device.command(0).subarray(12))).toEqual([0x02, 0x00, 0x64, 0x0e, 0x00, 0x02])
    expect(Array.from(device.command(1).subarray(12))).toEqual([0x02, 0x00, 0x65, 0x00, 0x00, 0x02])
    await conn.close()
  })

  test("写字：子命令 02 + 数据附在参数后", async () => {
    const device = new FinsTcpDevice([])
    const conn = connection({
      device,
      tags: [{ id: "d100", address: "D100", dataType: "uint16", access: "readwrite" }],
    })
    const sample = await conn.write("d100", 0x1234)
    expect(sample.quality).toBe("good")
    const command = device.command(0)
    expect(Array.from(command.subarray(10, 18))).toEqual([
      0x01, 0x02, 0x82, 0x00, 0x64, 0x00, 0x00, 0x01,
    ])
    // 写出去的数据按 dataFormat 重排：0x1234 → 12 34（字内高字节在前）
    expect(Array.from(command.subarray(18))).toEqual([0x12, 0x34])
    await conn.close()
  })

  test("位写：跨字拆包，每条命令同一字内", async () => {
    const device = new FinsTcpDevice([])
    const conn = connection({
      device,
      tags: [{ id: "bits", address: "D100.15", dataType: "bool", length: 2, access: "write" }],
    })
    await conn.write("bits", [true, false])
    expect(Array.from(device.command(0).subarray(10))).toEqual([
      0x01, 0x02, 0x02, 0x00, 0x64, 0x0f, 0x00, 0x01, 0x01,
    ])
    expect(Array.from(device.command(1).subarray(10))).toEqual([
      0x01, 0x02, 0x02, 0x00, 0x65, 0x00, 0x00, 0x01, 0x00,
    ])
    await conn.close()
  })

  test("结束码非 0 → bad 样本 + DEVICE_ERROR，带中文释义", async () => {
    const device = new FinsTcpDevice()
    device.replies.push({ endCode: 0x1101 })
    const conn = connection({
      device,
      tags: [{ id: "d100", address: "D100", dataType: "uint16" }],
    })
    const sample = await conn.read("d100")
    expect(sample.quality).toBe("bad")
    expect(sample.value).toBeUndefined()
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    expect(sample.error?.message).toContain("区域代码未定义")
    await conn.close()
  })

  test("数据短于请求 → PROTOCOL_ERROR，不返回残缺值", async () => {
    const device = new FinsTcpDevice()
    device.replies.push({ data: [0x12] })
    const conn = connection({
      device,
      tags: [{ id: "d100", address: "D100", dataType: "uint16" }],
    })
    const sample = await conn.read("d100")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("PROTOCOL_ERROR")
    await conn.close()
  })

  test("握手被拒绝 → 抛 CONNECT_FAILED（不是等到第一条读数才失败）", async () => {
    const transport = new FakeTransport(() => {
      const body = new Uint8Array(16)
      body[15] = 3
      // 错误码 0x00000001
      const framed = tcpFrame(body)
      framed[15] = 1
      return framed
    })
    const conn = new PlcConnectionImpl({
      id: "omron",
      driver: finsTcp,
      transport,
      reconnect: false,
      tags: [],
    })
    await expect(conn.connect()).rejects.toThrow(/节点协商被拒绝/)
  })
})

describe("FINS/UDP 会话", () => {
  test("没有握手帧，直接用配置的节点号发第一条命令", async () => {
    const transport = new FakeTransport((frame) => {
      // UDP 帧就是 FINS 帧本身：10 字节头 + 命令。
      const sid = frame[9] ?? 0
      return responseBody({
        da1: frame[7] ?? 0,
        sa1: frame[4] ?? 0,
        sid,
        data: [0x00, 0x2a],
      })
    }, "udp")
    const conn = new PlcConnectionImpl({
      id: "omron-udp",
      driver: finsUdp,
      transport,
      station: 5,
      reconnect: false,
      tags: [{ id: "d0", address: "D0", dataType: "uint16" }],
    })
    const sample = await conn.read("d0")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(42)
    expect(transport.sent.length).toBe(1)
    const frame = transport.sent[0]!.frame
    // DA1 = station 5，SA1 = 默认 0
    expect(frame[4]).toBe(5)
    expect(toHex(frame.subarray(10, 16))).toBe("010182000000")
    await conn.close()
  })

  test("没给目标节点号时明确报错，而不是发一条注定丢包的帧", async () => {
    const transport = new FakeTransport(() => undefined, "udp")
    const conn = new PlcConnectionImpl({
      id: "omron-udp",
      driver: finsUdp,
      transport,
      reconnect: false,
      tags: [{ id: "d0", address: "D0", dataType: "uint16" }],
    })
    const sample = await conn.read("d0")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.message).toContain("缺少目标节点号")
    await conn.close()
  })
})
