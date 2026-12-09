import { describe, expect, test } from "bun:test"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { PlcError } from "../shared/errors.ts"
import type { PlcTag } from "../shared/tag.ts"
import { FakeTransport, toHex } from "./fake-transport.ts"
import { createStubDriver } from "./stub-driver.ts"

/** 一条挂假传输的测试连接；`transport` 只用来喂断线事件，帧不进驱动。 */
function makeConnection(options: {
  tags?: PlcTag[]
  unit?: "byte" | "word" | "bit"
  maxBytesPerRequest?: number
  reconnect?: boolean
  dataFormat?: "ABCD" | "BADC" | "CDAB" | "DCBA"
  zeroBased?: boolean
  station?: number
  defaultDataFormat?: "ABCD" | "BADC" | "CDAB" | "DCBA"
  omitAddressUnit?: boolean
}) {
  const stub = createStubDriver({
    unit: options.unit,
    ...(options.maxBytesPerRequest === undefined
      ? {}
      : { maxBytesPerRequest: options.maxBytesPerRequest }),
    ...(options.defaultDataFormat === undefined
      ? {}
      : { defaultDataFormat: options.defaultDataFormat }),
    ...(options.omitAddressUnit === undefined ? {} : { omitAddressUnit: options.omitAddressUnit }),
  })
  const transport = new FakeTransport(() => undefined)
  const connection = new PlcConnectionImpl({
    id: "stub-1",
    driver: stub.driver,
    transport,
    ...(options.tags === undefined ? {} : { tags: options.tags }),
    ...(options.unit === undefined ? {} : {}),
    ...(options.reconnect === undefined ? {} : { reconnect: options.reconnect }),
    ...(options.dataFormat === undefined ? {} : { dataFormat: options.dataFormat }),
    ...(options.zeroBased === undefined ? {} : { zeroBased: options.zeroBased }),
    ...(options.station === undefined ? {} : { station: options.station }),
  })
  return { connection, sessions: stub.sessions, behavior: stub.behavior, transport }
}

