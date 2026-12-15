/**
 * 表计协议的**端到端**联调：真开 TCP、真跑 `TcpTransport` → `PlcConnectionImpl` → 645 / 188 驱动。
 *
 * 为什么单测不够：`tests/dlt645.test.ts` / `tests/cjt188.test.ts` 全部走 `FakeTransport`，
 * 它把「发出去的帧」直接喂给 handler，绕过了 socket。真实链路上出过的问题（`transact`
 * 的接收处理没挂到 socket 上，所有真设备只能等到超时）在假传输上是隐形的。
 *
 * 这里起的是**软表**：它按协议规定的帧界、`+33H`、BCD、校验和自己组应答，
 * 不复用被测驱动的组帧函数，避免「用被测代码验证被测代码」。
 * 它验证的是「驱动 + 连接 + 传输在真 socket 上闭合」，**不代表任何真实厂家的表会这样应答**。
 */
import { afterEach, describe, expect, test } from "bun:test"
import * as net from "node:net"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { createCjt188Driver } from "../backend/drivers/cjt188/index.ts"
import { createDlt645Driver } from "../backend/drivers/dlt645/index.ts"
import { TcpTransport } from "../backend/transport.ts"
import type { PlcTag } from "../shared/tag.ts"

/* ------------------------------------------------------------------ 软表骨架 */

interface SoftMeter {
  readonly port: number
  /** 收到的请求帧（已去掉前导 FE，从 68H 起）。 */
  readonly requests: Uint8Array[]
  close(): Promise<void>
}

