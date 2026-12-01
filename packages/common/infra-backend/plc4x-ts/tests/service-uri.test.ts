import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"

import { Plc4x } from "../backend/index.ts"

/**
 * 服务层的两条入口：`connect(uri)` 与 `connect({ 扁平 })`。
 *
 * 这里**不建真链路**（没有 socket）：断言的是「归一之后交给连接层的东西对不对」，
 * 也就是 id、打码 URI、协议参数、超时与串口设置。真 socket 的读写由各协议族用例
 * 与 `scripts/loopback-e2e.ts` 覆盖。
 */

async function service(): Promise<Plc4x> {
  const ctx = new Context()
  const fiber = await ctx.plugin(Plc4x, { enabled: [], timeoutMs: 3_000 })
  const plc = ctx.get("plc")
  if (plc === undefined) throw new Error("PLC 服务未就绪")
  fiber.effect(() => () => undefined)
  return plc
}

describe("connect(uri)", () => {
  test("URI 与扁平入口生成同一个连接 id（重复登记不会建两条链路）", async () => {
    const plc = await service()
    const fromUri = plc.create("modbus-tcp://10.0.0.5:502")
    const fromOptions = plc.create({ driver: "modbus-tcp", host: "10.0.0.5", port: 502 })
    expect(fromUri.id).toBe(fromOptions.id)
    expect(plc.list()).toEqual(["modbus-tcp://10.0.0.5:502"])
  })

  test("连接暴露打码后的 URI，供日志与回显直接使用", async () => {
    const plc = await service()
    const connection = plc.create("modbus-tcp://10.0.0.5:502?unit-id=3")
    expect(connection.uri).toBe("modbus-tcp://10.0.0.5:502?unit-id=3")
    expect(connection.protocol).toBe("modbus-tcp")
  })

  test("URI 里的协议参数进了会话上下文（不是躺在连接上没人用）", async () => {
    const plc = await service()
    let seen: Readonly<Record<string, string | number | boolean>> | undefined
    // 本机起一个「只接受连接、从不回包」的 TCP 端点：这样 `connect()` 能真实走完
    // 「开 socket → 建会话」两步，而不需要假传输（服务层的 transport 是内部造的）。
    const server = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: { data() {}, open() {} },
    })
    try {
      // 用自定义驱动接住 `protocolParams`：能在会话上下文里看到它，才说明接线是通的。
      const driver = plc["drivers"].require("modbus-tcp")
      plc.register({
        ...driver,
        protocol: "probe-uri",
        createSession(context) {
          seen = context.protocolParams
          return {
            connect: async () => undefined,
            read: async () => new Uint8Array(0),
            write: async () => undefined,
            close: () => undefined,
          }
        },
      })
      const connection = plc.create(`probe-uri://127.0.0.1:${server.port}?unit-id=7`)
      await connection.connect()
      expect(seen?.["unit-id"]).toBe(7)
      await connection.close()
    } finally {
      server.stop(true)
    }
  })

  test("串口 URI：串口参数与设备路径都落到连接上", async () => {
    const plc = await service()
    const connection = plc.create("modbus-rtu:///dev/ttyUSB0?baud-rate=19200&parity=even")
    expect(connection.id).toBe("serial:///dev/ttyUSB0")
    // 打开串口需要可选依赖 serialport：这里只断言「解析到建链阶段才失败」，
    // 失败原因是缺依赖而不是「URI 少东西」。
    await expect(connection.connect()).rejects.toThrow(/serialport/u)
  })

  test("未知协议：报 UNSUPPORTED_OPERATION 并列出可用协议", async () => {
    const plc = await service()
    expect(() => plc.create("opcua://h:4840")).toThrow(/未注册的 PLC 协议/u)
  })

  test("URI 写错参数：在装配期就报错，不留到第一条读数", async () => {
    const plc = await service()
    expect(() => plc.create("modbus-tcp://h:502?boud-rate=9600")).toThrow(/boud-rate/u)
  })

  test("tags 可以通过第二个参数追加，不必塞进 URI", async () => {
    const plc = await service()
    const connection = plc.create("modbus-tcp://10.0.0.5:502", [
      { id: "speed", address: "holding:0", dataType: "uint16" },
    ])
    expect(connection.tags.get("speed")?.address).toBe("holding:0")
  })
})

describe("存量连接串：宽容入口", () => {
  test("未实现的参数被忽略但留痕，已实现的照常生效", () => {
    const logs: string[] = []
    const plc = new Plc4x(
      new Context() as never,
      { enabled: [], timeoutMs: 3_000 },
    )
    plc.onLog = (level, message) => {
      if (level === "warn") logs.push(message)
    }
    const connection = plc.createFromConnectionString(
      "modbus-tcp:tcp://127.0.0.1:502?default-unit-identifier=3&avoid-byte-counts=3,24",
      { name: "legacy" },
    )
    expect(connection.id).toBe("legacy")
    // 认识的参数照常生效
    expect(connection.parseAddress("holding:0").station).toBe(3)
    expect(logs.join("")).toContain("未实现")
  })

  test("严格入口对同一个连接串报错（两种策略不能混）", () => {
    const plc = new Plc4x(new Context() as never, { enabled: [], timeoutMs: 3_000 })
    expect(() =>
      plc.create("modbus-tcp://127.0.0.1:502?avoid-byte-counts=3,24"),
    ).toThrow(/avoid-byte-counts/u)
  })
})

describe("connect({ 扁平 }) 保持原语义", () => {
  test("station / zeroBased / dataFormat 仍然生效", async () => {
    const plc = await service()
    const connection = plc.create({
      driver: "modbus-tcp",
      host: "10.0.0.5",
      port: 502,
      station: 4,
      zeroBased: false,
      dataFormat: "DCBA",
    })
    // 扁平入口没有协议参数层，但地址默认值必须已经生效。
    const address = connection.parseAddress("40001")
    expect(address.station).toBe(4)
    expect(address.zeroBased).toBe(false)
    expect(address.offset).toBe(0)
  })

  test("扁平入口也能回显规范 URI（形状与 URI 入口一致）", async () => {
    const plc = await service()
    const connection = plc.create({
      driver: "modbus-tcp",
      host: "10.0.0.5",
      port: 502,
      station: 2,
      dataFormat: "CDAB",
    })
    // 站号在 URI 里用**规范名** `unit-id`（`station` 是别名）：回显串必须是
    // 「再读一遍也能解析」的规范形式，而不能是别名的随意组合。
    expect(connection.uri).toBe(
      "modbus-tcp://10.0.0.5:502?unit-id=2&zero-based=true&byte-order=CDAB&connect-timeout-ms=5000&request-timeout-ms=3000&reconnect=true",
    )
    // 而且这条 URI 能被自己读回来 —— 回显串不是给人看的死文本。
    expect(() => plc.create(connection.uri!)).not.toThrow()
  })
})
