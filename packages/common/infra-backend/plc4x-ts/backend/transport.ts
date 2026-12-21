// `serialport` 是可选 peer：类型只有本目录的 ambient 声明提供。它不会被 include 进
// 宿主的编译单元（宿主 tsconfig 只收自己的 src/tests/scripts），而这里是通过**动态**
// import 引用的，TS 不会顺带把同目录的 .d.ts 拉进来 —— 于是宿主 tsc 报
// `Cannot find module 'serialport'`。一条显式引用让两个编译单元看到同一份声明。
/// <reference path="./serialport.d.ts" />
import { PlcError, toPlcError } from "../shared/errors.ts"
import { openSshTunnel, type SshTunnelSettings } from "./ssh-tunnel.ts"
import type { PlcLogger } from "./log.ts"

/**
 * 帧解析器：从**累积缓冲**里切出一帧的载荷。
 *
 * - 返回 `undefined` = 数据还不够，继续等；
 * - 返回数字 = 丢弃这么多字节后继续找下一帧（共享网关上的其他主站响应）；
 * - 抛错 = 帧非法（会转成 `PROTOCOL_ERROR`）；
 * - 返回字节 = 这一帧处理完了，缓冲被清空。
 *
 * 用返回值而不是抛「需要更多数据」的异常：TCP 分段是常态，
 * 用异常表达控制流会让每个驱动都在 `catch` 里写分支，早晚写错。
 */
export type FrameParser = (buffer: Uint8Array) => Uint8Array | number | undefined

export type PlcTransportKind = "tcp" | "udp" | "serial"

/**
 * 传输层：只负责「把字节发出去、把一帧收回来」，不认识任何 PLC 协议。
 *
 * 三个实现（TCP/UDP/串口）都实现同一个接口，驱动的会话代码因此只有一份。
 * 串口是**动态 import** 的（`serialport` 是可选 peer），没装时只在真正用串口时报错。
 */
export interface PlcTransport {
  readonly kind: PlcTransportKind
  /** 日志/错误里标识这条链路，如 `tcp://192.168.1.10:502`。 */
  readonly label: string
  isOpen(): boolean
  open(): Promise<void>
  close(): void
  /** 发一帧并等回一帧。串行请求由上层通信锁保证。 */
  transact(frame: Uint8Array, parser: FrameParser, timeoutMs?: number): Promise<Uint8Array>
  /** 只发不收（广播写、无响应的握手报文）。 */
  send(frame: Uint8Array): Promise<void>
  /** 订阅「链路意外断开」，返回退订函数。 */
  onLoss(listener: (error: PlcError) => void): () => void
}

export interface PlcTransportOptions {
  readonly host?: string
  readonly port?: number
  readonly serialPath?: string
  readonly baudRate?: number
  readonly dataBits?: 5 | 6 | 7 | 8
  readonly stopBits?: 1 | 2
  readonly parity?: "none" | "even" | "odd"
  readonly connectTimeoutMs?: number
  readonly timeoutMs?: number
  readonly log?: PlcLogger
  /** TCP 专用：所有字节先经 SSH 跳板机转发，驱动仍只看见普通字节流。 */
  readonly sshTunnel?: SshTunnelSettings
}

export function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b.slice()
  if (b.length === 0) return a.slice()
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = ""
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0")
  return out
}

function timeoutError(label: string, timeoutMs: number): PlcError {
  return new PlcError({
    code: "TIMEOUT",
    message: `${label} 等待响应超时（${timeoutMs} ms）`,
    detail: { label, timeoutMs },
  })
}

/** 每个传输都要的「只结算一次 + 清理监听 + 定时器」。 */
class Settle {
  private done = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private cleanups: Array<() => void> = []

  constructor(
    private readonly onTimeout: () => void,
    timeoutMs: number,
  ) {
    this.timer = setTimeout(() => {
      if (this.done) return
      this.done = true
      this.cleanup()
      this.onTimeout()
    }, timeoutMs)
  }

  get settled(): boolean {
    return this.done
  }

  add(cleanup: () => void): void {
    this.cleanups.push(cleanup)
  }

  finish(run: () => void): void {
    if (this.done) return
    this.done = true
    this.cleanup()
    run()
  }

  private cleanup(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
    for (const cleanup of this.cleanups.splice(0)) cleanup()
  }
}