/** 起一个 TCP 服务端，交给 `serve` 逐帧处理；`serve` 返回 `undefined` 表示字节还不够。 */
async function startServer(
  serve: (buffer: Uint8Array) => { used: number; out: Uint8Array } | undefined,
): Promise<SoftMeter> {
  const requests: Uint8Array[] = []
  const sockets = new Set<net.Socket>()
  const server = net.createServer((socket) => {
    sockets.add(socket)
    let buffer = new Uint8Array(0)
    socket.on("close", () => sockets.delete(socket))
    socket.on("error", () => {})
    socket.on("data", (chunk: Uint8Array) => {
      buffer = Uint8Array.from([...buffer, ...chunk])
      for (;;) {
        const replied = serve(buffer)
        if (replied === undefined) return
        // 记录时去掉前导 FE：断言关心的是 68H 起的帧本身。
        let from = 0
        while (from < replied.used && buffer[from] === 0xfe) from += 1
        requests.push(buffer.slice(from, replied.used))
        buffer = buffer.slice(replied.used)
        socket.write(replied.out)
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()))
  const address = server.address()
  const port = typeof address === "object" && address !== null ? address.port : 0
  return {
    port,
    requests,
    close: async () => {
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((done) => server.close(() => done()))
    },
  }
}

function hexOf(bytes: Uint8Array): string {
  let out = ""
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0")
  return out
}

function checksum(bytes: ArrayLike<number>, start: number, endInclusive: number): number {
  let sum = 0
  for (let index = start; index <= endInclusive; index += 1) sum = (sum + (bytes[index] ?? 0)) & 0xff
  return sum
}

/** 整数 → 压缩 BCD，低字节在前（软表自己实现，不借被测的 `bcd.ts`）。 */
function bcdLowFirst(value: number, size: number): number[] {
  const out: number[] = []
  let rest = value
  for (let index = 0; index < size; index += 1) {
    const pair = rest % 100
    rest = Math.floor(rest / 100)
    out.push(((Math.floor(pair / 10) & 0x0f) << 4) | (pair % 10))
  }
  return out
}

/* -------------------------------------------------------------- 645 软表 */

interface Recorded645 {
  readonly control: number
  readonly meter: string
  /** 已去掉 `+33H` 的数据域。 */
  readonly data: Uint8Array
}

function startSoft645(options: {
  readonly meter: string
  /** DI → 数据项（未加 33H 的原始 BCD 字节，低字节在前）。 */
  readonly values: Readonly<Record<string, readonly number[]>>
}): Promise<SoftMeter & { readonly records: Recorded645[] }> {
  const records: Recorded645[] = []
  const meterBytes = bcdLowFirst(Number(options.meter), 6)

  const build = (control: number, payload: readonly number[], preamble: number): Uint8Array => {
    const body = payload.map((byte) => (byte + 0x33) & 0xff)
    const out: number[] = []
    for (let index = 0; index < preamble; index += 1) out.push(0xfe)
    const start = out.length
    out.push(0x68, ...meterBytes, 0x68, control, body.length, ...body)
    const end = out.length
    out.push(0, 0x16)
    out[end] = checksum(out, start, end - 1)
    return Uint8Array.from(out)
  }

  return startServer((buffer) => {
    let start = 0
    while (start < buffer.length && buffer[start] === 0xfe) start += 1
    if (buffer.length < start + 12) return undefined
    if (buffer[start] !== 0x68 || buffer[start + 7] !== 0x68) return undefined
    const length = buffer[start + 9] ?? 0
    const end = start + 10 + length + 2
    if (buffer.length < end) return undefined

    const meter = hexOf(buffer.slice(start + 1, start + 7).reverse())
    const control = buffer[start + 8] ?? 0
    const rawData = buffer.slice(start + 10, start + 10 + length)
    const data = rawData.map((byte) => (byte - 0x33) & 0xff)
    records.push({ control, meter, data: Uint8Array.from(data) })

    // 11H 读数据：DI(4) → 数据项
    if (control === 0x11) {
      const di = hexOf(Uint8Array.from(data).reverse())
      const value = options.values[di]
      if (value === undefined) {
        // 异常应答：控制码 | C0H，数据域一个错误码（标准不加 33H）。
        const out: number[] = []
        for (let index = 0; index < start; index += 1) out.push(0xfe)
        const head = out.length
        out.push(0x68, ...meterBytes, 0x68, 0xd1, 1, 0x02)
        const tail = out.length
        out.push(0, 0x16)
        out[tail] = checksum(out, head, tail - 1)
        return { used: end, out: Uint8Array.from(out) }
      }
      return { used: end, out: build(0x91, [...data, ...value], start) }
    }
    // 14H 写数据的正常应答数据域为空（会话层对写数据校验长度 = 0）。
    // 1CH / 1DH 控制命令部分表会回显数据域首字节（word 布局的命令字），软表故意回显 ——
    // 会话层不校验控制应答的数据长度，这条用例保证它真的不校验。
    const isControlCommand = control === 0x1c || control === 0x1d
    const echo = isControlCommand && data.length > 8 ? [data[0] ?? 0] : []
    return { used: end, out: build((control | 0x80) & 0xff, echo, start) }
  }).then((server) => Object.assign(server, { records }))
}

/* -------------------------------------------------------------- 188 软表 */

interface Recorded188 {
  readonly control: number
  readonly meterType: number
  readonly meter: string
  /** 请求里的 DI 两字节（线上顺序）。 */
  readonly di: string
}

function startSoft188(options: {
  readonly meter: string
  readonly meterType: number
  /** DI → 数据项（原始 BCD 字节，低字节在前）。 */
  readonly values: Readonly<Record<string, readonly number[]>>
}): Promise<SoftMeter & { readonly records: Recorded188[] }> {
  const records: Recorded188[] = []
  const meterDigits = options.meter.padStart(14, "0")
  const meterBytes: number[] = []
  for (let index = 0; index < 7; index += 1) {
    meterBytes.push(Number.parseInt(meterDigits.slice(14 - (index + 1) * 2, 14 - index * 2), 16))
  }

  const build = (control: number, payload: readonly number[], preamble: number): Uint8Array => {
    const out: number[] = []
    for (let index = 0; index < preamble; index += 1) out.push(0xfe)
    const start = out.length
    out.push(0x68, options.meterType, ...meterBytes, 0x68, control, payload.length, ...payload)
    const end = out.length
    out.push(0, 0x16)
    out[end] = checksum(out, start, end - 1)
    return Uint8Array.from(out)
  }

  return startServer((buffer) => {
    let start = 0
    while (start < buffer.length && buffer[start] === 0xfe) start += 1
    if (buffer.length < start + 14) return undefined
    if (buffer[start] !== 0x68 || buffer[start + 9] !== 0x68) return undefined
    const length = buffer[start + 11] ?? 0
    const end = start + 14 + length
    if (buffer.length < end) return undefined

    const meterType = buffer[start + 1] ?? 0
    const meter = hexOf(buffer.slice(start + 2, start + 9).reverse())
    const control = buffer[start + 10] ?? 0
    const rawData = buffer.slice(start + 12, start + 12 + length)
    const di = hexOf(rawData)
    records.push({ control, meterType, meter, di })

    // 01H 读数据：应答 = DI 回显(2) + DD(长度) + 数据项
    const value = options.values[di]
    const payload = value === undefined ? [...rawData, 0x00] : [...rawData, value.length, ...value]
    return { used: end, out: build((control | 0x80) & 0xff, payload, start) }
  }).then((server) => Object.assign(server, { records }))
}

/* ------------------------------------------------------------------ 夹具 */

function dlt645Connection(
  port: number,
  tags: PlcTag[],
  protocolParams?: Readonly<Record<string, string | number | boolean>>,
) {
  return new PlcConnectionImpl({
    id: "soft-645",
    driver: createDlt645Driver({ protocol: "dlt645-over-tcp", transportKind: "tcp", defaultPort: 502 }),
    transport: new TcpTransport({ host: "127.0.0.1", port, timeoutMs: 2_000 }),
    timeoutMs: 2_000,
    tags,
    ...(protocolParams === undefined ? {} : { protocolParams }),
  })
}

function cjt188Connection(port: number, tags: PlcTag[]) {
  return new PlcConnectionImpl({
    id: "soft-188",
    driver: createCjt188Driver({ protocol: "cjt188-over-tcp", transportKind: "tcp", defaultPort: 37_121 }),
    transport: new TcpTransport({ host: "127.0.0.1", port, timeoutMs: 2_000 }),
    timeoutMs: 2_000,
    tags,
  })
}

const closers: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of closers.splice(0)) await close()
})