describe("状态机", () => {
  test("idle → connecting → ready，重复 connect 不重建会话", async () => {
    const { connection, sessions, transport } = makeConnection({})
    expect(connection.state).toBe("idle")
    const first = connection.connect()
    // 建链是异步的：这一刻仍在 connecting，不能提前显示 ready。
    expect(connection.state).toBe("connecting")
    await first
    expect(connection.state).toBe("ready")
    expect(transport.opens).toBe(1)
    expect(sessions).toHaveLength(1)
    // 已 ready 时再 connect 必须是 no-op：第二条会话会让 DA1/事务号从头开始。
    await connection.connect()
    expect(sessions).toHaveLength(1)
    expect(transport.opens).toBe(1)
  })

  test("并发 connect 共用同一次建链（不会开两个 socket）", async () => {
    const { connection, sessions, transport } = makeConnection({})
    await Promise.all([connection.connect(), connection.connect(), connection.connect()])
    expect(transport.opens).toBe(1)
    expect(sessions).toHaveLength(1)
    expect(connection.state).toBe("ready")
  })

  test("建链失败：状态回 idle、socket 关掉、错误分类是 CONNECT_FAILED", async () => {
    const { driver } = createStubDriver({})
    const transport = new FakeTransport(() => undefined)
    transport.open = async () => {
      throw new PlcError({ code: "CONNECT_FAILED", message: "拒绝连接" })
    }
    const connection = new PlcConnectionImpl({ id: "x", driver, transport })
    await expect(connection.connect()).rejects.toThrow(/拒绝连接/u)
    expect(connection.state).toBe("idle")
    expect(transport.isOpen()).toBe(false)
    // 失败后还能重试：这不是终态。
    transport.open = async () => {}
    await connection.connect()
    expect(connection.state).toBe("ready")
  })

  test("建链期间被 close()：不回到 ready，抛 CLOSED，且 closed 是终态", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { driver } = createStubDriver({ connectGate: gate })
    const transport = new FakeTransport(() => undefined)
    const connection = new PlcConnectionImpl({ id: "race", driver, transport })

    const connecting = connection.connect()
    expect(connection.state).toBe("connecting")
    const closing = connection.close()
    release()

    await expect(connecting).rejects.toThrow(/关闭/u)
    await closing
    expect(connection.state).toBe("closed")
    expect(transport.isOpen()).toBe(false)
    // closed 之后既不能重新建链，也不能默默读出一个值。
    await expect(connection.connect()).rejects.toThrow(/连接已关闭/u)
    const sample = await connection.read({ address: "D0", dataType: "uint16" })
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("CLOSED")
  })

  test("链路断掉且 reconnect:false → 下次读是 bad/NOT_CONNECTED，不会自己重连", async () => {
    const { connection, sessions, behavior, transport } = makeConnection({
      reconnect: false,
      tags: [{ id: "d0", address: "D0", dataType: "uint16" }],
    })
    behavior.respond = () => Uint8Array.of(0x00, 0x2a)
    expect((await connection.read("d0")).value).toBe(42)
    expect(connection.state).toBe("ready")

    transport.drop()
    expect(connection.state).toBe("degraded")
    const sample = await connection.read("d0")
    expect(sample.quality).toBe("bad")
    expect(sample.error?.code).toBe("NOT_CONNECTED")
    expect(sessions).toHaveLength(1)
  })

  test("链路断掉且 reconnect:true → 下次读惰性重连一次，state 回 ready", async () => {
    const { connection, sessions, behavior, transport } = makeConnection({
      tags: [{ id: "d0", address: "D0", dataType: "uint16" }],
    })
    behavior.respond = () => Uint8Array.of(0x00, 0x01)
    await connection.read("d0")

    transport.drop()
    expect(connection.state).toBe("degraded")

    const sample = await connection.read("d0")
    expect(sample.quality).toBe("good")
    expect(connection.state).toBe("ready")
    expect(sessions).toHaveLength(2)
    expect(sessions[0]!.closes).toBe(0)
  })

  test("读操作抛 CONNECTION_LOST：本次是 bad，下一次自动重连", async () => {
    const { connection, sessions, behavior } = makeConnection({
      tags: [{ id: "d0", address: "D0", dataType: "uint16" }],
    })
    behavior.failNextRead = new PlcError({ code: "CONNECTION_LOST", message: "对端 RST" })
    const failed = await connection.read("d0")
    expect(failed.quality).toBe("bad")
    expect(failed.error?.code).toBe("CONNECTION_LOST")
    expect(connection.state).toBe("degraded")

    const ok = await connection.read("d0")
    expect(ok.quality).toBe("good")
    expect(sessions).toHaveLength(2)
  })

  test("close 之后状态是 closed，重复 close 不抛", async () => {
    const { connection, sessions, transport } = makeConnection({})
    await connection.connect()
    await connection.close()
    expect(connection.state).toBe("closed")
    expect(sessions[0]!.closes).toBe(1)
    expect(transport.closes).toBe(1)
    await connection.close()
    expect(connection.state).toBe("closed")
  })
})

