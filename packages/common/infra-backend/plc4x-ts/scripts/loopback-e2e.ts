/**
 * 链路级自检：真开 socket、真跑一遍 `TcpTransport` → `PlcConnectionImpl` → Modbus TCP 驱动。
 *
 * 为什么单测不够：`tests/*.test.ts` 的驱动用例全部走 `FakeTransport`，它不碰 socket，
 * 所以「收到的字节没交给等待中的事务」这类缺陷在假传输上是隐形的（真出过一次：
 * TCP `transact()` 建了处理器却没挂到 socket 上，所有真设备只能等到超时，而单测全绿）。
 *
 * 这里起一个**本机 Modbus TCP 从站**（holding 0..N 存 0x1000+index），然后按生产路径读它。
 * 它验证的是「传输层 + 连接层在真 socket 上闭合」，**不代表任何真实 PLC 会这样应答**。
 *
 * 运行：`bun studio/packages/common/infra-backend/plc4x-ts/scripts/loopback-e2e.ts`
 */
import * as net from "node:net"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import { TcpTransport } from "../backend/transport.ts"

let failures = 0

function check(label: string, ok: boolean, detail?: unknown): void {
  if (ok) {
    console.log(`  ok   ${label}`)
    return
  }
  failures += 1
  console.log(`  FAIL ${label}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`)
}

/** 最小 Modbus TCP 从站：holding 寄存器 `start..start+qty` 存 `0x1000 + 序号`。 */
function startSlave(): Promise<{ port: number; close: () => Promise<void> }> {
  const sockets = new Set<net.Socket>()
  const server = net.createServer((socket) => {
    sockets.add(socket)
    socket.on("close", () => sockets.delete(socket))
    socket.on("error", () => {})
    socket.on("data", (chunk: Uint8Array) => {
      const frame = new Uint8Array(chunk)
      // MBAP 7 字节 + PDU。短于 12 字节的请求在这里直接丢：真实从站也会等齐再回。
      if (frame.length < 12) return
      const tid = frame.subarray(0, 2)
      const unit = frame[6] ?? 0
      const fn = frame[7] ?? 0
      const start = ((frame[8] ?? 0) << 8) | (frame[9] ?? 0)
      const qty = ((frame[10] ?? 0) << 8) | (frame[11] ?? 0)
      if (fn !== 3) {
        // 只有「读保持寄存器」被支持：其余按 Modbus 异常码 01（非法功能）回。
        const out = new Uint8Array(9)
        out.set(tid, 0)
        out[5] = 3
        out[6] = unit
        out[7] = fn | 0x80
        out[8] = 1
        socket.write(out)
        return
      }
      const byteCount = qty * 2
      const out = new Uint8Array(9 + byteCount)
      out.set(tid, 0)
      const length = 3 + byteCount
      out[4] = (length >> 8) & 0xff
      out[5] = length & 0xff
      out[6] = unit
      out[7] = fn
      out[8] = byteCount
      for (let index = 0; index < qty; index += 1) {
        const value = 0x1000 + start + index
        out[9 + index * 2] = (value >> 8) & 0xff
        out[10 + index * 2] = value & 0xff
      }
      socket.write(out)
    })
  })
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = typeof address === "object" && address !== null ? address.port : 0
      resolve({
        port,
        close: async () => {
          for (const socket of sockets) socket.destroy()
          await new Promise<void>((done) => server.close(() => done()))
        },
      })
    })
  })
}

const slave = await startSlave()
console.log(`本地 Modbus TCP 从站: 127.0.0.1:${slave.port}`)

const driver = BUILTIN_DRIVERS.find((item) => item.protocol === "modbus-tcp")
if (driver === undefined) throw new Error("BUILTIN_DRIVERS 里没有 modbus-tcp")

const plc = new PlcConnectionImpl({
  id: "loopback",
  driver,
  transport: new TcpTransport({ host: "127.0.0.1", port: slave.port, timeoutMs: 1_000 }),
  station: 1,
  tags: [
    { id: "one", address: "holding:0", dataType: "uint16" },
    { id: "many", address: "holding:0", dataType: "uint16", length: 3 },
  ],
})

// 装配完是 idle：第一读按需建链（`ensureSession()` 会补一次 `connect()`），
// 这条路径没有任何单测覆盖到「真 socket」，所以在这里钉死它。
check("装配后 state === idle", plc.state === "idle", plc.state)
const lazy = await plc.read("one")
check("idle 上直接读：按需建链并返回 good", lazy.quality === "good", lazy.error?.message)
check("按需建链后 state === ready", plc.state === "ready", plc.state)

await plc.connect()
check("重复 connect 是幂等的（state 仍 ready）", plc.state === "ready", plc.state)

const one = await plc.read("one")
check("单点读质量 good", one.quality === "good", one.error?.message)
check("单点读值 0x1000", one.value === 4096, one.value)

const many = await plc.readMany(["one", "many"])
check("readMany 顺序与入参一致：2 条", many.length === 2, many.length)
check(
  "readMany 两点都 good",
  many.every((sample) => sample.quality === "good"),
  many.map((sample) => sample.quality),
)
check(
  "批量读回 3 个连续寄存器",
  JSON.stringify(many[1]?.value) === "[4096,4097,4098]",
  many[1]?.value,
)

// 断链后再读：必须报错而不是挂到超时，也不能让半开的 socket 留下来。
await plc.close()
check("close() 后 state === closed", plc.state === "closed", plc.state)
const afterClose = await plc.read("one")
check("关闭后读：bad 样本而不是抛异常", afterClose.quality === "bad", afterClose.quality)
// CLOSED 是终态，和 NOT_CONNECTED（可以再 connect）必须能分开：
// 宿主靠这个区分「该重建连接」还是「该先建链」。
check("关闭后读的错误码是 CLOSED", afterClose.error?.code === "CLOSED", afterClose.error?.code)

await slave.close()

if (failures > 0) {
  console.error(`\n${failures} 项失败`)
  process.exit(1)
}
console.log("\n全部通过")
