import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import type { PlcDriver } from "../backend/contract.ts"
import {
  melsecDrivers,
  packNibbles,
  parseMelsecAddress,
  unpackNibbles,
} from "../backend/drivers/melsec.ts"
import { PlcError } from "../shared/errors.ts"
import type { PlcTag } from "../shared/tag.ts"
import { FakeTransport, hex, toHex } from "./fake-transport.ts"

/** 二进制 / ASCII 两个入口，测试里按需取，避免在每处都写下标。 */
const binaryDriver = melsecDrivers[0]!
const asciiDriver = melsecDrivers[2]!

/**
 * 造一个 3E 二进制响应帧。
 *
 * 数据长字段覆盖「结束码 2 字节 + 数据」，因此总长恒为 `9 + 2 + data.length`。
 * 结束码可注入，用来测「设备明确拒绝」。
 */
function binaryResponse(options: { data?: Uint8Array; endCode?: number }): Uint8Array {
  const data = options.data ?? new Uint8Array(0)
  const endCode = options.endCode ?? 0
  const length = data.length + 2
  const out = new Uint8Array(11 + data.length)
  out.set([0xd0, 0x00, 0x00, 0xff, 0xff, 0x03, 0x00], 0)
  out[7] = length & 0xff
  out[8] = (length >>> 8) & 0xff
  out[9] = endCode & 0xff
  out[10] = (endCode >>> 8) & 0xff
  out.set(data, 11)
  return out
}

/** 造一个 3E ASCII 响应帧：头部 18 字符 + 结束码 4 字符 + 数据 2N 字符。 */
function asciiResponse(options: { dataHex: string; endCode?: number }): Uint8Array {
  const endCode = (options.endCode ?? 0).toString(16).toUpperCase().padStart(4, "0")
  const length = (4 + options.dataHex.length).toString(16).toUpperCase().padStart(4, "0")
  const text = "D000" + "00" + "FF" + "03FF" + "00" + length + endCode + options.dataHex
  return Uint8Array.from(text, (char) => char.charCodeAt(0) & 0xff)
}

function connection(options: {
  driver: PlcDriver
  tags?: readonly PlcTag[]
  respond: (frame: Uint8Array) => Uint8Array | undefined
}) {
  // MC 3E 没有会话握手：第一帧就是真实请求，`sent[0]` 即被测帧。
  const transport = new FakeTransport(options.respond)
  const conn = new PlcConnectionImpl({
    id: "melsec",
    driver: options.driver,
    transport,
    reconnect: false,
    ...(options.tags === undefined ? {} : { tags: options.tags }),
  })
  return { conn, transport }
}

/** 只回一个固定响应的连接，省掉每个用例重复写 handler。 */
function fixed(driver: PlcDriver, tags: readonly PlcTag[], response: Uint8Array | undefined) {
  return connection({ driver, tags, respond: () => response })
}

describe("三菱地址解析", () => {
  test("字设备：D100 是十进制、设备码 0xA8", () => {
    const address = parseMelsecAddress("D100")
    expect(address.protocol).toBe("melsec-mc-tcp")
    expect(address.area).toBe("D")
    expect(address.offset).toBe(100)
    expect(address.zeroBased).toBe(true)
    expect(address.options?.deviceCode).toBe(0xa8)
    expect(address.options?.hexDevice).toBe(0)
    expect(address.options?.bitDevice).toBe(0)
  })

  test("十六进制设备：X1F 的编号按 16 进制读成 31", () => {
    const address = parseMelsecAddress("X1F")
    expect(address.area).toBe("X")
    expect(address.offset).toBe(31)
    expect(address.options?.deviceCode).toBe(0x9c)
    expect(address.options?.hexDevice).toBe(1)
    expect(address.options?.bitDevice).toBe(1)
    // W 是字设备但编号同样是十六进制，这类组合最容易写错。
    expect(parseMelsecAddress("W1F").offset).toBe(31)
  })

  test("十进制设备不接受 A-F：D1F 必须报 INVALID_ADDRESS", () => {
    // 放过去会被 parseInt(…, 10) 截成 1，变成「能读但读错区」的地址。
    for (const raw of ["D1F", "D1E0", "M1A"]) {
      expect(() => parseMelsecAddress(raw)).toThrow(PlcError)
      try {
        parseMelsecAddress(raw)
      } catch (error) {
        expect(PlcError.is(error, "INVALID_ADDRESS")).toBe(true)
      }
    }
  })

  test("station 前缀进地址，也进帧的站号字节", () => {
    const address = parseMelsecAddress("station=2;D100")
    expect(address.station).toBe(2)
    expect(address.offset).toBe(100)
    expect(parseMelsecAddress("s=3;M10").station).toBe(3)
    // 前缀写错不能静默忽略，否则站号会一直停在默认 0。
    expect(() => parseMelsecAddress("x=3;D100")).toThrow(PlcError)
    expect(() => parseMelsecAddress("station=256;D100")).toThrow(PlcError)
  })

  test("未知设备名与越界编号报错", () => {
    for (const raw of ["ZZ1", "Q10", "D", "100", "9D100"]) {
      expect(() => parseMelsecAddress(raw)).toThrow(PlcError)
    }
    // 设备号是 3 字节，0x1000000 会被截断成另一个设备号。
    expect(() => parseMelsecAddress("D16777216")).toThrow(PlcError)
    expect(parseMelsecAddress("D16777215").offset).toBe(0xffffff)
  })
})

