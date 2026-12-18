import { PlcError } from "../../shared/errors.ts"
import type { FrameParser, PlcTransport, PlcTransportKind } from "../transport.ts"

/**
 * 现场排障工具。
 *
 * 上游的 `PingTest` / `TcpClient` / `TcpServer` 是给「命令行手动 ping 一下」用的：
 * 它靠解析 `ping` 的本地化文本（中文 Windows 是 GBK）、判断 `TTL=` 与 `时间=`，
 * 再加一层代码页猜测。这套东西在 PLC 现场有两个硬伤：**PLC 的端口 502/102/6000
 * 根本不回 ICMP**（ping 通不代表能连，ping 不通也可能连得上），以及文本解析
 * 随系统语言漂移。这里换成两件确定的事：
 *
 * 1. `probeTcp()`：真的去建一次 TCP 连接，量的是「这个端口能不能用」；
 * 2. `TraceTransport`：包在真实传输外面，把**线上原始字节**逐帧记下来。
 *
 * 排障时最有用的从来不是「主机在线吗」，而是「我发出去的到底是哪几个字节、
 * 设备回的又是哪几个字节」。
 */

/** 一条收发记录。`bytes` 永远是线上字节，`body` 是驱动解析后的载荷（仅接收方向）。 */
export interface TraceEntry {
  /** 从 1 开始的收发序号，两条方向共用。 */
  readonly seq: number
  readonly direction: "tx" | "rx"
  /** epoch 毫秒，和日志对齐用。 */
  readonly at: number
  /** 发送：实际写进 socket 的帧；接收：交给解析器的原始缓冲。 */
  readonly bytes: Uint8Array
  /** 接收方向：解析器切出来的载荷；发送方向为 `undefined`。 */
  readonly body?: Uint8Array
}

export interface TraceOptions {
  /** 每记一条就回调一次，接宿主日志用。 */
  readonly onEntry?: (entry: TraceEntry) => void
  /** 内存里最多留多少条，默认 512：长连现场别让它无限涨。 */
  readonly limit?: number
}

/**
 * 记录线上原始字节的传输包装。
 *
 * 用法是「原样替换」：把驱动装配时的 transport 换成它包过的那个，其余代码一行不改。
 * ```ts
 * const transport = new TraceTransport(createTransport({ kind: "tcp", host, port }))
 * // ... 复现问题后
 * console.log(transport.dump())
 * ```
 */
export class TraceTransport implements PlcTransport {
  readonly kind: PlcTransportKind
  readonly label: string
  private readonly entries: TraceEntry[] = []
  private seq = 0
  private readonly onEntry: ((entry: TraceEntry) => void) | undefined
  private readonly limit: number

  constructor(
    private readonly inner: PlcTransport,
    options: TraceOptions = {},
  ) {
    this.kind = inner.kind
    this.label = inner.label
    this.onEntry = options.onEntry
    this.limit = Math.max(1, options.limit ?? 512)
  }

  /** 已记录的全部条目（只读视图，顺序即收发顺序）。 */
  get frames(): readonly TraceEntry[] {
    return this.entries
  }

  isOpen(): boolean {
    return this.inner.isOpen()
  }

  async open(): Promise<void> {
    await this.inner.open()
  }

  close(): void {
    this.inner.close()
  }

  onLoss(listener: (error: PlcError) => void): () => void {
    return this.inner.onLoss(listener)
  }

  async send(frame: Uint8Array): Promise<void> {
    this.record("tx", frame)
    await this.inner.send(frame)
  }

  async transact(frame: Uint8Array, parser: FrameParser, timeoutMs?: number): Promise<Uint8Array> {
    this.record("tx", frame)
    // 包一层解析器而不是「事后再抓」：解析器拿到的缓冲就是**设备发来的原始字节**，
    // 到驱动手里时协议头已经被剥掉了，那时再记就看不到头了。
    const tracing: FrameParser = (buffer) => {
      const body = parser(buffer)
      if (body === undefined) return undefined
      if (typeof body === "number") {
        this.record("rx", buffer.slice(0, body))
        return body
      }
      this.record("rx", buffer, body)
      return body
    }
    return await this.inner.transact(frame, tracing, timeoutMs)
  }

  clear(): void {
    this.entries.length = 0
  }