/* ------------------------------------------------------------------ 用例 */

describe("DL/T 645 软表：真 socket 端到端", () => {
  test("读数据：请求帧逐字节等于黄金帧，值按 BCD 解出", async () => {
    const meter = await startSoft645({
      meter: "000000000001",
      values: { "00010000": bcdLowFirst(12_345, 4) },
    })
    closers.push(meter.close)
    const plc = dlt645Connection(
      meter.port,
      [{ id: "energy", address: "s=000000000001;00010000", dataType: "uint32" }],
      { "meter-address": "000000000001", "wakeup-bytes": 4 },
    )

    const sample = await plc.read("energy")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(12_345)
    // 软表的应答里没有沿用前导 FE 的个数问题：解析器要能跳过去。
    expect(hexOf(meter.requests[0]!)).toBe("6801000000000068110433333433b316")
    expect(meter.records[0]?.meter).toBe("000000000001")
    await plc.close()
  })

  test("批量读：同一 DI 只发一帧，跨 DI 各发一帧且顺序与入参一致", async () => {
    const meter = await startSoft645({
      meter: "000000000001",
      values: {
        "00010000": bcdLowFirst(12_345, 4),
        "02010100": bcdLowFirst(220, 2),
      },
    })
    closers.push(meter.close)
    const plc = dlt645Connection(
      meter.port,
      [
        { id: "a", address: "s=000000000001;00010000", dataType: "uint32" },
        { id: "b", address: "s=000000000001;02010100", dataType: "uint16" },
        { id: "c", address: "s=000000000001;00010000", dataType: "uint32" },
      ],
      { "meter-address": "000000000001", "wakeup-bytes": 0 },
    )

    const samples = await plc.readMany(["a", "b", "c"])
    expect(samples.map((sample) => sample.value)).toEqual([12_345, 220, 12_345])
    expect(meter.requests.length).toBe(2)
    await plc.close()
  })

  test("写数据（14H）：数据域 = DI + 密码 + 操作者 + BCD 数值，全部 +33H", async () => {
    const meter = await startSoft645({ meter: "000000000001", values: {} })
    closers.push(meter.close)
    const plc = dlt645Connection(
      meter.port,
      [{ id: "setpoint", address: "s=000000000001;02010100", dataType: "uint32", access: "write" }],
      {
        "meter-address": "000000000001",
        "wakeup-bytes": 0,
        "level-2-password": "123456",
        "operator-code": "1",
      },
    )

    const sample = await plc.write("setpoint", 100)
    expect(sample.quality).toBe("good")
    const record = meter.records[0]!
    expect(record.control).toBe(0x14)
    // DI 02010100 的线上顺序是 00 01 01 02，之后是密码 02 12 34 56、
    // 操作者 00000001，最后是数值 BCD 00000100。
    expect(hexOf(record.data)).toBe("00010102" + "02123456" + "00000001" + "00010000")
    await plc.close()
  })

  test("跳闸 / 合闸（标准 code 布局）：控制码 1CH / 1DH，数据域只有密码 + 操作者", async () => {
    const meter = await startSoft645({ meter: "000000000001", values: {} })
    closers.push(meter.close)
    const plc = dlt645Connection(
      meter.port,
      [{ id: "sw", address: "s=000000000001;ctl", dataType: "uint32", access: "write" }],
      {
        "meter-address": "000000000001",
        "wakeup-bytes": 0,
        "level-2-password": "123456",
        "operator-code": "0",
      },
    )

    await plc.write("sw", 0) // 分闸
    await plc.write("sw", 1) // 合闸

    expect(meter.records.map((record) => record.control)).toEqual([0x1c, 0x1d])
    expect(hexOf(meter.records[0]!.data)).toBe("02123456" + "00000000")
    await plc.close()
  })

  test("合闸在 word 布局下：固定 1CH + 数据域首字节命令字，且应答回显命令字也不报错", async () => {
    const meter = await startSoft645({ meter: "000000000001", values: {} })
    closers.push(meter.close)
    const plc = dlt645Connection(
      meter.port,
      [{ id: "sw", address: "s=000000000001;ctl", dataType: "uint32", access: "write" }],
      {
        "meter-address": "000000000001",
        "wakeup-bytes": 0,
        "level-2-password": "123456",
        "operator-code": "0",
        "control-layout": "word",
      },
    )

    const sample = await plc.write("sw", 1)
    expect(sample.quality).toBe("good")
    const record = meter.records[0]!
    expect(record.control).toBe(0x1c)
    // 命令字 1（合闸） + 密码 + 操作者，共 9 字节。
    expect(hexOf(record.data)).toBe("01" + "02123456" + "00000000")
    await plc.close()
  })

  test("异常应答：控制码 D1H + 错误码 02H → bad 样本并带中文原因", async () => {
    const meter = await startSoft645({ meter: "000000000001", values: {} })
    closers.push(meter.close)
    const plc = dlt645Connection(
      meter.port,
      [{ id: "energy", address: "s=000000000001;00010000", dataType: "uint32" }],
      { "meter-address": "000000000001", "wakeup-bytes": 0 },
    )

    const sample = await plc.read("energy")
    expect(sample.quality).toBe("bad")
    expect(String(sample.error?.message)).toContain("无请求数据")
    await plc.close()
  })
})