describe("三菱 MC 3E 二进制帧", () => {
  test("读字：整帧逐字节正确，值按 CDAB 解回", async () => {
    const { conn, transport } = fixed(
      binaryDriver,
      [{ id: "v", address: "D100", dataType: "uint16" }],
      // 线上「字内高字节在前」，连接层按驱动默认 CDAB 交换后才是 0x1234。
      binaryResponse({ data: hex("12 34") }),
    )
    const sample = await conn.read("v")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x1234)

    const frame = transport.sent[0]!.frame
    expect(toHex(frame)).toBe("500000ffff03000c00100001040000640000a80100")
    expect(frame).toHaveLength(21)
    // 单独钉几处关键字段，失败时能直接看出是哪一段错了。
    expect(toHex(frame.subarray(0, 2))).toBe("5000") // 请求子头
    expect(toHex(frame.subarray(4, 6))).toBe("ff03") // 目标模块 I/O（0x03FF 小端）
    expect(frame[6]).toBe(0x00) // 站号
    expect(toHex(frame.subarray(7, 9))).toBe("0c00") // 数据长 = 命令区 10 + 定时器 2
    expect(toHex(frame.subarray(9, 11))).toBe("1000") // 监视定时器 4s
    expect(toHex(frame.subarray(11, 13))).toBe("0104") // 批量读
    expect(toHex(frame.subarray(13, 15))).toBe("0000") // 子命令 = 字
    expect(toHex(frame.subarray(15, 18))).toBe("640000") // 设备号 100 小端
    expect(frame[18]).toBe(0xa8) // 设备码 D
    expect(toHex(frame.subarray(19, 21))).toBe("0100") // 点数 1
  })

  test("读双字：CDAB 是「字交换」，不是纯大端", async () => {
    const { conn } = fixed(
      binaryDriver,
      [{ id: "d", address: "D100", dataType: "uint32" }],
      binaryResponse({ data: hex("12 34 56 78") }),
    )
    // CDAB：交换两个 16 位字后再按小端读 = 0x5678_1234。
    const sample = await conn.read("d")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x5678_1234)
  })

  test("读位：每字节两点、高半字节在前", async () => {
    const { conn, transport } = fixed(
      binaryDriver,
      [{ id: "b", address: "M0", dataType: "bool", length: 4 }],
      binaryResponse({ data: hex("50 10") }),
    )
    const sample = await conn.read("b")
    expect(sample.quality).toBe("good")
    // 0x50 = 位 1,0；0x10 = 位 1,0 ⇒ 4 点 [1,0,1,0]。
    expect(sample.value).toEqual([true, false, true, false])
    const frame = transport.sent[0]!.frame
    expect(toHex(frame)).toBe("500000ffff03000c00100001040100000000900400")
    expect(toHex(frame.subarray(13, 15))).toBe("0100") // 子命令 = 位
    expect(frame[18]).toBe(0x90) // 设备码 M
    expect(toHex(frame.subarray(19, 21))).toBe("0400") // 点数 4（位）
  })

  test("字设备没有位：D0 按 bool 读报 UNSUPPORTED_ADDRESS", async () => {
    const { conn, transport } = fixed(
      binaryDriver,
      [{ id: "b", address: "D0", dataType: "bool" }],
      binaryResponse({ data: hex("50") }),
    )
    const sample = await conn.read("b")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("UNSUPPORTED_ADDRESS")
    // 用法错误不该把帧发出去。
    expect(transport.sent).toHaveLength(0)
  })

  test("写字：点数是字个数，payload 按 CDAB 重排", async () => {
    const { conn, transport } = fixed(
      binaryDriver,
      [{ id: "w", address: "D100", dataType: "uint16", access: "readwrite" }],
      binaryResponse({ data: new Uint8Array(0) }),
    )
    const sample = await conn.write("w", 0x1234)
    expect(sample.quality).toBe("good")
    const frame = transport.sent[0]!.frame
    // encodeScalar 先写小端 34 12，CDAB 再逐字交换回 12 34 —— 恰好是本用例的期望值。
    expect(toHex(frame)).toBe("500000ffff03000e00100001140000640000a801001234")
    expect(toHex(frame.subarray(11, 13))).toBe("0114") // 批量写
    expect(toHex(frame.subarray(19, 21))).toBe("0100") // 点数 1 字
    expect(toHex(frame.subarray(21))).toBe("1234")
  })

  test("写双字：payload 按 CDAB 逐字交换，不是大端也不是小端", async () => {
    const { conn, transport } = fixed(
      binaryDriver,
      [{ id: "w", address: "D100", dataType: "uint32", access: "readwrite" }],
      binaryResponse({ data: new Uint8Array(0) }),
    )
    await conn.write("w", 0x1234_5678)
    const frame = transport.sent[0]!.frame
    // 小端原始序 78 56 34 12 → 交换两个 16 位字 → 56 78 12 34。
    // 大端（12 34 56 78）与纯小端（78 56 34 12）都与它不同，所以这条能真正分辨字序。
    expect(toHex(frame.subarray(21))).toBe("56781234")
    expect(toHex(frame.subarray(19, 21))).toBe("0200") // 点数 2 字
  })

  test("UDP 入口与 TCP 帧逐字节相同", async () => {
    // 上游 UDP 版命令区少写子命令高字节、长度字段却仍按「命令区 + 2」算，
    // 这个缺陷会让帧自相矛盾；这里钉住「只换传输、不换帧」。
    const udpDriver = melsecDrivers[1]!
    expect(udpDriver.transportKind).toBe("udp")
    const { conn, transport } = fixed(
      udpDriver,
      [{ id: "v", address: "D100", dataType: "uint16" }],
      binaryResponse({ data: hex("12 34") }),
    )
    const sample = await conn.read("v")
    expect(sample.value).toBe(0x1234)
    expect(toHex(transport.sent[0]!.frame)).toBe("500000ffff03000c00100001040000640000a80100")
  })

  test("写位：4 点打包成两个半字节字节", async () => {
    const { conn, transport } = fixed(
      binaryDriver,
      [{ id: "b", address: "M0", dataType: "bool", length: 4, access: "readwrite" }],
      binaryResponse({ data: new Uint8Array(0) }),
    )
    await conn.write("b", [true, false, true, false])
    const frame = transport.sent[0]!.frame
    expect(toHex(frame)).toBe("500000ffff03000e001000011401000000009004001010")
    expect(toHex(frame.subarray(13, 15))).toBe("0100") // 子命令 = 位
    expect(toHex(frame.subarray(19, 21))).toBe("0400") // 点数 4 位
    // 位 0、位 2 置位落在两个字节的高半字节，低半字节保持 0。
    expect(toHex(frame.subarray(21))).toBe("1010")
  })

  test("奇数字节写报 INVALID_VALUE", async () => {
    const { conn, transport } = fixed(
      binaryDriver,
      [{ id: "w", address: "D100", dataType: "byte", length: 3, access: "readwrite" }],
      binaryResponse({ data: new Uint8Array(0) }),
    )
    // 三菱只能整字写，3 字节意味着最后一字只写了一半。
    const sample = await conn.write("w", [1, 2, 3])
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("INVALID_VALUE")
    expect(transport.sent).toHaveLength(0)
  })

  test("station 前缀写进站号字节", async () => {
    const { conn, transport } = fixed(
      binaryDriver,
      [{ id: "v", address: "station=2;D100", dataType: "uint16" }],
      binaryResponse({ data: hex("12 34") }),
    )
    await conn.read("v")
    const frame = transport.sent[0]!.frame
    expect(frame[6]).toBe(0x02)
    // 其余字节不受站号影响。
    expect(toHex(frame)).toBe("500000ffff03020c00100001040000640000a80100")
  })

  test("结束码非 0 → DEVICE_ERROR", async () => {
    const { conn } = fixed(
      binaryDriver,
      [{ id: "v", address: "D100", dataType: "uint16" }],
      // 结束码 0xC059 = 设备明确拒绝（这里借「无此设备号」的写法）。
      binaryResponse({ data: hex("12 34"), endCode: 0xc059 }),
    )
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.value).toBeUndefined()
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    expect(sample.error?.message).toContain("C059")
    expect(sample.error?.detail?.endCode).toBe(0xc059)
  })

  test("响应数据短于请求 → PROTOCOL_ERROR", async () => {
    // 读 4 字节（uint32）但设备只回 2 字节：帧本身自洽，值却不够解。
    const { conn } = fixed(
      binaryDriver,
      [{ id: "d", address: "D100", dataType: "uint32" }],
      binaryResponse({ data: hex("12 34") }),
    )
    const sample = await conn.read("d")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("PROTOCOL_ERROR")
  })

  test("帧被截断（短于声明长度）→ PROTOCOL_ERROR", async () => {
    const full = binaryResponse({ data: hex("12 34") })
    const { conn } = fixed(
      binaryDriver,
      [{ id: "v", address: "D100", dataType: "uint16" }],
      full.subarray(0, full.length - 1),
    )
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("PROTOCOL_ERROR")
  })

  test("响应子头不是 D0 00 → PROTOCOL_ERROR", async () => {
    const bad = binaryResponse({ data: hex("12 34") })
    bad[0] = 0xd4
    const { conn } = fixed(binaryDriver, [{ id: "v", address: "D100", dataType: "uint16" }], bad)
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("PROTOCOL_ERROR")
  })
})

