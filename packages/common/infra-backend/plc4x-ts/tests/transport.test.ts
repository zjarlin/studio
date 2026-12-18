import { afterEach, describe, expect, test } from "bun:test"
import * as dgram from "node:dgram"
import * as net from "node:net"

import { TraceTransport, hexDump, probeTcp } from "../backend/debug/index.ts"
import { PlcError } from "../shared/errors.ts"
import { TcpTransport, UdpTransport, concatBytes } from "../backend/transport.ts"

/**
 * 真 socket 的传输层用例。
 *
 * **为什么要开真 socket**：驱动测试全部走 `FakeTransport`，它不碰 socket，所以
 * 「接收到的字节没有传给等待中的事务」这类缺陷在假传输上是隐形的 —— 假传输里
 * `handler` 是同步返回的，等于跳过了整条接收链路。曾经真的这样漏过一次：
 * TCP `transact()` 建了 `data` 处理器却从没挂到 socket 上，真实设备每次都只能
 * 等到超时，而单元测试全绿。
 */

/** 只回一小段固定字节的 TCP 服务端；每个连接独立，便于测「一问一答」。 */
interface TcpServerHandle {
  readonly port: number
  readonly received: Uint8Array[]
  readonly connections: net.Socket[]
  close: () => Promise<void>
}