describe("串行与顺序", () => {
  test("并发读被通信锁串行化（同一时刻只有一条在途）", async () => {
    const { connection, sessions, behavior } = makeConnection({
      tags: [
        { id: "a", address: "D0", dataType: "uint16" },
        { id: "b", address: "D1", dataType: "uint16" },
        { id: "c", address: "D2", dataType: "uint16" },
      ],
    })
    behavior.respond = (request) => Uint8Array.of(0x00, request.address.offset)
    const [a, b, c] = await Promise.all([
      connection.read("a"),
      connection.read("b"),
      connection.read("c"),
    ])
    expect([a.value, b.value, c.value]).toEqual([0, 1, 2])
    // 关键断言：没有锁时三条读会在 `tick()` 处重叠，maxInFlight 会变成 3。
    expect(sessions[0]!.maxInFlight).toBe(1)
    // 入参顺序决定出参顺序，不随调度乱序。
    expect(sessions[0]!.reads.map((request) => request.address.offset)).toEqual([0, 1, 2])
  })

  test("readMany 保序，单点失败不影响后续点", async () => {
    const { connection, sessions, behavior } = makeConnection({
      tags: [
        { id: "a", address: "D0", dataType: "uint16" },
        { id: "b", address: "D1", dataType: "uint16" },
        { id: "c", address: "D2", dataType: "uint16" },
      ],
    })
    behavior.respond = (request) => {
      if (request.address.offset === 1) {
        throw new PlcError({ code: "DEVICE_ERROR", message: "第 1 号寄存器拒绝" })
      }
      return Uint8Array.of(0x12, 0x34)
    }
    const samples = await connection.readMany(["a", "b", "c"])
    expect(samples.map((sample) => sample.tagId)).toEqual(["a", "b", "c"])
    expect(samples.map((sample) => sample.quality)).toEqual(["good", "bad", "good"])
    expect(samples[1]!.error?.code).toBe("DEVICE_ERROR")
    // 失败点没有把后续点一起拖垮：三条请求都发出去了。
    expect(sessions[0]!.reads).toHaveLength(3)
  })

  test("readMany 一次会话批量调用完成，顺序与入参一致", async () => {
    const { connection, sessions, behavior } = makeConnection({
      tags: [
        { id: "a", address: "D0", dataType: "uint16" },
        { id: "b", address: "D1", dataType: "uint16" },
        { id: "c", address: "D2", dataType: "uint16" },
      ],
    })
    behavior.respond = (request) => Uint8Array.of(0x00, request.address.offset)
    const samples = await connection.readMany(["a", "b", "c"])
    expect(samples.map((sample) => sample.value)).toEqual([0, 1, 2])
    expect(sessions[0]!.batchReads).toHaveLength(1)
    expect(sessions[0]!.batchReads[0]).toHaveLength(3)
  })

  test("writeMany 一次会话批量调用完成，逐项返回写入结果", async () => {
    const { connection, sessions } = makeConnection({
      tags: [
        { id: "a", address: "D0", dataType: "uint16", access: "write" },
        { id: "b", address: "D1", dataType: "uint16", access: "write" },
      ],
    })
    const samples = await connection.writeMany([
      { target: "a", value: 1 },
      { target: "b", value: 2 },
    ])
    expect(samples.map((sample) => sample.quality)).toEqual(["good", "good"])
    expect(samples.map((sample) => sample.value)).toEqual([1, 2])
    expect(sessions[0]!.batchWrites).toHaveLength(1)
    expect(sessions[0]!.batchWrites[0]).toHaveLength(2)
  })
})