export class TcpTransport implements PlcTransport {
  readonly kind = "tcp" as const
  readonly label: string
  private socket: SocketLike | undefined
  /** 非直连 socket 的宿主持有资源（SSH 会话）；链路关闭时必须一并释放。 */
  private releaseSocket: (() => void) | undefined
  private buffer: Uint8Array = new Uint8Array(0)
  /** 正在等待响应的那一条 transact；断线时必须立刻让它失败，不能干等到超时。 */
  private activeReject: ((error: PlcError) => void) | undefined
  /**
   * 「有新字节到」的通知槽。
   *
   * 接收字节和「切帧」必须分开：`open()` 里那个 `data` 监听是**常驻**的（它负责累积缓冲），
   * 而具体某一次 `transact` 只在等待期间才关心。早先的实现在 `transact` 里建了 `onData`
   * 却从没挂到 socket 上，于是真实 TCP 会话每次都要等到超时 —— 假传输不走 socket，
   * 所以单元测试全绿也照样漏过去。
   */
  private notifyData: (() => void) | undefined
  private readonly listeners = new Set<(error: PlcError) => void>()
  private readonly log: PlcLogger
  private readonly timeoutMs: number
  private readonly connectTimeoutMs: number

  constructor(
    private readonly options: PlcTransportOptions & {
      readonly host: string
      readonly port: number
    },
    private readonly openSocket?: () => Promise<{ socket: SocketLike; close?: () => void }>,
  ) {
    this.label = `tcp://${options.host}:${options.port}`
    this.log = options.log ?? (() => {})
    this.timeoutMs = options.timeoutMs ?? 3_000
    this.connectTimeoutMs = options.connectTimeoutMs ?? 5_000
  }

  isOpen(): boolean {
    return this.socket !== undefined
  }