describe("三菱 MC 3E ASCII 帧", () => {
  test("请求是 ASCII 十六进制文本", async () => {
    const { conn, transport } = fixed(
      asciiDriver,
      [{ id: "v", address: "D100", dataType: "uint16" }],
      asciiResponse({ dataHex: "1234" }),
    )
    const sample = await conn.read("v")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x1234)

    const frame = transport.sent[0]!.frame
    const text = String.fromCharCode(...frame)
    // 数值字段按正常十六进制写法展开（不像二进制那样小端倒序），数据长按字符数计。
    expect(text).toBe("500000FF03FF000018001001040000640000A80100")
    expect(frame).toHaveLength(42)
  })

  test("响应按 ASCII 十六进制解析，位读同样走半字节", async () => {
    const { conn } = fixed(
      asciiDriver,
      [{ id: "b", address: "M0", dataType: "bool", length: 4 }],
      asciiResponse({ dataHex: "5010" }),
    )
    const sample = await conn.read("b")
    expect(sample.quality).toBe("good")
    expect(sample.value).toEqual([true, false, true, false])
  })

  test("ASCII 结束码非 0 → DEVICE_ERROR", async () => {
    const { conn } = fixed(
      asciiDriver,
      [{ id: "v", address: "D100", dataType: "uint16" }],
      asciiResponse({ dataHex: "1234", endCode: 0x00c1 }),
    )
    const sample = await conn.read("v")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("DEVICE_ERROR")
    expect(sample.error?.detail?.endCode).toBe(0x00c1)
  })
})

