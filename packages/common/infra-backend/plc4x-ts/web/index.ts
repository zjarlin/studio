/**
 * 浏览器半边：Web Serial API 的 `PlcTransport`。
 *
 * 和 `./backend` 的 `SerialTransport`（Node 的 `serialport`）是同一个接口的两份实现：
 * 后端打开**服务器主机**的串口，这里打开**访问者电脑**的串口（`navigator.serial`）。
 * 驱动、连接层、帧解析全部复用；只有传输层不同。
 *
 * 本文件不引用任何 `node:*`：`backend/connection.ts` 与驱动只依赖 `Uint8Array` 与纯 TS，
 * 可以直接进浏览器 bundle。Web Serial 的类型只在本地声明最小形状，不依赖 `dom` lib。
 */
import { PlcConnectionImpl } from "../backend/connection.ts"
import type { PlcConnection } from "../backend/contract.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import type { FrameParser, PlcTransport } from "../backend/transport.ts"
import type { PlcLogger } from "../backend/log.ts"
import { PlcError, toPlcError } from "../shared/errors.ts"
import type { PlcTag } from "../shared/tag.ts"
import { parsePlcUri, parsePlcUriShape } from "../shared/uri.ts"

export interface WebSerialPortFilter {
  readonly usbVendorId?: number
  readonly usbProductId?: number
}

export interface WebSerialPortInfo {
  readonly usbVendorId?: number
  readonly usbProductId?: number
}

interface WebSerialReadResult {
  readonly value?: Uint8Array
  readonly done: boolean
}

interface WebSerialReadableStreamReader {
  read(): Promise<WebSerialReadResult>
  cancel(reason?: unknown): Promise<void>
  releaseLock(): void
}

export interface WebSerialReadableStream {
  getReader(): WebSerialReadableStreamReader
}

interface WebSerialWritableStreamWriter {
  write(chunk: Uint8Array): Promise<void>
  releaseLock(): void
}

export interface WebSerialWritableStream {
  getWriter(): WebSerialWritableStreamWriter
}

export interface WebSerialOpenOptions {
  readonly baudRate: number
  readonly dataBits?: 5 | 6 | 7 | 8
  readonly stopBits?: 1 | 2
  readonly parity?: "none" | "even" | "odd"
  readonly bufferSize?: number
  readonly flowControl?: "none" | "hardware"
}

/** 浏览器 `SerialPort` 的最小结构形状（`navigator.serial.requestPort()` 的返回值）。 */
export interface WebSerialPortLike {
  readonly readable: WebSerialReadableStream | null
  readonly writable: WebSerialWritableStream | null
  open(options: WebSerialOpenOptions): Promise<void>
  close(): Promise<void>
  getInfo?(): WebSerialPortInfo
}

interface WebSerialApiLike {
  getPorts(): Promise<WebSerialPortLike[]>
  requestPort(options?: { readonly filters?: readonly WebSerialPortFilter[] }): Promise<WebSerialPortLike>
}

function webSerialApi(): WebSerialApiLike | undefined {
  const nav = (globalThis as { readonly navigator?: { readonly serial?: unknown } }).navigator
  const serial = nav?.serial as Partial<WebSerialApiLike> | undefined
  if (
    serial === undefined ||
    typeof serial.getPorts !== "function" ||
    typeof serial.requestPort !== "function"
  ) {
    return undefined
  }
  return serial as WebSerialApiLike
}

/** 当前环境有没有 Web Serial（Chromium + 安全上下文）。 */
export function webSerialSupported(): boolean {
  return webSerialApi() !== undefined
}

/** 本站点**已经授权过**的串口；不会弹窗，也没有全量枚举。 */
export async function listGrantedWebSerialPorts(): Promise<WebSerialPortLike[]> {
  const api = webSerialApi()
  if (api === undefined) return []
  return await api.getPorts()
}

/**
 * 让用户选一个串口（浏览器原生选口窗口）。
 *
 * **必须在点击回调里同步调用**（浏览器要求用户手势）；用户取消会抛 `NotFoundError`。
 */
export async function requestWebSerialPort(
  filters?: readonly WebSerialPortFilter[],
): Promise<WebSerialPortLike> {
  const api = webSerialApi()
  if (api === undefined) {
    throw new PlcError({
      code: "UNSUPPORTED_OPERATION",
      message:
        "当前浏览器不支持 Web Serial（需要 Chrome/Edge 等 Chromium 浏览器，且页面为 HTTPS 或 localhost）",
    })
  }
  return await api.requestPort(
    filters !== undefined && filters.length > 0 ? { filters: [...filters] } : undefined,
  )
}

