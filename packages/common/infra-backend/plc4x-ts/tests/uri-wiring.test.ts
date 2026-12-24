import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import { parsePlcUri } from "../shared/uri.ts"
import { mewtocolBcc } from "../backend/drivers/mewtocol/framing.ts"
import { bytesToAscii } from "../backend/frame.ts"
import { FakeTransport } from "./fake-transport.ts"

/**
 * URI 参数**真的进了报文**。
 *
 * 上一轮 URI 层的用例只证明「解析出来了」；那种测试全绿而现场读错区的故障照样发生，
 * 因为参数可能躺在 `protocolParams` 里没人用。这里逐个协议族看**线上字节**：
 *
 * - Modbus：MBAP 头的 unit 字节（第 6 字节）；
 * - S7：COTP CR 的目标 TSAP 末字节 = 机架<<5 | 槽位；
 * - 三菱 MC：3E 帧头的网络号 / PC 号 / 模块 IO / 监视定时器 / 站号；
 * - FINS：DA1 = 目标节点号，SA1 = 本机节点号，DNA = 网络号。
 *
 * 每个用例都造 `connection` 时带上 `protocolParams`，与 `Plc4x.connect(uri)` 内部
 * 下发的形状完全一致 —— 这层不复制业务逻辑，只验证接线。
 */

function driverOf(protocol: string) {
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === protocol)
  if (driver === undefined) throw new Error(`没有驱动 ${protocol}`)
  return driver
}

/** 把一条 URI 解析出的 `protocolParams` 直接接进连接，跳过传输层。 */
function connectionOf(
  uri: string,
  kind: "tcp" | "udp" | "serial",
  respond: (frame: Uint8Array) => Uint8Array | undefined = () => undefined,
) {
  const driver = driverOf(parsePlcUri(uri, driverOf(protocolOf(uri))).protocol)
  const parsed = parsePlcUri(uri, driver)
  const transport = new FakeTransport(respond, kind)
  const conn = new PlcConnectionImpl({
    id: "u",
    driver,
    transport,
    uri: parsed.redacted,
    protocolParams: parsed.protocolParams,
    reconnect: false,
    ...(parsed.station === undefined ? {} : { station: parsed.station }),
    tags: [],
  })
  return { conn, transport, parsed }
}

function protocolOf(uri: string): string {
  const at = uri.indexOf(":")
  const head = uri.slice(0, at)
  // 存量式（`s7:cotp://`）的协议段在第一段。
  return head.includes("://") ? head.replace("://", "") : head
}

describe("Modbus：unit-id 进 MBAP 头", () => {
  test("uri 里的 unit-id 覆盖驱动默认 1", async () => {
    const { conn, transport } = connectionOf(
      "modbus-tcp://127.0.0.1:502?unit-id=9",
      "tcp",
      // MBAP 事务号从 0 起（`createIdCounter`），所以回包的 txid 必须是 0。
      () => new Uint8Array([0, 0, 0, 0, 0, 5, 9, 3, 2, 0x12, 0x34]),
    )
    conn.registerTags([{ id: "t", address: "holding:0", dataType: "uint16" }])
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x1234)
    const frame = transport.sent[0]!.frame
    expect(frame[6]).toBe(9)
    await conn.close()
  })

  test("不给 unit-id 时仍是 1", async () => {
    const { conn, transport } = connectionOf(
      "modbus-tcp://127.0.0.1:502",
      "tcp",
      () => new Uint8Array([0, 0, 0, 0, 0, 5, 1, 3, 2, 0, 0]),
    )
    conn.registerTags([{ id: "t", address: "holding:0", dataType: "uint16" }])
    await conn.read("t")
    expect(transport.sent[0]!.frame[6]).toBe(1)
    await conn.close()
  })
})

describe("S7：rack/slot 进 COTP 目标 TSAP", () => {
  /** 只回 COTP CC 就够：目标 TSAP 在**请求**里，握手第一帧就能断言。 */
  function cotpConfirm(): Uint8Array {
    const out = new Uint8Array(22)
    out.set([0x03, 0x00, 0x00, 0x16, 0x11, 0xd0, 0x00, 0x01, 0x00, 0x01, 0x00], 0)
    return out
  }

  test("rack=1 slot=3 → TSAP 末字节 0x23", async () => {
    const { conn, transport } = connectionOf("siemens-s7-200smart://h:102?rack=1&slot=3", "tcp", cotpConfirm)
    // 握手会失败（没有 Setup 应答），但请求帧已经发出去了 —— 这就是要断言的东西。
    await conn.connect().catch(() => undefined)
    const frame = transport.sent[0]!.frame
    // TPKT(4) + COTP CR 固定头：目标 TSAP 参数在最后 4 字节，末字节是 rack<<5 | slot。
    expect(frame[frame.length - 1]).toBe((1 << 5) | 3)
    await conn.close()
  })

  test("不给参数时是机架 0 / 槽位 2（0x02），与原硬编码一致", async () => {
    const { conn, transport } = connectionOf("siemens-s7-200smart://h:102", "tcp", cotpConfirm)
    await conn.connect().catch(() => undefined)
    expect(transport.sent[0]!.frame.at(-1)).toBe(0x02)
    await conn.close()
  })
})