  async open(): Promise<void> {
    if (this.socket !== undefined) return
    let opened: { socket: SocketLike; close?: () => void }
    try {
      opened = this.openSocket ? await this.openSocket() : await this.openDirectSocket()
    } catch (error) {
      if (error instanceof PlcError) throw error
      const message = error instanceof Error ? error.message : String(error)
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: `${this.label} 建链失败：${message}`,
        cause: error,
      })
    }
    const socket = opened.socket
    this.socket = socket
    this.releaseSocket = opened.close
    // 建链之后的错误必须有人接管，否则 Node 会把它当成未捕获异常。
    socket.on("error", (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      this.log("warn", `${this.label} 链路错误`, { message })
      this.drop(new PlcError({ code: "CONNECTION_LOST", message, cause: error }))
    })
    socket.on("close", () => {
      if (this.socket === undefined) return
      this.drop(new PlcError({ code: "CONNECTION_LOST", message: `${this.label} 被对端关闭` }))
    })
    socket.on("data", (chunk: unknown) => {
      if (this.socket === undefined || this.socket !== socket || !(chunk instanceof Uint8Array)) return
      this.buffer = concatBytes(this.buffer, chunk)
      // 先累积再通知：等待方拿到的一定是「已并入缓冲」的最新状态。
      this.notifyData?.()
    })
  }

  /** 直连仍沿用 node:net；抽出来是为了让 SSH 通道复用同一套切帧与超时语义。 */
  private async openDirectSocket(): Promise<{ socket: SocketLike }> {
    const net = await import("node:net")
    const socket = new net.Socket()
    socket.setNoDelay(true)
    await new Promise<void>((resolve, reject) => {
      const settle = new Settle(() => {
        socket.destroy()
        reject(
          new PlcError({
            code: "CONNECT_FAILED",
            message: `${this.label} 建链超时（${this.connectTimeoutMs} ms）`,
          }),
        )
      }, this.connectTimeoutMs)
      const onConnect = () => settle.finish(resolve)
      const onError = (error: Error) =>
        settle.finish(() =>
          reject(
            new PlcError({
              code: "CONNECT_FAILED",
              message: `${this.label} 建链失败：${error.message}`,
              cause: error,
            }),
          ),
        )
      socket.once("connect", onConnect)
      socket.once("error", onError)
      settle.add(() => {
        socket.off("connect", onConnect)
        socket.off("error", onError)
      })
      socket.connect(this.options.port, this.options.host)
    })
    return { socket }
  }

  close(): void {
    const socket = this.socket
    const release = this.releaseSocket
    this.socket = undefined
    this.releaseSocket = undefined
    this.buffer = new Uint8Array(0)
    this.notifyData = undefined
    try {
      socket?.destroy()
    } catch {
      // 关闭失败没有补救动作；状态已经置空，调用方重连即可。
    }
    try {
      release?.()
    } catch {
      // SSH 会话可能已随通道断开，释放动作保持幂等。
    }
  }

  onLoss(listener: (error: PlcError) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private drop(error: PlcError): void {
    this.socket = undefined
    this.buffer = new Uint8Array(0)
    const reject = this.activeReject
    const release = this.releaseSocket
    this.releaseSocket = undefined
    this.activeReject = undefined
    this.notifyData = undefined
    try {
      release?.()
    } catch {
      // 对端已断开时 SSH 客户端可能已经关闭。
    }
    // 先唤醒等待中的 transact：链路已经没了，等到超时只是白白拖慢业务。
    reject?.(error)
    for (const listener of [...this.listeners]) listener(error)
  }

  async send(frame: Uint8Array): Promise<void> {
    const socket = this.socket
    if (socket === undefined) {
      throw new PlcError({ code: "NOT_CONNECTED", message: `${this.label} 尚未连接` })
    }
    await new Promise<void>((resolve, reject) => {
      socket.write(frame, (error?: Error | null) => {
        if (error) {
          reject(new PlcError({ code: "CONNECTION_LOST", message: error.message, cause: error }))
          return
        }
        resolve()
      })
    })
  }

  async transact(frame: Uint8Array, parser: FrameParser, timeoutMs?: number): Promise<Uint8Array> {
    const socket = this.socket
    if (socket === undefined) {
      throw new PlcError({ code: "NOT_CONNECTED", message: `${this.label} 尚未连接` })
    }
    const limit = timeoutMs ?? this.timeoutMs
    return await new Promise<Uint8Array>((resolve, reject) => {
      const settle = new Settle(() => {
        // 超时后必须丢弃遗留字节：那半帧属于上一个请求，留着会让下一次解析直接错位。
        this.buffer = new Uint8Array(0)
        this.activeReject = undefined
        this.notifyData = undefined
        reject(timeoutError(this.label, limit))
      }, limit)
      const onData = () => {
        if (settle.settled) return
        try {
          while (!settle.settled) {
            const result = parser(this.buffer)
            if (result === undefined) return
            if (typeof result === "number") {
              if (!Number.isSafeInteger(result) || result <= 0 || result > this.buffer.length) {
                throw new PlcError({
                  code: "PROTOCOL_ERROR",
                  message: `${this.label} 帧解析器返回了无效的跳过长度：${result}`,
                })
              }
              this.buffer = this.buffer.slice(result)
              continue
            }
            this.buffer = new Uint8Array(0)
            settle.finish(() => resolve(result))
            return
          }
        } catch (error) {
          this.buffer = new Uint8Array(0)
          settle.finish(() => reject(toPlcError(error, "PROTOCOL_ERROR")))
        }
      }
      this.activeReject = (error) => settle.finish(() => reject(error))
      this.notifyData = onData
      settle.add(() => {
        this.activeReject = undefined
        this.notifyData = undefined
      })
      // 上一事务之后的残留字节一律丢弃：这里只做严格的一问一答，
      // 没有「离线响应」的概念，留着旧字节只会让本次解析从错的偏移开始。
      this.buffer = new Uint8Array(0)
      socket.write(frame, (error?: Error | null) => {
        if (error && !settle.settled) {
          settle.finish(() =>
            reject(new PlcError({ code: "CONNECTION_LOST", message: error.message, cause: error })),
          )
        }
      })
    })
  }
}

/** `node:net` 的 Socket 在本模块用到的那一小部分；直接依赖具体类型会让测试难替身。 */
interface SocketLike {
  write(data: Uint8Array, callback?: (error?: Error | null) => void): boolean
  destroy(): void
  on(event: string, listener: (...args: unknown[]) => void): void
  once(event: string, listener: (...args: unknown[]) => void): void
  off(event: string, listener: (...args: unknown[]) => void): void
}