describe("分段读取与地址单位", () => {
  test("字单位地址按寄存器推进，不是按字节加 240", async () => {
    const { connection, sessions, behavior } = makeConnection({
      unit: "word",
      maxBytesPerRequest: 4,
      tags: [{ id: "block", address: "D100", dataType: "uint16", length: 6 }],
    })
    // 6 个 uint16 = 12 字节；单帧 4 字节 = 2 个寄存器 ⇒ 3 段：D100 / D102 / D104。
    behavior.respond = (request) => {
      const base = request.address.offset
      const out = new Uint8Array(request.bytes)
      for (let index = 0; index < request.bytes / 2; index += 1) {
        const value = base + index
        out[index * 2] = (value >>> 8) & 0xff
        out[index * 2 + 1] = value & 0xff
      }
      return out
    }
    const sample = await connection.read("block")
    expect(sample.quality).toBe("good")
    expect(sample.value).toEqual([100, 101, 102, 103, 104, 105])
    expect(sessions[0]!.reads.map((request) => request.address.offset)).toEqual([100, 102, 104])
    expect(sessions[0]!.reads.map((request) => request.bytes)).toEqual([4, 4, 4])
  })

  test("字节单位地址按字节推进（S7 的 DBB 语义）", async () => {
    const { connection, sessions, behavior } = makeConnection({
      unit: "byte",
      maxBytesPerRequest: 4,
      tags: [{ id: "blob", address: "D10", dataType: "byte", length: 10 }],
    })
    behavior.respond = (request) =>
      Uint8Array.from({ length: request.bytes }, (_, index) => request.address.offset + index)
    const sample = await connection.read("blob")
    expect(sample.value).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19])
    // 4 / 4 / 2：最后一段不足上限，不能补齐到 4（补出来的字节设备根本不存在）。
    expect(sessions[0]!.reads.map((request) => request.address.offset)).toEqual([10, 14, 18])
    expect(sessions[0]!.reads.map((request) => request.bytes)).toEqual([4, 4, 2])
  })

  test("未声明 addressUnit 的驱动按字节推进（兜底不是不切段）", async () => {
    const { connection, sessions, behavior } = makeConnection({
      omitAddressUnit: true,
      maxBytesPerRequest: 2,
      tags: [{ id: "words", address: "D0", dataType: "uint16", length: 2 }],
    })
    behavior.respond = (request) => new Uint8Array(request.bytes)
    await connection.read("words")
    expect(sessions[0]!.reads.map((request) => request.address.offset)).toEqual([0, 2])
  })

  test("位单位地址的位读跨段：offset 按位推进（三菱 M0 这类）", async () => {
    const { connection, sessions, behavior } = makeConnection({
      unit: "bit",
      maxBytesPerRequest: 2,
      tags: [{ id: "bits", address: "D0", dataType: "bool", length: 5 }],
    })
    // 应答按「绝对位号」给值：段偏移写错时值立刻对不上，不会两边一起错而假绿。
    behavior.respond = (request) =>
      Uint8Array.from({ length: request.bytes }, (_, i) => (request.address.offset + i) % 2)
    const sample = await connection.read("bits")
    expect(sample.value).toEqual([false, true, false, true, false])
    // 5 位、每段 2 位 ⇒ 0 / 2 / 4。
    expect(sessions[0]!.reads.map((request) => request.address.offset)).toEqual([0, 2, 4])
    expect(sessions[0]!.reads.map((request) => request.bytes)).toEqual([2, 2, 1])
    expect(sessions[0]!.reads.every((request) => request.bit)).toBe(true)
  })

  test("字节单位地址的位读跨段：段内先推进 bit，跨字节才进 offset", async () => {
    const { connection, sessions, behavior } = makeConnection({
      unit: "byte",
      maxBytesPerRequest: 2,
      // S7 的 DB1.DBX1.6：offset 是字节号、bit 是字节内位号，读 5 位要跨两次字节边界。
      tags: [{ id: "dbx", address: "D1.6", dataType: "bool", length: 5 }],
    })
    const absoluteBit = (offset: number, bit: number): number => offset * 8 + bit
    behavior.respond = (request) => {
      const start = absoluteBit(request.address.offset, request.address.bit ?? 0)
      return Uint8Array.from({ length: request.bytes }, (_, i) => (start + i) % 2)
    }
    const sample = await connection.read("dbx")
    // 绝对位号 14 起：14 偶 → false，15 奇 → true，依此类推。
    expect(sample.value).toEqual([false, true, false, true, false])
    expect(
      sessions[0]!.reads.map((request) => [
        request.address.offset,
        request.address.bit,
        request.bytes,
      ]),
    ).toEqual([
      [1, 6, 2],
      [2, 0, 2],
      [2, 2, 1],
    ])
  })

  test("单段读取不发多余请求（等于上限时也不切）", async () => {
    const { connection, sessions, behavior } = makeConnection({
      maxBytesPerRequest: 4,
      tags: [{ id: "one", address: "D0", dataType: "uint32" }],
    })
    behavior.respond = () => Uint8Array.of(0x12, 0x34, 0x56, 0x78)
    await connection.read("one")
    expect(sessions[0]!.reads).toHaveLength(1)
  })
})

