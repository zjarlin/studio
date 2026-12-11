import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"

import { Plc4x } from "../backend/index.ts"
import { formatPlcUri, parsePlcUriShape } from "../shared/uri.ts"

/**
 * 入口串的四种真实形状。
 *
 * 这四条都不是「设计上应该支持」的推断，而是本仓会真的出现的字符串：
 * 前端驱动目录复制出来的 `plc4x:*`、Kotlin 时期存进库里的 `fins:udp://`、
 * 双栈现场的 `[::1]`、以及将来 OPC UA 那种带凭据的串。它们此前各有一条静默失败路径
 * （报「未注册的 PLC 协议：plc4x」/「协议与驱动不一致」/「不是合法的 URL」/凭据明文进日志）。
 */

async function service(): Promise<{ plc: Plc4x; dispose: () => Promise<void> }> {
  const ctx = new Context()
  const fiber = await ctx.plugin(Plc4x, { enabled: [], timeoutMs: 3_000 })
  const plc = ctx.get("plc")
  if (plc === undefined) throw new Error("PLC 服务未就绪")
  return { plc, dispose: async () => fiber.dispose() }
}

describe("plc4x: 命名空间前缀", () => {
  test("`plc4x:s7://…` 查到的是合并后的 siemens-s7-200smart，而不是报「未注册 plc4x」", async () => {
    const { plc, dispose } = await service()
    const connection = plc.create("plc4x:s7://10.0.0.5:102?remote-rack=0&remote-slot=1")
    expect(connection.protocol).toBe("siemens-s7-200smart")
    // 原文保留：这条串来自数据库/驱动目录，回显不能改写成另一种写法。
    expect(connection.uri).toBe("plc4x:s7://10.0.0.5:102?remote-rack=0&remote-slot=1")
    expect(connection.parseAddress("DB1.DBW0").offset).toBe(0)
    await dispose()
  })

  test("形状层也认这个前缀：协议段是 s7、不是 plc4x", () => {
    const shape = parsePlcUriShape("plc4x:modbus-tcp://10.0.0.5:502?unit-id=1")
    expect(shape.protocol).toBe("modbus-tcp")
    expect(shape.transport).toBe("")
    expect(shape.host).toBe("10.0.0.5")
  })
})

describe("存量式两段写法：传输段决定变体", () => {
  test("`fins:udp://…` 落到 omron-fins-udp（不是 TCP 变体再报错）", async () => {
    const { plc, dispose } = await service()
    expect(plc.create("fins:udp://10.0.0.5:9600?da1=1").protocol).toBe("omron-fins-udp")
    expect(plc.create("fins:tcp://10.0.0.5:9600").protocol).toBe("omron-fins-tcp")
    await dispose()
  })

  test("`melsec:udp://…`、`modbus:serial://…` 同样按传输段选变体", async () => {
    const { plc, dispose } = await service()
    expect(plc.create("melsec:udp://10.0.0.5:6000").protocol).toBe("melsec-mc-udp")
    expect(plc.create("modbus:serial:///dev/ttyUSB0").protocol).toBe("modbus-rtu")
    await dispose()
  })

  test("真配错仍然拦：`modbus-rtu:tcp://` 是串口协议写成了 TCP", async () => {
    const { plc, dispose } = await service()
    expect(() => plc.create("modbus-rtu:tcp://h:502")).toThrow(/传输方式不一致/u)
    await dispose()
  })
})

describe("IPv6 字面量", () => {
  test("formatPlcUri 补方括号，读回同一台设备", () => {
    const uri = formatPlcUri({ driver: "modbus-tcp", host: "::1", port: 502 })
    expect(uri).toBe("modbus-tcp://[::1]:502")
    const shape = parsePlcUriShape(uri)
    expect(shape.host).toBe("::1")
    expect(shape.port).toBe(502)
  })

  test("`[::1]` 往返后连接 id 不带方括号（同一台设备只登记一条）", async () => {
    const { plc, dispose } = await service()
    const connection = plc.create("modbus-tcp://[::1]:502")
    expect(connection.id).toBe("modbus-tcp://::1:502")
    await dispose()
  })
})

describe("协议层认证", () => {
  /** 只声明「接受认证」的测试驱动：不发报文，只把会话上下文接住。 */
  function probe(plc: Plc4x, protocol: string): { seen: () => unknown } {
    const base = plc["drivers"].require("modbus-tcp")
    let captured: unknown
    plc.register({
      ...base,
      protocol,
      supportsAuth: true,
      createSession(context) {
        captured = context
        return {
          connect: async () => undefined,
          read: async () => new Uint8Array(0),
          write: async () => undefined,
          close: () => undefined,
        }
      },
    })
    return { seen: () => captured }
  }

  test("URI 里的凭据进会话上下文，回显串里是 ***", async () => {
    const { plc, dispose } = await service()
    const { seen } = probe(plc, "probe-auth-uri")
    const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {}, open() {} } })
    try {
      const connection = plc.create(`probe-auth-uri://127.0.0.1:${server.port}?username=admin&password=pw`)
      await connection.connect()
      expect(connection.uri).toBe(`probe-auth-uri://127.0.0.1:${server.port}?username=admin&password=***`)
      expect((seen() as { auth?: unknown }).auth).toEqual({
        username: "admin",
        password: "pw",
        token: undefined,
      })
      await connection.close()
    } finally {
      server.stop(true)
      await dispose()
    }
  })

  test("扁平入口的 auth 与 URI 同义，且同样不进回显串", async () => {
    const { plc, dispose } = await service()
    const { seen } = probe(plc, "probe-auth-flat")
    const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {}, open() {} } })
    try {
      const connection = plc.create({
        name: "flat",
        driver: "probe-auth-flat",
        host: "127.0.0.1",
        port: server.port,
        auth: { password: "s3cr3t" },
      })
      await connection.connect()
      expect(connection.uri).not.toContain("s3cr3t")
      expect(connection.uri).toContain("password=***")
      expect((seen() as { auth?: { password?: string } }).auth?.password).toBe("s3cr3t")
      await connection.close()
    } finally {
      server.stop(true)
      await dispose()
    }
  })

  test("不支持认证的协议：给了 auth 就报错，不静默丢弃", async () => {
    const { plc, dispose } = await service()
    expect(() => plc.create({ driver: "modbus-tcp", host: "h", port: 502, auth: { password: "x" } })).toThrow(
      /不接受认证参数/u,
    )
    // 现场总线驱动 `supportsAuth` 全为 false，URI 侧同理。
    expect(() => plc.create("modbus-tcp://h:502?password=x")).toThrow(/未知连接参数 password/u)
    await dispose()
  })

  test("声明为 secret 的协议参数不进扁平入口的回显串", async () => {
    const { plc, dispose } = await service()
    const base = plc["drivers"].require("modbus-tcp")
    plc.register({
      ...base,
      protocol: "probe-secret-param",
      connectionParameters: [{ name: "api-key", title: "API Key", kind: "string", secret: true }],
    })
    const connection = plc.create({
      driver: "probe-secret-param",
      host: "10.0.0.5",
      port: 502,
      protocolParams: { "api-key": "TOPSECRET" },
    })
    expect(connection.uri).not.toContain("TOPSECRET")
    expect(connection.uri).toContain("api-key=***")
    await dispose()
  })
})