export class UdpTransport implements PlcTransport {
  readonly kind = "udp" as const
  readonly label: string
  private socket: DgramSocketLike | undefined
  private readonly listeners = new Set<(error: PlcError) => void>()
  private readonly log: PlcLogger
  private readonly timeoutMs: number

  constructor(
    private readonly options: PlcTransportOptions & {
      readonly host: string
      readonly port: number
    },
  ) {
    this.label = `udp://${options.host}:${options.port}`
    this.log = options.log ?? (() => {})
    this.timeoutMs = options.timeoutMs ?? 3_000
  }

  isOpen(): boolean {
    return this.socket !== undefined
  }

  async open(): Promise<void> {
    if (this.socket !== undefined) return
    const { createSocket } = await import("node:dgram")
    const socket = createSocket("udp4") as unknown as DgramSocketLike
    await new Promise<void>((resolve, reject) => {
      socket.once("error", (error: Error) =>
        reject(
          new PlcError({
            code: "CONNECT_FAILED",
            message: `${this.label} 建链失败：${error.message}`,
            cause: error,
          }),
        ),
      )
      socket.bind(() => {
        socket.connect(this.options.port, this.options.host, (error?: Error | null) => {
          if (error) {
            reject(
              new PlcError({
                code: "CONNECT_FAILED",
                message: `${this.label} 建链失败：${error.message}`,
                cause: error,
              }),
            )
            return
          }
          resolve()
        })
      })
    })
    this.socket = socket
    socket.on("error", (error: Error) => {
      this.log("warn", `${this.label} 链路错误`, { message: error.message })
      this.drop(new PlcError({ code: "CONNECTION_LOST", message: error.message, cause: error }))
    })
    socket.on("close", () => {
      if (this.socket === undefined) return
      this.drop(new PlcError({ code: "CONNECTION_LOST", message: `${this.label} 已关闭` }))
    })
  }

  close(): void {
    const socket = this.socket
    this.socket = undefined
    if (socket === undefined) return
    try {
      socket.close()
    } catch {
      // 已关闭的 UDP socket 再关会抛；忽略。
    }
  }

  onLoss(listener: (error: PlcError) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private drop(error: PlcError): void {
    this.socket = undefined
    for (const listener of [...this.listeners]) listener(error)
  }

  async send(frame: Uint8Array): Promise<void> {
    const socket = this.socket
    if (socket === undefined) {
      throw new PlcError({ code: "NOT_CONNECTED", message: `${this.label} 尚未连接` })
    }
    await new Promise<void>((resolve, reject) => {
      socket.send(frame, (error?: Error | null) => {
        if (error) {
          reject(new PlcError({ code: "CONNECTION_LOST", message: error.message, cause: error }))
          return
        }
        resolve()
      })
    })
  }

  /**
   * UDP 没有「流」，一次 `transact` = 发一个数据报 + 等一个数据报。
   * `parser` 仍然要跑：它负责把数据报里的协议头剥掉并校验。
   */
  async transact(frame: Uint8Array, parser: FrameParser, timeoutMs?: number): Promise<Uint8Array> {
    const socket = this.socket
    if (socket === undefined) {
      throw new PlcError({ code: "NOT_CONNECTED", message: `${this.label} 尚未连接` })
    }
    const limit = timeoutMs ?? this.timeoutMs
    return await new Promise<Uint8Array>((resolve, reject) => {
      const settle = new Settle(() => reject(timeoutError(this.label, limit)), limit)
      const onMessage = (message: Uint8Array) => {
        if (settle.settled) return
        try {
          const body = parser(message)
          if (body === undefined) {
            settle.finish(() =>
              reject(
                new PlcError({
                  code: "PROTOCOL_ERROR",
                  message: `${this.label} 收到的数据报不完整（${message.length} 字节）`,
                }),
              ),
            )
            return
          }
          if (typeof body === "number") return
          settle.finish(() => resolve(body))
        } catch (error) {
          settle.finish(() => reject(toPlcError(error, "PROTOCOL_ERROR")))
        }
      }
      socket.on("message", onMessage)
      settle.add(() => socket.off("message", onMessage))
      socket.send(frame, (error?: Error | null) => {
        if (error && !settle.settled) {
          settle.finish(() =>
            reject(new PlcError({ code: "CONNECTION_LOST", message: error.message, cause: error })),
          )
        }
      })
    })
  }
}

/**
 * `node:dgram` 在本模块用到的那一小部分。
 *
 * 刻意不写 `node:dgram` 的 `Socket`：宿主 `bun-types` 里的 `Socket` 只有
 * `send/close`，`on/once/bind/connect` 在类型上并不存在（运行时当然有），
 * 直接断言具体类型早晚撞上「本机能过、宿主 tsc 报 TS2339」。
 */
interface DgramSocketLike {
  send(data: Uint8Array, callback?: (error?: Error | null) => void): void
  close(): void
  bind(callback: () => void): void
  connect(port: number, host: string, callback: (error?: Error | null) => void): void
  once(event: "error", listener: (error: Error) => void): void
  on(event: "message", listener: (message: Uint8Array) => void): void
  on(event: "error", listener: (error: Error) => void): void
  on(event: "close", listener: () => void): void
  off(event: "message", listener: (message: Uint8Array) => void): void
}

/**
 * 串口传输。
 *
 * `serialport` 是**可选 peer 依赖**，所以只能动态 import，且用本地的最小接口描述它
 * （不引 `@types/serialport`，避免把一个可选依赖变成类型层面的硬依赖）。
 */
export class SerialTransport implements PlcTransport {
  readonly kind = "serial" as const
  readonly label: string
  private port: SerialPortLike | undefined
  private buffer: Uint8Array = new Uint8Array(0)
  /** 正在等待响应的那一条 transact；串口拔掉时要立刻失败。 */
  private activeReject: ((error: PlcError) => void) | undefined
  private readonly listeners = new Set<(error: PlcError) => void>()
  private readonly timeoutMs: number
  private readonly log: PlcLogger