describe("三菱 MC：3E 帧头五项全部可配", () => {
  /**
   * 3E 二进制响应：9 字节头（子头 2 + 网络号 + PC 号 + 模块 IO 2 + 站号 + 数据长 2），
   * 数据长覆盖「结束码 2 + 数据」，结束码 0 表示成功。
   */
  function response(data: number[]): Uint8Array {
    const length = 2 + data.length
    const header = [
      0xd0, 0x00, // 子头
      0x00, 0xff, 0xff, 0x03, 0x00, // 网络号 / PC 号 / 模块 IO / 站号
      length & 0xff, (length >>> 8) & 0xff, // 数据长（小端）
      0x00, 0x00, // 结束码 0
    ]
    return new Uint8Array([...header, ...data])
  }

  test("网络号 / PC 号 / 模块 IO / 监视定时器 / 站号 都按 URI 写入", async () => {
    const { conn, transport } = connectionOf(
      "melsec-mc-tcp://h:6000?network-no=1&pc-no=0x20&module-io=0x03e0&station=4&monitor-timer=0x0030",
      "tcp",
      () => response([0x12, 0x34]),
    )
    conn.registerTags([{ id: "d0", address: "D0", dataType: "uint16" }])
    const sample = await conn.read("d0")
    expect(sample.value).toBe(0x1234)
    const frame = transport.sent[0]!.frame
    expect(frame[0]).toBe(0x50)
    expect(frame[1]).toBe(0x00)
    expect(frame[2]).toBe(1) // 网络号
    expect(frame[3]).toBe(0x20) // PC 号
    expect(frame[4]! | (frame[5]! << 8)).toBe(0x03e0) // 模块 I/O（小端）
    expect(frame[6]).toBe(4) // 站号
    // 监视定时器在命令区之前，占 2 字节小端。
    const monitor = frame[9]! | (frame[10]! << 8)
    expect(monitor).toBe(0x0030)
    await conn.close()
  })

  test("不给参数时帧头是历史默认值（0 / 0xFF / 0x03FF / 0 / 0x0010）", async () => {
    const { conn, transport } = connectionOf("melsec-mc-tcp://h:6000", "tcp", () => response([0x12, 0x34]))
    conn.registerTags([{ id: "d0", address: "D0", dataType: "uint16" }])
    expect((await conn.read("d0")).value).toBe(0x1234)
    const frame = transport.sent[0]!.frame
    expect([frame[2], frame[3], frame[4], frame[5], frame[6]]).toEqual([0x00, 0xff, 0xff, 0x03, 0x00])
    expect(frame[9]! | (frame[10]! << 8)).toBe(0x0010)
    await conn.close()
  })
})

describe("FINS：节点号与网络号进帧头", () => {
  test("UDP：station 就是 DA1，client-node 是 SA1，network-no 是 DNA", async () => {
    const { conn, transport } = connectionOf(
      "omron-fins-udp://h:9600?station=5&client-node=7&network-no=2&unit-number=1",
      "udp",
      (frame) =>
        // UDP 帧就是 FINS 帧：回一条结束码 0 + 两字节数据的应答。
        new Uint8Array([
          0xc0,
          0x00,
          0x02,
          frame[3] ?? 0,
          frame[4] ?? 0,
          frame[5] ?? 0,
          0x00,
          frame[7] ?? 0,
          0x00,
          frame[9] ?? 0,
          0x01,
          0x01,
          0x00,
          0x00,
          0x00,
          0x2a,
        ]),
    )
    conn.registerTags([{ id: "d0", address: "D0", dataType: "uint16" }])
    const sample = await conn.read("d0")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(42)
    const frame = transport.sent[0]!.frame
    expect(frame[3]).toBe(2) // DNA
    expect(frame[4]).toBe(5) // DA1
    expect(frame[5]).toBe(1) // DA2
    expect(frame[7]).toBe(7) // SA1
    await conn.close()
  })
})

describe("MEWTOCOL：station 进 ASCII 帧头", () => {
  const response = (body: string) => {
    const text = `${body}${mewtocolBcc(body)}\r`
    return Uint8Array.from(text, (char) => char.charCodeAt(0))
  }

  test("URI 的 station 覆盖默认 01", async () => {
    const { conn, transport } = connectionOf(
      "mewtocol://h:2049?station=7",
      "tcp",
      () => response("%07$RD3412"),
    )
    conn.registerTags([{ id: "t", address: "DT0", dataType: "uint16" }])
    const sample = await conn.read("t")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x1234)
    const sent = bytesToAscii(transport.sent[0]!.frame)
    expect(sent).toBe("%07#RDD0000000000" + mewtocolBcc("%07#RDD0000000000") + "\r")
    await conn.close()
  })

  test("不给 station 时仍为 01", async () => {
    const { conn, transport } = connectionOf(
      "mewtocol://h:2049",
      "tcp",
      () => response("%01$RD3412"),
    )
    conn.registerTags([{ id: "t", address: "DT0", dataType: "uint16" }])
    await conn.read("t")
    expect(bytesToAscii(transport.sent[0]!.frame).startsWith("%01#RDD")).toBe(true)
    await conn.close()
  })
})