  /** 逐行十六进制转储，直接往日志里打。 */
  dump(options: HexDumpOptions = {}): string {
    return this.entries
      .map((entry) => {
        const head = `#${entry.seq} ${entry.direction} ${entry.bytes.length}B`
        return `${head}\n${hexDump(entry.bytes, options)}`
      })
      .join("\n")
  }

  private record(direction: "tx" | "rx", bytes: Uint8Array, body?: Uint8Array): void {
    this.seq += 1
    const entry: TraceEntry = {
      seq: this.seq,
      direction,
      at: Date.now(),
      bytes: bytes.slice(),
      ...(body === undefined ? {} : { body: body.slice() }),
    }
    this.entries.push(entry)
    // 超限时丢最老的：现场抓的是「最近这一次失败」，不是完整历史。
    if (this.entries.length > this.limit) this.entries.shift()
    this.onEntry?.(entry)
  }
}

export interface HexDumpOptions {
  /** 每行多少字节，默认 16。 */
  readonly bytesPerLine?: number
  /** 是否输出右侧 ASCII 列，默认 true。 */
  readonly ascii?: boolean
}

/**
 * 十六进制转储。
 *
 * 带偏移列与 ASCII 列：PLC 帧里大量是定长头 + 文本设备名，
 * 只有十六进制时排查「哪个字节错了一位」要数格子，加 ASCII 列能一眼看出设备名。
 */
export function hexDump(bytes: Uint8Array, options: HexDumpOptions = {}): string {
  const width = Math.max(1, options.bytesPerLine ?? 16)
  const withAscii = options.ascii ?? true
  const lines: string[] = []
  for (let start = 0; start < bytes.length; start += width) {
    const slice = bytes.subarray(start, Math.min(start + width, bytes.length))
    const hex = Array.from(slice, (byte) => byte.toString(16).padStart(2, "0")).join(" ")
    if (!withAscii) {
      lines.push(`${start.toString(16).padStart(4, "0")}  ${hex}`)
      continue
    }
    const text = Array.from(slice, (byte) =>
      byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : ".",
    ).join("")
    lines.push(`${start.toString(16).padStart(4, "0")}  ${hex.padEnd(width * 3 - 1)}  |${text}|`)
  }
  return lines.join("\n")
}

export interface TcpProbeOptions {
  readonly host: string
  readonly port: number
  /** 建链超时，默认 2000ms。 */
  readonly timeoutMs?: number
}

export interface TcpProbeResult {
  readonly reachable: boolean
  readonly host: string
  readonly port: number
  /** 建链耗时；失败时为 `undefined`。 */
  readonly latencyMs?: number
  /** 失败原因（拒绝连接 / 超时 / DNS）。 */
  readonly error?: PlcError
}

/**
 * 探一次 TCP 端口。
 *
 * **只建链、不发任何字节**：PLC 对不认识的报文可能报警或切到错误状态，
 * 连通性探测不该有副作用。判断「设备活着」用这个，不要用 ICMP。
 */
export async function probeTcp(options: TcpProbeOptions): Promise<TcpProbeResult> {
  const timeoutMs = options.timeoutMs ?? 2_000
  const started = Date.now()
  const net = await import("node:net")
  return await new Promise<TcpProbeResult>((resolve) => {
    const socket = new net.Socket()
    let settled = false
    const finish = (result: TcpProbeResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(result)
    }
    const timer = setTimeout(() => {
      finish({
        reachable: false,
        host: options.host,
        port: options.port,
        error: new PlcError({
          code: "CONNECT_FAILED",
          message: `${options.host}:${options.port} 建链超时（${timeoutMs} ms）`,
          detail: { host: options.host, port: options.port, timeoutMs },
        }),
      })
    }, timeoutMs)
    socket.once("connect", () => {
      finish({
        reachable: true,
        host: options.host,
        port: options.port,
        latencyMs: Date.now() - started,
      })
    })
    socket.once("error", (error: Error) => {
      finish({
        reachable: false,
        host: options.host,
        port: options.port,
        error: new PlcError({
          code: "CONNECT_FAILED",
          message: `${options.host}:${options.port} 建链失败：${error.message}`,
          cause: error,
          detail: { host: options.host, port: options.port },
        }),
      })
    })
    socket.connect(options.port, options.host)
  })
}