/** 端口身份：只有 USB 转串口才有 VID/PID，板载串口通常为空。 */
export function webSerialPortInfo(port: WebSerialPortLike): WebSerialPortInfo {
  const info = port.getInfo?.() ?? {}
  return {
    ...(info.usbVendorId === undefined ? {} : { usbVendorId: info.usbVendorId }),
    ...(info.usbProductId === undefined ? {} : { usbProductId: info.usbProductId }),
  }
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b.slice()
  if (b.length === 0) return a.slice()
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

/** 与 `backend/transport.ts` 同语义的「只结算一次 + 清理监听 + 定时器」。 */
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

export interface WebSerialTransportOptions {
  readonly port: WebSerialPortLike
  readonly label?: string
  readonly baudRate?: number
  readonly dataBits?: 5 | 6 | 7 | 8
  readonly stopBits?: 1 | 2
  readonly parity?: "none" | "even" | "odd"
  readonly timeoutMs?: number
  readonly log?: PlcLogger
}

/**
 * Web Serial 版 `PlcTransport`：读写流 → 累积缓冲 → `FrameParser`，与 `SerialTransport` 同语义。
 *
 * 一个端口同一时间只能有一个读锁 / 一个写锁：读循环独占 reader，写请求排队后取 writer
 * 写完即释放，避免多条写并发时 `getWriter()` 抛 `TypeError`。
 */
export class WebSerialTransport implements PlcTransport {
  readonly kind = "serial" as const
  readonly label: string
  private readonly port: WebSerialPortLike
  private readonly baudRate: number
  private readonly dataBits: 5 | 6 | 7 | 8
  private readonly stopBits: 1 | 2
  private readonly parity: "none" | "even" | "odd"
  private readonly timeoutMs: number
  private readonly log: PlcLogger
  private opened = false
  private closing = false
  private reader: WebSerialReadableStreamReader | undefined
  private buffer: Uint8Array = new Uint8Array(0)
  private activeReject: ((error: PlcError) => void) | undefined
  private dataListener: (() => void) | undefined
  private writeQueue: Promise<void> = Promise.resolve()
  private readonly listeners = new Set<(error: PlcError) => void>()

  constructor(options: WebSerialTransportOptions) {
    this.port = options.port
    this.label = options.label ?? "web-serial://port"
    this.baudRate = options.baudRate ?? 9600
    this.dataBits = options.dataBits ?? 8
    this.stopBits = options.stopBits ?? 1
    this.parity = options.parity ?? "none"
    this.timeoutMs = options.timeoutMs ?? 3_000
    this.log = options.log ?? (() => {})
  }

  isOpen(): boolean {
    return this.opened
  }

  async open(): Promise<void> {
    if (this.opened) return
    this.closing = false
    try {
      await this.port.open({
        baudRate: this.baudRate,
        dataBits: this.dataBits,
        stopBits: this.stopBits,
        parity: this.parity,
      })
    } catch (error) {
      throw new PlcError({
        code: "CONNECT_FAILED",
        message: `${this.label} 打开失败：${error instanceof Error ? error.message : String(error)}`,
        cause: error,
      })
    }
    const readable = this.port.readable
    if (readable === null) {
      try {
        await this.port.close()
      } catch {
        // 关闭失败不掩盖「没有可读流」这条根因。
      }
      throw new PlcError({ code: "CONNECT_FAILED", message: `${this.label} 没有可读流` })
    }
    this.opened = true
    this.reader = readable.getReader()
    void this.readLoop(this.reader)
  }

  private async readLoop(reader: WebSerialReadableStreamReader): Promise<void> {
    try {
      while (this.opened && !this.closing) {
        const { value, done } = await reader.read()
        if (done) break
        if (value !== undefined && value.length > 0) {
          this.buffer = concatBytes(this.buffer, value)
          this.dataListener?.()
        }
      }
      if (!this.closing && this.opened) {
        this.drop(new PlcError({ code: "CONNECTION_LOST", message: `${this.label} 已断开` }))
      }
    } catch (error) {
      if (!this.closing) {
        this.drop(
          new PlcError({
            code: "CONNECTION_LOST",
            message: `${this.label} 读取失败：${error instanceof Error ? error.message : String(error)}`,
            cause: error,
          }),
        )
      }
    }
  }

  close(): void {
    this.opened = false
    this.closing = true
    this.buffer = new Uint8Array(0)
    const reader = this.reader
    this.reader = undefined
    void (async () => {
      try {
        await reader?.cancel()
      } catch {
        // 已断开的流取消失败不影响关闭。
      }
      try {
        reader?.releaseLock()
      } catch {
        // 同上。
      }
      try {
        await this.port.close()
      } catch {
        // 同上：关闭失败不改变「已断开」这个事实。
      }
    })()
  }

  onLoss(listener: (error: PlcError) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private drop(error: PlcError): void {
    this.opened = false
    this.buffer = new Uint8Array(0)
    const reader = this.reader
    this.reader = undefined
    if (reader !== undefined) {
      void reader.cancel().catch(() => {})
    }
    const reject = this.activeReject
    this.activeReject = undefined
    reject?.(error)
    for (const listener of [...this.listeners]) listener(error)
  }

  private write(frame: Uint8Array): Promise<void> {
    const run = async (): Promise<void> => {
      if (!this.opened) {
        throw new PlcError({ code: "NOT_CONNECTED", message: `${this.label} 尚未打开` })
      }
      const writable = this.port.writable
      if (writable === null) {
        throw new PlcError({ code: "NOT_CONNECTED", message: `${this.label} 没有可写流` })
      }
      const writer = writable.getWriter()
      try {
        await writer.write(frame)
      } finally {
        writer.releaseLock()
      }
    }
    const next = this.writeQueue.then(run, run)
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  async send(frame: Uint8Array): Promise<void> {
    if (!this.opened) {
      throw new PlcError({ code: "NOT_CONNECTED", message: `${this.label} 尚未打开` })
    }
    try {
      await this.write(frame)
    } catch (error) {
      if (error instanceof PlcError) throw error
      throw new PlcError({
        code: "CONNECTION_LOST",
        message: `${this.label} 写入失败：${error instanceof Error ? error.message : String(error)}`,
        cause: error,
      })
    }
  }

  async transact(frame: Uint8Array, parser: FrameParser, timeoutMs?: number): Promise<Uint8Array> {
    if (!this.opened) {
      throw new PlcError({ code: "NOT_CONNECTED", message: `${this.label} 尚未打开` })
    }
    const limit = timeoutMs ?? this.timeoutMs
    return await new Promise<Uint8Array>((resolve, reject) => {
      const settle = new Settle(() => {
        this.buffer = new Uint8Array(0)
        this.activeReject = undefined
        reject(
          new PlcError({
            code: "TIMEOUT",
            message: `${this.label} 等待响应超时（${limit} ms）`,
            detail: { label: this.label, timeoutMs: limit },
          }),
        )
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
      this.dataListener = onData
      this.activeReject = (error) => settle.finish(() => reject(error))
      settle.add(() => {
        if (this.dataListener === onData) this.dataListener = undefined
        this.activeReject = undefined
      })
      this.buffer = new Uint8Array(0)
      void this.write(frame).then(
        () => undefined,
        (error: unknown) => {
          if (settle.settled) return
          settle.finish(() =>
            reject(
              error instanceof PlcError
                ? error
                : new PlcError({
                    code: "CONNECTION_LOST",
                    message: `${this.label} 写入失败：${error instanceof Error ? error.message : String(error)}`,
                    cause: error,
                  }),
            ),
          )
        },
      )
    })
  }
}

export interface WebSerialConnectionOptions {
  /** 规范 URI，如 `modbus-rtu:///web-serial?baud-rate=9600&data-bits=8&stop-bits=1&parity=none`。 */
  readonly uri: string
  readonly port: WebSerialPortLike
  readonly tags?: readonly PlcTag[]
  readonly name?: string
  readonly timeoutMs?: number
  readonly log?: PlcLogger
}

/**
 * 用一条串口 URI + 一个已授权的 Web Serial 端口建连接。
 *
 * 驱动从 `BUILTIN_DRIVERS` 里按 URI 协议取；连接/编解码/地址解析与后端完全同一份代码。
 */
export function createWebSerialConnection(options: WebSerialConnectionOptions): PlcConnection {
  const shape = parsePlcUriShape(options.uri)
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === shape.protocol)
  if (driver === undefined) {
    throw new PlcError({
      code: "UNSUPPORTED_OPERATION",
      message: `未注册的 PLC 协议：${shape.protocol}`,
    })
  }
  if (driver.transportKind !== "serial") {
    throw new PlcError({
      code: "UNSUPPORTED_OPERATION",
      message: `协议 ${driver.protocol} 不是串口协议，不能走 Web Serial`,
    })
  }
  const parsed = parsePlcUri(options.uri, driver)
  const serial = parsed.options.serial ?? {
    baudRate: 9600,
    dataBits: 8 as const,
    stopBits: 1 as const,
    parity: "none" as const,
  }
  const timeoutMs = options.timeoutMs ?? parsed.options.timeoutMs ?? 3_000
  const transport = new WebSerialTransport({
    port: options.port,
    label: `web-serial://${parsed.serialPath ?? "port"}`,
    baudRate: serial.baudRate,
    dataBits: serial.dataBits,
    stopBits: serial.stopBits,
    parity: serial.parity,
    timeoutMs,
    ...(options.log === undefined ? {} : { log: options.log }),
  })
  return new PlcConnectionImpl({
    id: options.name ?? `web-serial://${parsed.serialPath ?? shape.protocol}`,
    driver,
    transport,
    uri: parsed.redacted,
    protocolParams: parsed.protocolParams,
    ...(parsed.auth === undefined ? {} : { auth: parsed.auth }),
    tags: [...(options.tags ?? [])],
    timeoutMs,
    reconnect: parsed.options.reconnect ?? true,
    ...(parsed.options.zeroBased === undefined ? {} : { zeroBased: parsed.options.zeroBased }),
    ...(parsed.options.dataFormat === undefined ? {} : { dataFormat: parsed.options.dataFormat }),
    ...(parsed.station === undefined ? {} : { station: parsed.station }),
    ...(options.log === undefined ? {} : { log: options.log }),
  })
}

export type { PlcConnection, PlcTag }
