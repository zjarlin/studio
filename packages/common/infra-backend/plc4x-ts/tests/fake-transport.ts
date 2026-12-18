import { PlcError } from "../shared/errors.ts"
import type { FrameParser, PlcTransport, PlcTransportKind } from "../backend/transport.ts"

/**
 * 测试用假传输：把发出去的帧交给 `handler`，由它回一帧。
 *
 * 这样驱动测试**不需要**开 socket、不需要真设备，也就能把「帧长什么样」
 * 写成断言。`handler` 返回 `undefined` 表示「设备不回」，用来测超时。
 */
export interface RecordedFrame {
  readonly frame: Uint8Array
  readonly at: number
}

export class FakeTransport implements PlcTransport {
  readonly kind: PlcTransportKind
  readonly label = "fake://plc"
  readonly sent: RecordedFrame[] = []
  opens = 0
  closes = 0
  private readonly lossListeners = new Set<(error: PlcError) => void>()
  private readonly queue: Uint8Array[] = []
  private opened = false

  constructor(
    readonly handler: (
      frame: Uint8Array,
    ) => Uint8Array | undefined | Promise<Uint8Array | undefined>,
    kind: PlcTransportKind = "tcp",
  ) {
    this.kind = kind
  }

  /** 预置一段「主动上报」或「迟到响应」的数据：下一次 transact 先消费它。 */
  push(bytes: Uint8Array): void {
    this.queue.push(bytes)
  }

  isOpen(): boolean {
    return this.opened
  }

  async open(): Promise<void> {
    this.opened = true
    this.opens += 1
  }

  close(): void {
    this.opened = false
    this.closes += 1
  }

  onLoss(listener: (error: PlcError) => void): () => void {
    this.lossListeners.add(listener)
    return () => this.lossListeners.delete(listener)
  }

  /** 模拟对端掉线。 */
  drop(message = "测试注入断线"): void {
    this.opened = false
    for (const listener of [...this.lossListeners]) {
      listener(new PlcError({ code: "CONNECTION_LOST", message }))
    }
  }

  async send(frame: Uint8Array): Promise<void> {
    this.sent.push({ frame: frame.slice(), at: Date.now() })
  }

  async transact(frame: Uint8Array, parser: FrameParser): Promise<Uint8Array> {
    if (!this.opened) throw new PlcError({ code: "NOT_CONNECTED", message: "假传输未打开" })
    this.sent.push({ frame: frame.slice(), at: Date.now() })
    const queued = this.queue.shift()
    const response = queued ?? (await this.handler(frame))
    if (response === undefined) {
      throw new PlcError({ code: "TIMEOUT", message: "假传输：设备未响应" })
    }
    let buffer = response.slice()
    while (true) {
      const body = parser(buffer)
      if (body === undefined) {
        throw new PlcError({ code: "PROTOCOL_ERROR", message: "假传输：响应不构成完整帧" })
      }
      if (typeof body === "number") {
        if (body <= 0 || body > buffer.length) {
          throw new PlcError({ code: "PROTOCOL_ERROR", message: "假传输：跳过长度无效" })
        }
        buffer = buffer.slice(body)
        continue
      }
      return body
    }
  }
}

/** 把十六进制串转字节，测试里写帧样本用。 */
export function hex(text: string): Uint8Array {
  const clean = text.replace(/[\s:]/gu, "")
  const out = new Uint8Array(clean.length / 2)
  for (let index = 0; index < out.length; index += 1) {
    out[index] = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16)
  }
  return out
}

/** 把字节转十六进制串，断言用（忽略大小写与空格）。 */
export function toHex(bytes: Uint8Array): string {
  let out = ""
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0")
  return out
}

/** 大端 16 位拼接，便于在测试里造响应。 */
export function be16(value: number): [number, number] {
  return [(value >>> 8) & 0xff, value & 0xff]
}

/** 用小端解释两个字节（Modbus 寄存器原始值）。 */
export function le16(high: number, low: number): number {
  return (high << 8) | low
}