describe("写入校验", () => {
  test("未声明 access 的点位不能写（临时点位也一样）", async () => {
    const { connection, sessions } = makeConnection({
      tags: [{ id: "ro", address: "D0", dataType: "uint16" }],
    })
    await expect(connection.write("ro", 1)).rejects.toThrow(/未声明可写/u)
    await expect(connection.write({ address: "D1", dataType: "uint16" }, 1)).rejects.toThrow(
      /未声明可写/u,
    )
    // 连会话都不该建：这类拒绝发生在任何 IO 之前。
    expect(sessions).toHaveLength(0)
  })

  test("access: write 的点位可写，payload 按点位字节序编码", async () => {
    const { connection, sessions } = makeConnection({
      tags: [{ id: "rw", address: "D0", dataType: "uint16", access: "readwrite" }],
    })
    const sample = await connection.write("rw", 0x1234)
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(0x1234)
    expect(sessions[0]!.writes).toHaveLength(1)
    // ABCD（大端）：0x1234 → 12 34。
    expect(toHex(sessions[0]!.writes[0]!.payload)).toBe("1234")
    expect(sessions[0]!.writes[0]!.bytes).toBe(2)
  })

  test("连接级 dataFormat 覆盖驱动默认值", async () => {
    const { connection, sessions } = makeConnection({
      defaultDataFormat: "ABCD",
      dataFormat: "DCBA",
      tags: [{ id: "w", address: "D0", dataType: "uint16", access: "write" }],
    })
    await connection.write("w", 0x1234)
    expect(toHex(sessions[0]!.writes[0]!.payload)).toBe("3412")
  })

  test("点位级 dataFormat 又覆盖连接级", async () => {
    const { connection, sessions } = makeConnection({
      dataFormat: "DCBA",
      tags: [{ id: "w", address: "D0", dataType: "uint16", access: "write", dataFormat: "ABCD" }],
    })
    await connection.write("w", 0x1234)
    expect(toHex(sessions[0]!.writes[0]!.payload)).toBe("1234")
  })

  test("bool 点位写入个数必须等于声明长度", async () => {
    const { connection, sessions } = makeConnection({
      tags: [{ id: "b", address: "D0.0", dataType: "bool", length: 3, access: "write" }],
    })
    await expect(connection.write("b", [true, false])).rejects.toThrow(/声明 3 位/u)
    expect(sessions).toHaveLength(0)
    await connection.write("b", [true, false, true])
    expect(toHex(sessions[0]!.writes[0]!.payload)).toBe("010001")
  })

  test("string 点位写入长度必须等于声明字节数", async () => {
    const { connection, sessions } = makeConnection({
      tags: [{ id: "s", address: "D0", dataType: "string", length: 4, access: "write" }],
    })
    await expect(connection.write("s", "abc")).rejects.toThrow(/声明 4 字节/u)
    await connection.write("s", "abcd")
    expect(toHex(sessions[0]!.writes[0]!.payload)).toBe("61626364")
  })

  test("bytes 点位写入长度必须等于声明字节数，且必须是 Uint8Array", async () => {
    const { connection, sessions } = makeConnection({
      tags: [{ id: "raw", address: "D0", dataType: "bytes", length: 2, access: "write" }],
    })
    await expect(connection.write("raw", "ab")).rejects.toThrow(/Uint8Array/u)
    await expect(connection.write("raw", Uint8Array.of(1, 2, 3))).rejects.toThrow(/声明 2 字节/u)
    await connection.write("raw", Uint8Array.of(0xaa, 0xbb))
    expect(toHex(sessions[0]!.writes[0]!.payload)).toBe("aabb")
  })

  test("数值写入超出类型范围 → INVALID_VALUE，报文一条都不发", async () => {
    const { connection, sessions } = makeConnection({
      tags: [{ id: "w", address: "D0", dataType: "uint16", access: "write" }],
    })
    await expect(connection.write("w", 70000)).rejects.toThrow(/超出范围/u)
    expect(sessions).toHaveLength(0)
  })

  test("写入超过单帧上限 → UNSUPPORTED_OPERATION（不静默截断）", async () => {
    const { connection, sessions } = makeConnection({
      maxBytesPerRequest: 2,
      tags: [{ id: "w", address: "D0", dataType: "bytes", length: 4, access: "write" }],
    })
    // 写没有分段可回滚，超出上限必须在发报文前抛给调用方（不是 bad 样本）。
    await expect(connection.write("w", Uint8Array.of(1, 2, 3, 4))).rejects.toThrow(/超过/u)
    expect(sessions).toHaveLength(0)
  })

  test("驱动不支持写时明确拒绝，而不是发一条注定被拒的帧", async () => {
    const { driver } = createStubDriver({ capabilities: { write: false } })
    const connection = new PlcConnectionImpl({
      id: "ro-driver",
      driver,
      transport: new FakeTransport(() => undefined),
      tags: [{ id: "w", address: "D0", dataType: "uint16", access: "write" }],
    })
    await expect(connection.write("w", 1)).rejects.toThrow(/不支持写入/u)
  })
})

