import { describe, expect, test } from "bun:test"

import {
  WebSerialTransport,
  createWebSerialConnection,
  webSerialPortInfo,
  type WebSerialOpenOptions,
  type WebSerialPortLike,
} from "../web/index.ts"
import { PlcError } from "../shared/errors.ts"

/**
 * 假 Web Serial 端口：`read()` 从队列取块，`write()` 把写入内容回显到队列里，
 * 这样不装浏览器、也能验证读循环 → 缓冲 → FrameParser / 连接层的完整链路。
 */
class FakeWebSerialPort implements WebSerialPortLike {
  opened: WebSerialOpenOptions | undefined
  closed = false
  private queue: Uint8Array[] = []
  private pending: ((result: { value?: Uint8Array; done: boolean }) => void) | undefined
  private ended = false

  readable = {
    getReader: () => ({
      read: () => {
        if (this.queue.length > 0) {
          return Promise.resolve({ value: this.queue.shift()!, done: false })
        }
        if (this.ended) return Promise.resolve({ value: undefined, done: true })
        return new Promise<{ value?: Uint8Array; done: boolean }>((resolve) => {
          this.pending = resolve
        })
      },
      cancel: async () => {
        this.ended = true
        this.pending?.({ value: undefined, done: true })
        this.pending = undefined
      },
      releaseLock: () => {},
    }),
  }

  writable = {
    getWriter: () => ({
      write: async (chunk: Uint8Array) => {
        // 回显写入：测试只需验证字节确实发到了端口、又能被读回来。
        if (this.pending !== undefined) {
          const resolve = this.pending
          this.pending = undefined
          resolve({ value: chunk.slice(), done: false })
        } else {
          this.queue.push(chunk.slice())
        }
      },
      releaseLock: () => {},
    }),
  }

  async open(options: WebSerialOpenOptions): Promise<void> {
    this.opened = options
  }

  async close(): Promise<void> {
    this.closed = true
    this.ended = true
  }

  getInfo() {
    return { usbVendorId: 0x0403, usbProductId: 0x6001 }
  }
}

describe("WebSerialTransport", () => {
  test("open 把串口参数交给浏览器，transact 走读流并切出一帧", async () => {
    const port = new FakeWebSerialPort()
    const transport = new WebSerialTransport({
      port,
      label: "web-serial://test",
      baudRate: 19200,
      dataBits: 8,
      stopBits: 1,
      parity: "even",
      timeoutMs: 200,
    })
    await transport.open()
    expect(port.opened).toEqual({
      baudRate: 19200,
      dataBits: 8,
      stopBits: 1,
      parity: "even",
    })
    const request = new Uint8Array([0x01, 0x03])
    const response = await transport.transact(request, (buffer) =>
      buffer.length >= 2 ? buffer.slice(0, 2) : undefined,
    )
    expect([...response]).toEqual([0x01, 0x03])
    transport.close()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(port.closed).toBe(true)
  })

  test("超时得到 TIMEOUT；端口断开时 onLoss 收到 CONNECTION_LOST", async () => {
    const port = new FakeWebSerialPort()
    const transport = new WebSerialTransport({ port, timeoutMs: 20 })
    await transport.open()
    // 让写出去的帧被吞掉：没有响应可解析。
    await expect(transport.transact(new Uint8Array([1]), () => undefined)).rejects.toThrow(/超时/)
    const losses: string[] = []
    transport.onLoss((error) => losses.push(error.code))
    const reader = port.readable.getReader()
    await reader.cancel()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(losses).toEqual(["CONNECTION_LOST"])
  })
})

describe("createWebSerialConnection", () => {
  test("串口驱动可建连；非串口协议显式拒绝", () => {
    const port = new FakeWebSerialPort()
    const connection = createWebSerialConnection({
      uri: "modbus-rtu:///web-serial?baud-rate=9600&data-bits=8&stop-bits=1&parity=none&unit-id=1",
      port,
    })
    expect(connection.protocol).toBe("modbus-rtu")
    expect(() =>
      createWebSerialConnection({ uri: "modbus-tcp://10.0.0.5:502", port }),
    ).toThrow(PlcError)
  })

  test("webSerialPortInfo 只带出存在的 VID/PID", () => {
    expect(webSerialPortInfo(new FakeWebSerialPort())).toEqual({
      usbVendorId: 0x0403,
      usbProductId: 0x6001,
    })
  })
})
