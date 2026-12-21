import { createHash } from "node:crypto"

import { PlcError } from "../shared/errors.ts"

/**
 * 连接 URI 中 `ssh.*` 参数的强类型结果。
 *
 * SSH 隧道只改道 TCP 链路，不理解 PLC 协议；把参数留给传输层后，Modbus、S7、
 * 三菱等驱动仍面对同一条普通字节流。凭据只在建链期间使用，不进入日志。
 */
export interface SshTunnelSettings {
  readonly host: string
  readonly port: number
  readonly user: string
  readonly password?: string
  readonly privateKey?: string
  readonly passphrase?: string
  readonly fingerprint?: string
  readonly targetHost: string
  readonly targetPort: number
  readonly connectTimeoutMs: number
}

/** 隧道通道只需要传输层使用的最小 Socket 形状；具体类型由 ssh2 声明隔离。 */
export interface SshTunnelStream {
  write(data: Uint8Array, callback?: (error?: Error | null) => void): boolean
  destroy(): void
  on(event: string, listener: (...args: unknown[]) => void): unknown
  once(event: string, listener: (...args: unknown[]) => void): unknown
  off(event: string, listener: (...args: unknown[]) => void): unknown
}

export interface SshTunnelConnection {
  readonly stream: SshTunnelStream
  close(): void
}

interface SshClientLike {
  on(event: string, listener: (...args: unknown[]) => void): unknown
  connect(config: Record<string, unknown>): void
  end(): void
  forwardOut(
    srcIP: string,
    srcPort: number,
    dstIP: string,
    dstPort: number,
    callback: (error: Error | undefined, channel: SshTunnelStream) => void,
  ): void
}

type SshClientFactory = () => SshClientLike

function fail(message: string, cause?: unknown): PlcError {
  return new PlcError({ code: "CONNECT_FAILED", message, ...(cause === undefined ? {} : { cause }) })
}

function integerPort(raw: string | undefined, fallback: number, field: string): number {
  const text = String(raw ?? "").trim()
  if (!text) return fallback
  if (!/^\d+$/.test(text)) throw fail(`${field} 须为 1 到 65535 的整数`)
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value < 1 || value > 65535) {
    throw fail(`${field} 须为 1 到 65535 的整数`)
  }
  return value
}

/**
 * 从 URI 透传参数解析 SSH 隧道。
 *
 * 只有显式写了 `ssh.host` 才启用；未启用时返回 undefined，直连行为完全不变。
 * 目标端口必须由连接地址显式给出，避免凭协议默认值把错误藏到隧道内部。
 */
export function parseSshTunnelOptions(
  passthrough: Readonly<Record<string, string>>,
  connectTimeoutMs: number,
  targetHost: string | undefined,
  targetPort: number | undefined,
): SshTunnelSettings | undefined {
  const host = String(passthrough["ssh.host"] ?? "").trim()
  if (!host) return undefined
  const user = String(passthrough["ssh.user"] ?? "").trim()
  if (!user) throw fail("SSH 隧道缺少 ssh.user")
  const password = passthrough["ssh.password"]
  const privateKey = passthrough["ssh.private-key"]
  if (!password && !privateKey) throw fail("SSH 隧道需要 ssh.password 或 ssh.private-key")
  if (!targetHost || targetPort === undefined) {
    throw fail("SSH 隧道要求连接地址显式写出目标主机与端口")
  }
  return {
    host,
    port: integerPort(passthrough["ssh.port"], 22, "SSH 隧道端口"),
    user,
    ...(password ? { password } : {}),
    ...(privateKey ? { privateKey } : {}),
    ...(passthrough["ssh.passphrase"] ? { passphrase: passthrough["ssh.passphrase"] } : {}),
    ...(passthrough["ssh.fingerprint"] ? { fingerprint: passthrough["ssh.fingerprint"].trim() } : {}),
    targetHost,
    targetPort,
    connectTimeoutMs,
  }
}

/** 把 OpenSSH 的 `SHA256:<base64>` 指纹与 ssh2 返回的主机公钥做一次标准比对。 */
export function matchesHostFingerprint(publicKey: Uint8Array, expected: string | undefined): boolean {
  const wanted = String(expected ?? "").trim().replace(/^SHA256:/i, "").replace(/=+$/, "")
  if (!wanted) return true
  const actual = createHash("sha256").update(publicKey).digest("base64").replace(/=+$/, "")
  return actual === wanted
}

async function loadSshClient(): Promise<SshClientFactory> {
  try {
    const module = (await import("ssh2")) as unknown as { Client: new () => SshClientLike }
    return () => new module.Client()
  } catch (error) {
    throw fail("使用 SSH 跳板机需要安装可选依赖 ssh2：bun add ssh2", error)
  }
}

/**
 * 建立 SSH 通道并转发到一个 TCP 目标。
 *
 * 不使用本地监听端口：ssh2 的 forwardOut 通道本身就是双向字节流，直接交给
 * TcpTransport，既少一次本机转发，也不会把内网设备短暂暴露到宿主回环端口。
 */
export async function openSshTunnel(
  settings: SshTunnelSettings,
  createClient?: SshClientFactory,
): Promise<SshTunnelConnection> {
  const factory = createClient ?? await loadSshClient()
  return await new Promise<SshTunnelConnection>((resolve, reject) => {
    const client = factory()
    let settled = false
    const timer = setTimeout(() => {
      finish(fail(`SSH 跳板机 ${settings.host}:${settings.port} 建链超时（${settings.connectTimeoutMs} ms）`))
    }, settings.connectTimeoutMs)

    function finish(error?: PlcError, connection?: SshTunnelConnection): void {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) {
        try { client.end() } catch { /* 建链失败时连接可能尚未建立，结束仅用于幂等清理 */ }
        reject(error)
        return
      }
      resolve(connection!)
    }

    const expectedFingerprint = settings.fingerprint
    client.on("keyboard-interactive", (...args: unknown[]) => {
      const done = args.at(-1)
      if (typeof done === "function") done([settings.password ?? ""])
    })
    client.on("ready", () => {
      client.forwardOut("127.0.0.1", 0, settings.targetHost, settings.targetPort, (error, stream) => {
        if (error) {
          finish(fail(`SSH 跳板机无法转发到 ${settings.targetHost}:${settings.targetPort}：${error.message}`, error))
          return
        }
        finish(undefined, {
          stream,
          close() {
            try { client.end() } catch { /* 通道已经关闭时 SSH 会话可能已自行结束 */ }
          },
        })
      })
    })
    client.on("error", (error: unknown) => {
      const detail = error instanceof Error ? error.message : String(error)
      finish(fail(`SSH 跳板机 ${settings.host}:${settings.port} 建链失败：${detail}`, error))
    })
    client.connect({
      host: settings.host,
      port: settings.port,
      username: settings.user,
      ...(settings.password ? { password: settings.password, tryKeyboard: true } : {}),
      ...(settings.privateKey ? { privateKey: settings.privateKey } : {}),
      ...(settings.passphrase ? { passphrase: settings.passphrase } : {}),
      readyTimeout: settings.connectTimeoutMs,
      ...(expectedFingerprint
        ? {
            hostVerifier: (publicKey: Uint8Array | string) => {
              if (typeof publicKey === "string") return false
              return matchesHostFingerprint(publicKey, expectedFingerprint)
            },
          }
        : {}),
    })
  })
}