describe("CJ/T 188 软表：真 socket 端到端", () => {
  test("读数据：请求帧逐字节等于黄金帧，BCD 数据项解出累计流量", async () => {
    const meter = await startSoft188({
      meter: "00000000000001",
      meterType: 0x10,
      values: { "8103": bcdLowFirst(12_345, 5) },
    })
    closers.push(meter.close)
    const plc = cjt188Connection(meter.port, [
      { id: "flow", address: "s=00000000000001;8103", dataType: "uint32" },
    ])

    const sample = await plc.read("flow")
    expect(sample.quality).toBe("good")
    expect(sample.value).toBe(12_345)
    // 68 10 <7 字节表号> 68 01 02 81 03 CS 16
    expect(hexOf(meter.requests[0]!)).toBe("68100100000000000068010281036816")
    expect(meter.records[0]).toMatchObject({ control: 0x01, meterType: 0x10, di: "8103" })
    await plc.close()
  })

  test("批量读同一 DI 只发一帧；DD 长度字节被正确剥掉", async () => {
    const meter = await startSoft188({
      meter: "00000000000001",
      meterType: 0x10,
      values: { "8103": bcdLowFirst(12_345, 5) },
    })
    closers.push(meter.close)
    const plc = cjt188Connection(meter.port, [
      { id: "a", address: "s=00000000000001;8103", dataType: "uint32" },
      { id: "b", address: "s=00000000000001;8103", dataType: "uint32" },
    ])

    const samples = await plc.readMany(["a", "b"])
    expect(samples.map((sample) => sample.value)).toEqual([12_345, 12_345])
    expect(meter.requests.length).toBe(1)
    await plc.close()
  })

  test("只读：写 188 点位在能力位上就被拒，一帧都不发", async () => {
    const meter = await startSoft188({
      meter: "00000000000001",
      meterType: 0x10,
      values: { "8103": bcdLowFirst(1, 5) },
    })
    closers.push(meter.close)
    const plc = cjt188Connection(meter.port, [
      { id: "flow", address: "s=00000000000001;8103", dataType: "uint32", access: "write" },
    ])

    await expect(plc.write("flow", 1)).rejects.toThrow(/不支持写入/u)
    expect(meter.requests.length).toBe(0)
    await plc.close()
  })
})
