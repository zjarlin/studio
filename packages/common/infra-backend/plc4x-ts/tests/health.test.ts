import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"

import { Plc4x } from "../backend/index.ts"

/**
 * `ping()` / `probe()` / `describeDrivers()` 三条只读能力的验收。
 *
 * 为什么这三条要一起测：它们服务的都是「界面上的驱动页」——
 * 目录（选协议）、试连（试连接按钮）、自检（健康 tag）。三条都没有业务语义，
 * 但都有过「看起来有、实际不通」的历史：目录曾经是常量表（扩展驱动进不来）、
 * 试连曾经靠真采集（失败要在注册表里留一条半死连接）。所以断言的是行为，不是形状。
 */

async function service(): Promise<{ plc: Plc4x; dispose: () => Promise<void> }> {
  const ctx = new Context()
  const fiber = await ctx.plugin(Plc4x, { enabled: [], timeoutMs: 500 })
  const plc = ctx.get("plc")
  if (plc === undefined) throw new Error("PLC 服务未就绪")
  return { plc, dispose: async () => fiber.dispose() }
}

/** 一个「只接受连接、不回任何数据」的 TCP 端点：握手会超时，但建链本身成功。 */
function silentServer() {
  return Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {}, open() {} } })
}

describe("describeDrivers()", () => {
  test("返回可序列化声明，含连接参数与 auth 标志", async () => {
    const { plc, dispose } = await service()
    const drivers = plc.describeDrivers()
    expect(drivers.length).toBeGreaterThanOrEqual(14)
    const s7 = drivers.find((driver) => driver.protocol === "siemens-s7-200smart")
    expect(s7).toBeDefined()
    expect(s7?.transportKind).toBe("tcp")
    expect(s7?.defaultPort).toBe(102)
    expect(s7?.supportsAuth).toBe(false)
    // 协议参数必须带上：界面按它渲染表单，缺了就只能手写 query。
    expect(s7?.connectionParameters.map((spec) => spec.name)).toEqual(["rack", "slot", "model", "pdu-size"])
    // 序列化不能丢东西（`PlcDriver` 有函数成员，直接 JSON 会得到 {}）。
    expect(JSON.parse(JSON.stringify(s7)).connectionParameters).toHaveLength(4)
    await dispose()
  })

  test("运行期 register() 的驱动立刻进目录（不是 BUILTIN_DRIVERS 常量快照）", async () => {
    const { plc, dispose } = await service()
    const base = plc["drivers"].require("modbus-tcp")
    plc.register({ ...base, protocol: "probe-catalog" })
    expect(plc.describeDrivers().some((driver) => driver.protocol === "probe-catalog")).toBe(true)
    await dispose()
  })

  test("同协议重注册只出一条，取栈顶（后注册者生效）", async () => {
    const { plc, dispose } = await service()
    const base = plc["drivers"].require("modbus-tcp")
    plc.register({ ...base, defaultPort: 1502 })
    const entries = plc.describeDrivers().filter((driver) => driver.protocol === "modbus-tcp")
    expect(entries).toHaveLength(1)
    expect(entries[0]?.defaultPort).toBe(1502)
    await dispose()
  })
})

