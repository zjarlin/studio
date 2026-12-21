import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { Context } from "@deepseek-ai/cordis"
import { Duplex } from "node:stream"

import { Plc4x } from "../backend/index.ts"
import { TcpTransport } from "../backend/transport.ts"
import {
  matchesHostFingerprint,
  openSshTunnel,
  parseSshTunnelOptions,
  type SshTunnelConnection,
  type SshTunnelStream,
} from "../backend/ssh-tunnel.ts"

describe("SSH 跳板机参数", () => {
  test("未配置 ssh.host 时保持直连", () => {
    expect(parseSshTunnelOptions({}, 3_000, "10.0.0.5", 502)).toBeUndefined()
  })

  test("解析跳板机、目标与认证参数", () => {
    const parsed = parseSshTunnelOptions(
      {
        "ssh.host": "gateway.example.com",
        "ssh.port": "2222",
        "ssh.user": "iot",
        "ssh.password": "secret",
        "ssh.fingerprint": "SHA256:abc",
      },
      4_000,
      "10.0.0.5",
      502,
    )
    expect(parsed).toEqual({
      host: "gateway.example.com",
      port: 2222,
      user: "iot",
      password: "secret",
      fingerprint: "SHA256:abc",
      targetHost: "10.0.0.5",
      targetPort: 502,
      connectTimeoutMs: 4_000,
    })
  })

  test("缺少用户、凭据或目标端口时明确报错", () => {
    expect(() =>
      parseSshTunnelOptions({ "ssh.host": "gateway", "ssh.password": "secret" }, 3_000, "10.0.0.5", 502),
    ).toThrow("ssh.user")
    expect(() =>
      parseSshTunnelOptions({ "ssh.host": "gateway", "ssh.user": "iot" }, 3_000, "10.0.0.5", 502),
    ).toThrow("ssh.password")
    expect(() =>
      parseSshTunnelOptions(
        { "ssh.host": "gateway", "ssh.user": "iot", "ssh.password": "secret" },
        3_000,
        "10.0.0.5",
        undefined,
      ),
    ).toThrow("目标主机与端口")
  })


  test("建立 SSH 会话后通过 forwardOut 打开通道，关闭时结束会话", async () => {
    const listeners = new Map<string, (...args: unknown[]) => void>()
    let connectConfig: Record<string, unknown> = {}
    let closed = false
    const channel = new Duplex({
      read() { /* 该通道只验证建链与转发调用 */ },
      write(_chunk, _encoding, done) { done() },
    })
    const client = {
      on(event: string, listener: (...args: unknown[]) => void) {
        listeners.set(event, listener)
        return this
      },
      connect(config: Record<string, unknown>) {
        connectConfig = config
        queueMicrotask(() => listeners.get("ready")?.())
      },
      forwardOut(
        _srcIP: string,
        _srcPort: number,
        _dstIP: string,
        _dstPort: number,
        callback: (error: Error | undefined, stream: SshTunnelStream) => void,
      ) {
        callback(undefined, channel as unknown as SshTunnelStream)
      },
      end() {
        closed = true
      },
    }
    const opened = await openSshTunnel(
      {
        host: "gateway.example.com",
        port: 2222,
        user: "iot",
        password: "secret",
        targetHost: "10.0.0.5",
        targetPort: 502,
        connectTimeoutMs: 1_000,
      },
      () => client,
    )
    expect(connectConfig).toMatchObject({
      host: "gateway.example.com",
      port: 2222,
      username: "iot",
      password: "secret",
    })
    opened.close()
    expect(closed).toBe(true)
  })

  test("主机指纹按 OpenSSH SHA256 口径匹配", () => {
    const key = new TextEncoder().encode("host-public-key")
    const fingerprint = createHash("sha256").update(key).digest("base64").replace(/=+$/, "")
    expect(matchesHostFingerprint(key, `SHA256:${fingerprint}`)).toBe(true)
    expect(matchesHostFingerprint(key, "SHA256:wrong")).toBe(false)
    expect(matchesHostFingerprint(key, undefined)).toBe(true)
  })
})


  test("同一目标直连与跳板机连接不会在连接池里串用", async () => {
    const ctx = new Context()
    await ctx.plugin(Plc4x, { enabled: [], timeoutMs: 3_000 })
    const plc = ctx.get("plc")
    if (plc === undefined) throw new Error("PLC 服务未就绪")
    const direct = plc.create("modbus-tcp://10.0.0.5:502")
    const tunneled = plc.create(
      "modbus-tcp://10.0.0.5:502?ssh.host=gateway.example.com&ssh.user=iot&ssh.password=secret",
    )
    expect(tunneled.id).not.toBe(direct.id)
    expect(tunneled.uri).not.toContain("secret")
  })

describe("SSH 通道复用 TCP 传输语义", () => {
  test("经注入的跳板机通道收发，并在关闭时释放 SSH 会话", async () => {
    class EchoChannel extends Duplex {
      override _read(): void {
        // 测试通道没有外部数据源，响应由 _write 按一问一答直接推回。
      }

      override _write(chunk: Uint8Array, _encoding: BufferEncoding, done: (error?: Error | null) => void): void {
        const response = new Uint8Array(chunk.length + 2)
        response[0] = 0
        response[1] = chunk.length
        response.set(chunk, 2)
        this.push(response)
        done()
      }
    }
    const channel = new EchoChannel()
    let released = false
    const connection: SshTunnelConnection = {
      stream: channel as unknown as SshTunnelConnection["stream"],
      close() {
        released = true
        channel.destroy()
      },
    }
    const transport = new TcpTransport(
      { host: "10.0.0.5", port: 502, timeoutMs: 500 },
      async () => ({ socket: connection.stream, close: connection.close }),
    )
    await transport.open()
    const body = await transport.transact(new Uint8Array([1, 2, 3]), (buffer) => {
      if (buffer.length < 2) return undefined
      const length = (buffer[0]! << 8) | buffer[1]!
      if (buffer.length < length + 2) return undefined
      return buffer.slice(2, length + 2)
    })
    expect(Array.from(body)).toEqual([1, 2, 3])
    transport.close()
    expect(released).toBe(true)
  })
})