  constructor(private readonly options: PlcTransportOptions & { readonly serialPath: string }) {
    this.label = `serial://${options.serialPath}`
    this.timeoutMs = options.timeoutMs ?? 3_000
    this.log = options.log ?? (() => {})
  }

  isOpen(): boolean {
    return this.port !== undefined
  }

  async open(): Promise<void> {
    if (this.port !== undefined) return
    let module: { SerialPort: new (options: SerialPortOpenOptions) => SerialPortLike }
    try {
      module = (await import("serialport")) as unknown as {
        SerialPort: new (options: SerialPortOpenOptions) => SerialPortLike
      }
    } catch (error) {
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: "串口驱动需要安装可选依赖 serialport：bun add serialport",
        cause: error,
      })
    }
    const port = new module.SerialPort({
      path: this.options.serialPath,
      baudRate: this.options.baudRate ?? 9600,
      dataBits: this.options.dataBits ?? 8,
      stopBits: this.options.stopBits ?? 1,
      parity: this.options.parity ?? "none",
      autoOpen: false,
    })
    await new Promise<void>((resolve, reject) => {
      port.open((error?: Error | null) => {
        if (error) {
          reject(
            new PlcError({
              code: "CONNECT_FAILED",
              message: `${this.label} 打开失败：${error.message}`,
              cause: error,
            }),
          )
          return
        }
        resolve()
      })
    })
    this.port = port
    port.on("data", (chunk: Uint8Array) => {
      this.buffer = concatBytes(this.buffer, chunk)
    })
    port.on("error", (error: Error) => {
      this.log("warn", `${this.label} 串口错误`, { message: error.message })
      this.drop(new PlcError({ code: "CONNECTION_LOST", message: error.message, cause: error }))
    })
    port.on("close", () => {
      if (this.port === undefined) return
      this.drop(new PlcError({ code: "CONNECTION_LOST", message: `${this.label} 已关闭` }))
    })
  }

  close(): void {
    const port = this.port
    this.port = undefined
    this.buffer = new Uint8Array(0)
    if (port === undefined) return
    try {
      port.close(() => {})
    } catch {
      // 同 TCP：关闭失败不改变「已断开」这个事实。
    }
  }

  onLoss(listener: (error: PlcError) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private drop(error: PlcError): void {
    this.port = undefined
    this.buffer = new Uint8Array(0)
    const reject = this.activeReject
    this.activeReject = undefined
    reject?.(error)
    for (const listener of [...this.listeners]) listener(error)
  }

  async send(frame: Uint8Array): Promise<void> {
    const port = this.port
    if (port === undefined) {
      throw new PlcError({ code: "NOT_CONNECTED", message: `${this.label} 尚未打开` })
    }
    await new Promise<void>((resolve, reject) => {
      port.write(frame, (error?: Error | null) => {
        if (error) {
          reject(new PlcError({ code: "CONNECTION_LOST", message: error.message, cause: error }))
          return
        }
        resolve()
      })
    })
  }

  async transact(frame: Uint8Array, parser: FrameParser, timeoutMs?: number): Promise<Uint8Array> {
    const port = this.port
    if (port === undefined) {
      throw new PlcError({ code: "NOT_CONNECTED", message: `${this.label} 尚未打开` })
    }
    const limit = timeoutMs ?? this.timeoutMs
    return await new Promise<Uint8Array>((resolve, reject) => {
      const settle = new Settle(() => {
        // 同 TCP：超时后残留的半帧属于上一个请求，必须丢掉。
        this.buffer = new Uint8Array(0)
        this.activeReject = undefined
        reject(timeoutError(this.label, limit))
      }, limit)
      const onData = () => {
        if (settle.settled) return
        try {
          while (!settle.settled) {
            const result = parser(this.buffer)
            if (result === undefined) return
            if (typeof result === "number") {
              if (!Number.isSafeInteger(result) || result <= 0 || result > this.buffer.length) {
                throw new PlcError({
                  code: "PROTOCOL_ERROR",
                  message: `${this.label} 帧解析器返回了无效的跳过长度：${result}`,
                })
              }
              this.buffer = this.buffer.slice(result)
              continue
            }
            this.buffer = new Uint8Array(0)
            settle.finish(() => resolve(result))
            return
          }
        } catch (error) {
          this.buffer = new Uint8Array(0)
          settle.finish(() => reject(toPlcError(error, "PROTOCOL_ERROR")))
        }
      }
      this.activeReject = (error) => settle.finish(() => reject(error))
      port.on("data", onData)
      settle.add(() => {
        this.activeReject = undefined
        port.off("data", onData)
      })
      this.buffer = new Uint8Array(0)
      port.write(frame, (error?: Error | null) => {
        if (error && !settle.settled) {
          settle.finish(() =>
            reject(new PlcError({ code: "CONNECTION_LOST", message: error.message, cause: error })),
          )
        }
      })
    })
  }
}