describe("probe()", () => {
  test("端口不通 → DOWN + CONNECT_FAILED，且不登记进连接池", async () => {
    const { plc, dispose } = await service()
    const health = await plc.probe("modbus-tcp://127.0.0.1:1")
    expect(health.status).toBe("DOWN")
    expect(health.code).toBe("CONNECT_FAILED")
    expect(health.protocol).toBe("modbus-tcp")
    expect(health.durationMillis).toBeGreaterThanOrEqual(0)
    // 试连不该留下半死连接：注册表必须还是空的。
    expect(plc.list()).toEqual([])
    await dispose()
  })

  test("配置非法（未知参数）→ 在 probe 里也报 DOWN，而不是抛给界面", async () => {
    const { plc, dispose } = await service()
    const health = await plc.probe("modbus-tcp://127.0.0.1:502?boud-rate=9600")
    expect(health.status).toBe("DOWN")
    expect(health.code).toBe("CONNECT_FAILED")
    expect(health.message).toContain("boud-rate")
    expect(plc.list()).toEqual([])
    await dispose()
  })

  test("回显串已打码：probe 的报告可以直接进日志", async () => {
    const { plc, dispose } = await service()
    const base = plc["drivers"].require("modbus-tcp")
    plc.register({ ...base, protocol: "probe-secret", supportsAuth: true })
    const health = await plc.probe("probe-secret://127.0.0.1:1?password=TOPSECRET")
    expect(health.uri).not.toContain("TOPSECRET")
    expect(health.uri).toContain("password=***")
    await dispose()
  })

  test("无会话层的协议（Modbus）：端口通只能报 DEGRADED，不能报 UP", async () => {
    const { plc, dispose } = await service()
    const server = silentServer()
    try {
      // 一个「只 accept、永不回包」的端点。Modbus 建链没有握手，所以这里会连上；
      // 但「连上」不等于「从站在」，报 UP 会让「PLC 断电」被误判成「一切正常」。
      const health = await plc.probe(`modbus-tcp://127.0.0.1:${server.port}`)
      expect(health.status).toBe("DEGRADED")
      expect(health.message).toContain("没有协议层握手")
      expect(health.code).toBeUndefined()
    } finally {
      server.stop(true)
      await dispose()
    }
  })

  test("有会话层的协议（S7）：握手超时 → DOWN + TIMEOUT", async () => {
    const { plc, dispose } = await service()
    const server = silentServer()
    try {
      const health = await plc.probe(`siemens-s7-200smart://127.0.0.1:${server.port}`)
      expect(health.status).toBe("DOWN")
      expect(health.code).toBe("TIMEOUT")
    } finally {
      server.stop(true)
      await dispose()
    }
  })

  test("同一目标连测两次都不复用连接（避免上一次的 socket 造成假阳性）", async () => {
    const { plc, dispose } = await service()
    const first = await plc.probe("modbus-tcp://127.0.0.1:1")
    const second = await plc.probe("modbus-tcp://127.0.0.1:1")
    expect(first.status).toBe("DOWN")
    expect(second.status).toBe("DOWN")
    expect(plc.list()).toEqual([])
    await dispose()
  })
})

describe("ping()", () => {
  test("未连过：建链失败 → DOWN，不抛", async () => {
    const { plc, dispose } = await service()
    const connection = plc.create("modbus-tcp://127.0.0.1:1")
    const health = await connection.ping()
    expect(health.status).toBe("DOWN")
    expect(health.code).toBe("CONNECT_FAILED")
    expect(health.id).toBe(connection.id)
    await dispose()
  })

  test("已 ready：直接给结论且**不发帧**（不抢采集的串行队列）", async () => {
    const { plc, dispose } = await service()
    const base = plc["drivers"].require("modbus-tcp")
    let sessions = 0
    plc.register({
      ...base,
      protocol: "probe-ping",
      createSession() {
        sessions += 1
        return {
          connect: async () => undefined,
          read: async () => new Uint8Array([0, 0]),
          write: async () => undefined,
          close: () => undefined,
        }
      },
    })
    const server = silentServer()
    try {
      const connection = plc.create(`probe-ping://127.0.0.1:${server.port}`)
      await connection.connect()
      const before = sessions
      const health = await connection.ping()
      // 测试替身没声明 `connectionHandshake`，因此「连着」只能报 DEGRADED —— 这是有意的。
      expect(health.status).toBe("DEGRADED")
      // 没有再建会话 = 没有发帧。
      expect(sessions).toBe(before)
      await connection.close()
    } finally {
      server.stop(true)
      await dispose()
    }
  })

  test("closed 是终态：ping 明确报 DOWN/CLOSED，不假装重连", async () => {
    const { plc, dispose } = await service()
    const connection = plc.create("modbus-tcp://127.0.0.1:1")
    await connection.close()
    const health = await connection.ping()
    expect(health.status).toBe("DOWN")
    expect(health.code).toBe("CLOSED")
    await dispose()
  })
})