async function startTcpServer(
  onData: (chunk: Uint8Array, socket: net.Socket) => void,
): Promise<TcpServerHandle> {
  const received: Uint8Array[] = []
  const connections: net.Socket[] = []
  const server = net.createServer((socket) => {
    connections.push(socket)
    socket.on("error", () => {})
    socket.on("data", (chunk: Uint8Array) => {
      received.push(new Uint8Array(chunk))
      onData(chunk, socket)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  const port = typeof address === "object" && address !== null ? address.port : 0
  return {
    port,
    received,
    connections,
    async close() {
      for (const socket of connections) socket.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

/** 帧格式：2 字节大端长度 + 载荷。让用例能独立验证「切帧」是否走通。 */
const lengthPrefixed = (buffer: Uint8Array): Uint8Array | undefined => {
  if (buffer.length < 2) return undefined
  const need = (buffer[0]! << 8) | buffer[1]!
  if (buffer.length < need + 2) return undefined
  return buffer.subarray(2, need + 2)
}

const frame = (...payload: number[]): Uint8Array => {
  const out = new Uint8Array(payload.length + 2)
  out[0] = (payload.length >>> 8) & 0xff
  out[1] = payload.length & 0xff
  out.set(payload, 2)
  return out
}

let cleanup: Array<() => Promise<void> | void> = []

afterEach(async () => {
  for (const run of cleanup.reverse()) await run()
  cleanup = []
})

describe("TCP 传输（真 socket）", () => {
  test("一问一答：收到的载荷能交回调用方，且发出去的帧逐字节正确", async () => {
    const server = await startTcpServer((chunk, socket) => socket.write(frame(...chunk)))
    cleanup.push(() => server.close())

    const transport = new TcpTransport({ host: "127.0.0.1", port: server.port, timeoutMs: 1_000 })
    cleanup.push(() => transport.close())
    await transport.open()
    expect(transport.isOpen()).toBe(true)

    const body = await transport.transact(new Uint8Array([0xaa, 0xbb]), lengthPrefixed)
    expect(Array.from(body)).toEqual([0xaa, 0xbb])
    expect(Array.from(server.received[0]!)).toEqual([0xaa, 0xbb])
  })

  test("响应被拆成多个 TCP 分段时仍能拼出整帧", async () => {
    const server = await startTcpServer((_chunk, socket) => {
      const full = frame(1, 2, 3, 4)
      // 故意分段：先 1 字节，剩下的隔一拍再写。TCP 分段是常态，不是异常。
      socket.write(full.subarray(0, 1))
      setTimeout(() => socket.write(full.subarray(1)), 10)
    })
    cleanup.push(() => server.close())

    const transport = new TcpTransport({ host: "127.0.0.1", port: server.port, timeoutMs: 1_000 })
    cleanup.push(() => transport.close())
    await transport.open()
    const body = await transport.transact(new Uint8Array([1]), lengthPrefixed)
    expect(Array.from(body)).toEqual([1, 2, 3, 4])
  })

  test("一次响应里多带了下一帧的字节：只交出本次那一帧，残留不污染下一次", async () => {
    let round = 0
    const server = await startTcpServer((_chunk, socket) => {
      round += 1
      if (round === 1) {
        // 把第一帧和第二帧粘在一起写：设备/网关合并发送很常见。
        socket.write(concatBytes(frame(0x11), frame(0x22)))
        return
      }
      socket.write(frame(0x33))
    })
    cleanup.push(() => server.close())

    const transport = new TcpTransport({ host: "127.0.0.1", port: server.port, timeoutMs: 1_000 })
    cleanup.push(() => transport.close())
    await transport.open()

    const first = await transport.transact(new Uint8Array([1]), lengthPrefixed)
    expect(Array.from(first)).toEqual([0x11])
    // 第二帧属于「下一次请求」，本次不能顺手吃掉，否则下一次读会拿到上一轮的值。
    const second = await transport.transact(new Uint8Array([2]), lengthPrefixed)
    expect(Array.from(second)).toEqual([0x33])
  })

  test("设备不回：抛出 TIMEOUT，且留下的事务槽被清掉（后续请求还能用）", async () => {
    let silent = true
    const server = await startTcpServer((chunk, socket) => {
      if (silent) return
      socket.write(frame(...chunk))
    })
    cleanup.push(() => server.close())

    const transport = new TcpTransport({ host: "127.0.0.1", port: server.port, timeoutMs: 120 })
    cleanup.push(() => transport.close())
    await transport.open()

    const error = await transport
      .transact(new Uint8Array([1]), lengthPrefixed)
      .catch((caught) => caught)
    expect(error).toBeInstanceOf(PlcError)
    expect((error as PlcError).code).toBe("TIMEOUT")

    silent = false
    const body = await transport.transact(new Uint8Array([9]), lengthPrefixed)
    expect(Array.from(body)).toEqual([9])
  })

  test("等待中链路被对端关闭：立刻失败而不是干等超时", async () => {
    const server = await startTcpServer((_chunk, socket) => {
      // 收下请求就断开：模拟设备重启 / 网关掉线。
      setTimeout(() => socket.destroy(), 5)
    })
    cleanup.push(() => server.close())

    // 超时给到 5 秒：如果实现「等超时」，这条用例会慢到肉眼可见。
    const transport = new TcpTransport({ host: "127.0.0.1", port: server.port, timeoutMs: 5_000 })
    cleanup.push(() => transport.close())
    await transport.open()

    const started = Date.now()
    const error = await transport
      .transact(new Uint8Array([1]), lengthPrefixed)
      .catch((caught) => caught)
    const elapsed = Date.now() - started
    expect((error as PlcError).code).toBe("CONNECTION_LOST")
    expect(elapsed).toBeLessThan(2_000)
    expect(transport.isOpen()).toBe(false)
  })

  test("共享连接上的非本事务帧按解析器指示跳过，继续读取后续响应", async () => {
    const server = await startTcpServer((_chunk, socket) => {
      const noise = frame(0xff, 0x01)
      const reply = frame(5, 6)
      socket.write(Buffer.concat([Buffer.from(noise), Buffer.from(reply)]))
    })
    cleanup.push(() => server.close())

    const skipAware = (buffer: Uint8Array): Uint8Array | number | undefined => {
      if (buffer.length < 2) return undefined
      const total = ((buffer[0] ?? 0) << 8) + (buffer[1] ?? 0) + 2
      if (buffer.length < total) return undefined
      if (buffer[2] === 0xff) return total
      return buffer.subarray(2, total)
    }
    const transport = new TcpTransport({ host: "127.0.0.1", port: server.port, timeoutMs: 500 })
    cleanup.push(() => transport.close())
    await transport.open()
    const body = await transport.transact(new Uint8Array([1]), skipAware)
    expect(Array.from(body)).toEqual([5, 6])
  })

  test("响应帧非法：抛 PROTOCOL_ERROR，不把半个值交给驱动", async () => {
    const server = await startTcpServer((_chunk, socket) => {
      // 声明 8 字节，只给 2 字节：长度与实际不符。
      socket.write(Uint8Array.of(0x00, 0x08, 0x01, 0x02))
    })
    cleanup.push(() => server.close())

    const transport = new TcpTransport({ host: "127.0.0.1", port: server.port, timeoutMs: 300 })
    cleanup.push(() => transport.close())
    await transport.open()

    const error = await transport
      .transact(new Uint8Array([1]), () => {
        throw new PlcError({ code: "PROTOCOL_ERROR", message: "长度字段与帧长不符" })
      })
      .catch((caught) => caught)
    expect((error as PlcError).code).toBe("PROTOCOL_ERROR")
  })

  test("未连接就收发：报 NOT_CONNECTED，不是静默丢帧", async () => {
    const transport = new TcpTransport({ host: "127.0.0.1", port: 1 })
    await expect(transport.transact(new Uint8Array([1]), lengthPrefixed)).rejects.toThrow(
      /尚未连接/u,
    )
    await expect(transport.send(new Uint8Array([1]))).rejects.toThrow(/尚未连接/u)
  })

  test("建链被拒：CONNECT_FAILED，且不留下半开的 socket", async () => {
    const server = await startTcpServer(() => {})
    const closedPort = server.port
    await server.close()

    const transport = new TcpTransport({
      host: "127.0.0.1",
      port: closedPort,
      connectTimeoutMs: 300,
    })
    const error = await transport.open().catch((caught) => caught)
    expect((error as PlcError).code).toBe("CONNECT_FAILED")
    expect(transport.isOpen()).toBe(false)
  })
})

describe("UDP 传输（真 socket）", () => {
  test("一个数据报一问一答", async () => {
    const socket = dgram.createSocket("udp4")
    socket.on("message", (message, remote) => {
      socket.send(Buffer.from(frame(...message)), remote.port, remote.address)
    })
    await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve))
    const port = socket.address().port
    cleanup.push(() => new Promise<void>((resolve) => socket.close(() => resolve())))

    const transport = new UdpTransport({ host: "127.0.0.1", port, timeoutMs: 500 })
    cleanup.push(() => transport.close())
    await transport.open()
    const body = await transport.transact(new Uint8Array([5, 6]), lengthPrefixed)
    expect(Array.from(body)).toEqual([5, 6])
  })

  test("数据报不构成完整帧：PROTOCOL_ERROR（UDP 没有「再等等」这回事）", async () => {
    const socket = dgram.createSocket("udp4")
    socket.on("message", (_message, remote) => {
      socket.send(Buffer.from([0x00, 0x09, 0x01]), remote.port, remote.address)
    })
    await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve))
    const port = socket.address().port
    cleanup.push(() => new Promise<void>((resolve) => socket.close(() => resolve())))

    const transport = new UdpTransport({ host: "127.0.0.1", port, timeoutMs: 400 })
    cleanup.push(() => transport.close())
    await transport.open()
    const error = await transport.transact(new Uint8Array([1]), lengthPrefixed).catch((c) => c)
    expect((error as PlcError).code).toBe("PROTOCOL_ERROR")
  })
})

describe("调试工具", () => {
  test("TraceTransport 记录收发的原始字节，驱动侧代码一行不改", async () => {
    const server = await startTcpServer((chunk, socket) => socket.write(frame(...chunk)))
    cleanup.push(() => server.close())

    const inner = new TcpTransport({ host: "127.0.0.1", port: server.port, timeoutMs: 1_000 })
    const traced = new TraceTransport(inner)
    cleanup.push(() => traced.close())
    await traced.open()
    await traced.transact(new Uint8Array([0xde, 0xad]), lengthPrefixed)

    expect(traced.kind).toBe("tcp")
    expect(traced.frames.map((entry) => entry.direction)).toEqual(["tx", "rx"])
    // seq 跨方向连续递增：日志里能直接按序号对齐。
    expect(traced.frames.map((entry) => entry.seq)).toEqual([1, 2])
    expect(Array.from(traced.frames[0]!.bytes)).toEqual([0xde, 0xad])
    // rx 记的是**线上原始字节**（含协议头），body 才是剥出来的载荷。
    expect(Array.from(traced.frames[1]!.bytes)).toEqual([0x00, 0x02, 0xde, 0xad])
    expect(Array.from(traced.frames[1]!.body!)).toEqual([0xde, 0xad])
    expect(traced.dump()).toContain("#1 tx 2B")
    expect(traced.dump()).toContain("#2 rx 4B")
  })

  test("TraceTransport 超限时丢最老的条目（长连现场别无限涨内存）", async () => {
    const server = await startTcpServer((chunk, socket) => socket.write(frame(...chunk)))
    cleanup.push(() => server.close())

    const inner = new TcpTransport({ host: "127.0.0.1", port: server.port, timeoutMs: 1_000 })
    const traced = new TraceTransport(inner, { limit: 3 })
    cleanup.push(() => traced.close())
    await traced.open()
    for (const value of [1, 2, 3]) {
      await traced.transact(new Uint8Array([value]), lengthPrefixed)
    }
    expect(traced.frames).toHaveLength(3)
    expect(traced.frames.map((entry) => entry.seq)).toEqual([4, 5, 6])
    traced.clear()
    expect(traced.frames).toHaveLength(0)
  })

  test("TraceTransport 的 onEntry 实时回调（接宿主日志用）", async () => {
    const seen: string[] = []
    const server = await startTcpServer((chunk, socket) => socket.write(frame(...chunk)))
    cleanup.push(() => server.close())

    const inner = new TcpTransport({ host: "127.0.0.1", port: server.port, timeoutMs: 1_000 })
    const traced = new TraceTransport(inner, {
      onEntry: (entry) => seen.push(`${entry.direction}:${entry.bytes.length}`),
    })
    cleanup.push(() => traced.close())
    await traced.open()
    await traced.transact(new Uint8Array([7]), lengthPrefixed)
    expect(seen).toEqual(["tx:1", "rx:3"])
  })

  test("probeTcp 只建链不发字节（PLC 不该被探测报文惊动）", async () => {
    const server = await startTcpServer(() => {})
    cleanup.push(() => server.close())

    const result = await probeTcp({ host: "127.0.0.1", port: server.port, timeoutMs: 500 })
    expect(result.reachable).toBe(true)
    expect(result.latencyMs).toBeGreaterThanOrEqual(0)
    // 探针没有写任何东西：服务端一条数据都不该收到。
    expect(server.received).toHaveLength(0)
    expect(result.error).toBeUndefined()
  })

  test("probeTcp 端口不通：reachable=false 并带 CONNECT_FAILED", async () => {
    const server = await startTcpServer(() => {})
    const port = server.port
    await server.close()

    const result = await probeTcp({ host: "127.0.0.1", port, timeoutMs: 300 })
    expect(result.reachable).toBe(false)
    expect(result.error?.code).toBe("CONNECT_FAILED")
  })

  // `probeTcp` 的**超时**分支没有真 socket 用例：要造出「包被静默丢弃」需要一个黑洞地址，
  // 而本机跑着 TUN 代理，`192.0.2.1` / 不存在的域名都会被它接住（实测 reachable: true），
  // 断言「不可达」只是在描述本机网络环境，不是在被测代码。确定性可覆盖的是下面这条
  // 「端口明确拒绝」，以及上面的建链成功路径。
  test("probeTcp 连被拒的端口：reachable=false，错误码 CONNECT_FAILED", async () => {
    const result = await probeTcp({ host: "127.0.0.1", port: 1, timeoutMs: 500 })
    expect(result.reachable).toBe(false)
    expect(result.error?.code).toBe("CONNECT_FAILED")
  })

  test("hexDump：偏移列 + ASCII 列，不可打印字节显示为点", () => {
    const dump = hexDump(Uint8Array.of(0x46, 0x49, 0x4e, 0x53, 0x00, 0x01, 0xff, 0x41))
    const lines = dump.split("\n")
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain("0000")
    expect(lines[0]).toContain("46 49 4e 53 00 01 ff 41")
    expect(lines[0]).toContain("|FINS...A|")
    // 关闭 ASCII 列时只留十六进制，便于机器比对。
    expect(hexDump(Uint8Array.of(0x01), { ascii: false })).toBe("0000  01")
  })

  test("hexDump：超过一行时按 bytesPerLine 折行并推进偏移", () => {
    const bytes = Uint8Array.from({ length: 20 }, (_, index) => index)
    const lines = hexDump(bytes, { bytesPerLine: 8, ascii: false }).split("\n")
    expect(lines).toHaveLength(3)
    expect(lines[0]).toStartWith("0000")
    expect(lines[1]).toStartWith("0008")
    expect(lines[2]).toStartWith("0010")
    expect(lines[2]).toContain("10 11 12 13")
  })
})