export interface SerialPortOpenOptions {
  readonly path: string
  readonly baudRate: number
  readonly dataBits: number
  readonly stopBits: number
  readonly parity: string
  readonly autoOpen: boolean
}

export interface SerialPortLike {
  open(callback: (error?: Error | null) => void): void
  close(callback: (error?: Error | null) => void): void
  write(data: Uint8Array, callback?: (error?: Error | null) => void): boolean
  on(event: "data", listener: (chunk: Uint8Array) => void): void
  off(event: "data", listener: (chunk: Uint8Array) => void): void
  on(event: "error", listener: (error: Error) => void): void
  off(event: "error", listener: (error: Error) => void): void
  on(event: "close", listener: () => void): void
  off(event: "close", listener: () => void): void
}

/** 按选项建对应的传输；缺字段的错误信息要指向具体缺哪一个。 */
export function createTransport(
  options: PlcTransportOptions & { readonly kind: PlcTransportKind },
): PlcTransport {
  if (options.kind === "serial") {
    if (options.serialPath === undefined) {
      throw new PlcError({ code: "CONNECT_FAILED", message: "串口连接缺少 serialPath" })
    }
    return new SerialTransport({ ...options, serialPath: options.serialPath })
  }
  if (options.host === undefined || options.port === undefined) {
    throw new PlcError({
      code: "CONNECT_FAILED",
      message: `${options.kind} 连接缺少 host/port`,
      detail: { kind: options.kind },
    })
  }
  if (options.kind === "udp") {
    if (options.sshTunnel) {
      throw new PlcError({ code: "CONNECT_FAILED", message: "SSH 隧道只能转发 TCP 连接" })
    }
    return new UdpTransport({ ...options, host: options.host, port: options.port })
  }
  const tunnel = options.sshTunnel
  return new TcpTransport(
    { ...options, host: options.host, port: options.port },
    tunnel
      ? async () => {
          const opened = await openSshTunnel(tunnel)
          return { socket: opened.stream as unknown as SocketLike, close: opened.close }
        }
      : undefined,
  )
}