describe("半字节打包", () => {
  test("unpackNibbles 高半字节在前", () => {
    expect(Array.from(unpackNibbles(hex("50"), 2))).toEqual([1, 0])
    expect(Array.from(unpackNibbles(hex("5A"), 2))).toEqual([1, 1])
    // 位号奇偶决定取哪一半：第 1 点取低半字节。
    expect(Array.from(unpackNibbles(hex("01"), 2))).toEqual([0, 1])
  })

  test("多字节按「每字节两点」推进", () => {
    expect(Array.from(unpackNibbles(hex("10 01"), 4))).toEqual([1, 0, 0, 1])
    // 末字节后半不存在时按 0 处理，不能越界读成 undefined。
    expect(Array.from(unpackNibbles(hex("10"), 3))).toEqual([1, 0, 0])
  })

  test("packNibbles 与 unpackNibbles 互逆，奇数点补 0 半字节", () => {
    for (const bits of [[1, 0, 1, 0], [1], [0, 1, 1, 0, 1], [1, 1, 1, 1, 1, 1, 1, 1]]) {
      const packed = packNibbles(Uint8Array.from(bits))
      expect(packed).toHaveLength(Math.ceil(bits.length / 2))
      expect(Array.from(unpackNibbles(packed, bits.length))).toEqual(bits)
    }
    // 奇数点：末字节只占高半字节，低半字节留 0。
    expect(toHex(packNibbles(Uint8Array.from([1, 0, 1])))).toBe("1010")
    expect(toHex(packNibbles(Uint8Array.from([1, 1, 1, 1, 1])))).toBe("111110")
    expect(toHex(packNibbles(new Uint8Array(0)))).toBe("")
  })
})