describe("点位解析与用法错误", () => {
  test("未注册的字符串目标 → NOT_FOUND（不猜类型）", async () => {
    const { connection } = makeConnection({})
    await expect(connection.read("nope")).rejects.toThrow(/未注册的点位/u)
  })

  test("非法 tagLength（0 / 非整数）直接报 INVALID_VALUE", async () => {
    const { connection } = makeConnection({})
    await expect(connection.read({ address: "D0", dataType: "uint16", length: 0 })).rejects.toThrow(
      /length 必须是正整数/u,
    )
    await expect(
      connection.read({ address: "D0", dataType: "uint16", length: 1.5 }),
    ).rejects.toThrow(/length 必须是正整数/u)
  })

  test("地址语法错抛 INVALID_ADDRESS（用法错误不转成 bad 样本）", () => {
    const { connection } = makeConnection({})
    expect(() => connection.parseAddress("ZZZ")).toThrow(PlcError)
    expect(connection.parseAddress("D100").offset).toBe(100)
  })

  test("驱动不支持位读时 bool 点位明确报 UNSUPPORTED_ADDRESS", async () => {
    const { connection } = makeConnection({})
    void connection
    const { driver } = createStubDriver({ capabilities: { bitRead: false } })
    const noBit = new PlcConnectionImpl({
      id: "no-bit",
      driver,
      transport: new FakeTransport(() => undefined),
      tags: [{ id: "b", address: "D0.0", dataType: "bool" }],
    })
    await expect(noBit.read("b")).rejects.toThrow(/不支持位读/u)
  })

  test("scale / bias 在读上正向换算、在写上反向换算", async () => {
    const { connection, sessions, behavior } = makeConnection({
      tags: [
        { id: "t", address: "D0", dataType: "int16", scale: 0.1, bias: 5, access: "readwrite" },
      ],
    })
    // 原始 100 → 100 × 0.1 + 5 = 15
    behavior.respond = () => Uint8Array.of(0x00, 0x64)
    expect((await connection.read("t")).value).toBeCloseTo(15, 6)
    await connection.write("t", 15)
    // 反向：(15 − 5) / 0.1 = 100
    expect(toHex(sessions[0]!.writes[0]!.payload)).toBe("0064")
  })

  test("样本带 tagId / 地址原文 / ISO 时间戳", async () => {
    const { connection, behavior } = makeConnection({
      tags: [{ id: "line1.speed", address: "D7", dataType: "uint16" }],
    })
    behavior.respond = () => Uint8Array.of(0x00, 0x01)
    const sample = await connection.read("line1.speed")
    expect(sample.tagId).toBe("line1.speed")
    // 地址回显必须是用户写的原文，不是重新拼装过的规范形式。
    expect(sample.address).toBe("D7")
    expect(Number.isNaN(Date.parse(sample.timestamp))).toBe(false)
  })

  test("registerTags 运行期可加点位，后注册覆盖同名", async () => {
    const { connection, sessions, behavior } = makeConnection({})
    connection.registerTags([{ id: "late", address: "D1", dataType: "uint16" }])
    behavior.respond = () => Uint8Array.of(0x00, 0x09)
    expect((await connection.read("late")).value).toBe(9)
    connection.registerTags([{ id: "late", address: "D2", dataType: "uint16" }])
    expect(connection.tags.get("late")?.address).toBe("D2")
    await connection.read("late")
    expect(sessions[0]!.reads.at(-1)?.address.offset).toBe(2)
  })
})
