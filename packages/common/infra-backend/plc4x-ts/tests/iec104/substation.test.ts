/**
 * IEC 60870-5-104 的**端到端**联调：真开 TCP，让 `Iec104Session` 连一个模拟子站跑完整流程。
 *
 * 覆盖的链路是生产里真实会走的那条：STARTDT 握手 → 总召唤（确认 / 数据 / 终止）→
 * 品质位与时标入缓存 → 选择-执行遥控 → 时钟同步。
 *
 * 模拟子站**自己**组 APCI/ASDU（不复用 `shared/apci.ts` / `shared/asdu.ts`），
 * 否则「编码器与解码器同错」在测试里永远看不出来。它只实现本用例要的那几种类型标识，
 * 不代表任何真实装置的行为。
 */
import { afterEach, describe, expect, test } from "bun:test"
import * as net from "node:net"

import { Iec104Session } from "../../backend/iec104/session.ts"
import { parseIec104Connection } from "../../shared/iec104/settings.ts"

/* ------------------------------------------------------------- 模拟子站 */

interface PointSpec {
  readonly ioa: number
  readonly typeId: number
  /** 信息元素原字节（不含 IOA）。 */
  readonly element: readonly number[]
}

interface ReceivedCommand {
  readonly typeId: number
  readonly cause: number
  readonly ioa: number
  readonly element: readonly number[]
}

interface SimSubstation {
  readonly port: number
  readonly commands: ReceivedCommand[]
  readonly interrogations: ReceivedCommand[]
  readonly clocks: ReceivedCommand[]
  /** 让下一次「选择」被否掉（COT=47 + P/N=1）。 */
  rejectSelect: boolean
  close(): Promise<void>
}

/** 单点遥信元素：SIQ。 */
function siq(on: boolean, extra = 0): number[] {
  return [(on ? 0x01 : 0x00) | extra]
}

/** 短浮点遥测元素：IEEE 754 大端 + QDS。 */
function floatElement(value: number, qds = 0): number[] {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setFloat32(0, value, false)
  return [...bytes, qds]
}

/** CP56Time2a（本地时间，7 字节）。 */
function cp56(millis: number): number[] {
  const date = new Date(millis)
  const inMinute = date.getSeconds() * 1000 + date.getMilliseconds()
  return [
    inMinute & 0xff,
    (inMinute >> 8) & 0xff,
    date.getMinutes() & 0x3f,
    date.getHours() & 0x1f,
    date.getDate() & 0x1f,
    (date.getMonth() + 1) & 0x0f,
    date.getFullYear() - 2000,
  ]
}

async function startSubstation(options: {
  readonly ca: number
  readonly points: readonly PointSpec[]
}): Promise<SimSubstation> {
  const commands: ReceivedCommand[] = []
  const interrogations: ReceivedCommand[] = []
  const clocks: ReceivedCommand[] = []
  const sockets = new Set<net.Socket>()
  /** 子站的发送序号：每发一个 I 帧 +1，主站会拿它校验连续性。 */
  let sendSeq = 0

  const asdu = (typeId: number, cause: number, objects: readonly { ioa: number; element: readonly number[] }[]): number[] => {
    const out = [
      typeId,
      objects.length & 0x7f,
      cause & 0xff,
      0,
      options.ca & 0xff,
      (options.ca >> 8) & 0xff,
    ]
    for (const object of objects) {
      out.push(object.ioa & 0xff, (object.ioa >> 8) & 0xff, (object.ioa >> 16) & 0xff, ...object.element)
    }
    return out
  }

  const iFrame = (body: readonly number[]): number[] => {
    const seq = sendSeq
    sendSeq = (sendSeq + 1) % 32768
    return [
      0x68,
      4 + body.length,
      (seq << 1) & 0xfe,
      (seq >> 7) & 0xff,
      // 本端接收计数回填主站的发送序号 +1 没有意义（主站不校验），写 0 即可。
      0,
      0,
      ...body,
    ]
  }

  const server = net.createServer((socket) => {
    sockets.add(socket)
    let buffer = new Uint8Array(0)
    socket.on("close", () => sockets.delete(socket))
    socket.on("error", () => {})
    socket.on("data", (chunk: Uint8Array) => {
      buffer = Uint8Array.from([...buffer, ...chunk])
      for (;;) {
        if (buffer.length < 2) return
        const total = 2 + (buffer[1] ?? 0)
        if (buffer.length < total) return
        const frame = buffer.slice(0, total)
        buffer = buffer.slice(total)

        const b2 = frame[2] ?? 0
        if ((b2 & 0x01) === 0) {
          const body = Array.from(frame.slice(6))
          const typeId = body[0] ?? 0
          const cause = (body[2] ?? 0) & 0x3f
          const ioa = (body[6] ?? 0) | ((body[7] ?? 0) << 8) | ((body[8] ?? 0) << 16)
          const element = body.slice(9)
          const record: ReceivedCommand = { typeId, cause, ioa, element }
          if (typeId === 100) {
            interrogations.push(record)
            const qoi = element[0] ?? 20
            socket.write(Uint8Array.from(iFrame(asdu(100, 7, [{ ioa: 0, element: [qoi] }]))))
            for (const point of options.points) {
              socket.write(Uint8Array.from(iFrame(asdu(point.typeId, 20, [{ ioa: point.ioa, element: point.element }]))))
            }
            socket.write(Uint8Array.from(iFrame(asdu(100, 10, [{ ioa: 0, element: [qoi] }]))))
            continue
          }
          if (typeId === 103) {
            clocks.push(record)
            // 时钟同步只有激活确认，没有终止。
            socket.write(Uint8Array.from(iFrame(asdu(103, 7, [{ ioa: 0, element }]))))
            continue
          }
          commands.push(record)
          const selecting = ((element[element.length - 1] ?? 0) & 0x80) !== 0
          if (selecting && sim.rejectSelect) {
            // 否定确认：COT=47（未知信息对象）+ P/N=1。
            socket.write(Uint8Array.from(iFrame(asdu(typeId, 0xc7, [{ ioa, element }]))))
            continue
          }
          socket.write(Uint8Array.from(iFrame(asdu(typeId, 7, [{ ioa, element }]))))
          if (!selecting) socket.write(Uint8Array.from(iFrame(asdu(typeId, 10, [{ ioa, element }]))))
          continue
        }
        if ((b2 & 0x03) === 0x01) continue // S 帧：只确认接收，不回
        if (b2 === 0x07) socket.write(Uint8Array.of(0x68, 4, 0x0b, 0, 0, 0)) // STARTDT act → con
        else if (b2 === 0x43) socket.write(Uint8Array.of(0x68, 4, 0x83, 0, 0, 0)) // TESTFR act → con
      }
    })
  })

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()))
  const address = server.address()
  const port = typeof address === "object" && address !== null ? address.port : 0
  const sim: SimSubstation = {
    port,
    commands,
    interrogations,
    clocks,
    rejectSelect: false,
    close: async () => {
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((done) => server.close(() => done()))
    },
  }
  return sim
}

/* ------------------------------------------------------------------ 夹具 */

function sessionOf(port: number, extra = ""): Iec104Session {
  return new Iec104Session(
    parseIec104Connection(
      `iec-60870-5-104:tcp://127.0.0.1:${port}?common-address=1&t1-ms=1500&t2-ms=300&t3-ms=5000&command-timeout-ms=1000${extra}`,
    ),
  )
}

const closers: Array<() => Promise<void> | void> = []
afterEach(async () => {
  for (const close of closers.splice(0)) await close()
})

/* ------------------------------------------------------------------ 用例 */

describe("IEC 104 模拟子站：监视方向", () => {
  test("STARTDT 握手 → 总召唤 → 品质位与时标进缓存", async () => {
    const stamp = new Date(2026, 11, 12, 8, 30, 15, 250).getTime()
    const sim = await startSubstation({
      ca: 1,
      points: [
        { ioa: 4001, typeId: 1, element: siq(true) },
        { ioa: 4002, typeId: 1, element: siq(true, 0x80) }, // IV
        { ioa: 4003, typeId: 1, element: siq(false, 0x40) }, // NT
        { ioa: 4004, typeId: 13, element: floatElement(12.5) },
        { ioa: 4005, typeId: 36, element: [...floatElement(7.25), ...cp56(stamp)] },
      ],
    })
    closers.push(sim.close)
    const session = sessionOf(sim.port)
    closers.push(() => session.close())

    await session.connect()
    expect(session.isConnected()).toBe(true)
    await session.subscribe(["1/4001", "1/4002", "1/4003", "13/4004", "36/4005"])

    // 总召呼应带 COT=6、QOI=20、公共地址 1。
    expect(sim.interrogations.length).toBe(1)
    expect(sim.interrogations[0]).toMatchObject({ typeId: 100, cause: 6, ioa: 0 })
    expect(sim.interrogations[0]!.element[0]).toBe(20)

    const readings = await session.read(["1/4001", "1/4002", "1/4003", "13/4004", "36/4005"])
    expect(readings[0]).toMatchObject({ value: true, quality: "OK" })
    expect(readings[1]).toMatchObject({ quality: "INVALID_VALUE" })
    expect(String(readings[1]!.error)).toContain("IV")
    expect(readings[2]).toMatchObject({ value: false, quality: "STALE" })
    expect(String(readings[2]!.error)).toContain("NT")
    expect(readings[3]).toMatchObject({ value: 12.5, quality: "OK" })
    expect(readings[4]!.value).toBeCloseTo(7.25, 5)
    expect(readings[4]!.sourceTimeMillis).toBe(stamp)

    // 没订阅过的点必须报 NO_DATA，不能拿 0 冒充读数。
    const unknown = await session.read(["9999"])
    expect(unknown[0]).toMatchObject({ quality: "NO_DATA", value: undefined })
  })
})

describe("IEC 104 模拟子站：命令方向", () => {
  test("选择-执行：先 S/E=1 再 S/E=0，两次都被确认", async () => {
    const sim = await startSubstation({ ca: 1, points: [] })
    closers.push(sim.close)
    const session = sessionOf(sim.port)
    closers.push(() => session.close())
    await session.connect()

    await session.write("45/6001", true)

    expect(sim.commands.length).toBe(2)
    expect(sim.commands[0]).toMatchObject({ typeId: 45, cause: 6, ioa: 6001 })
    // SCO：bit0 = 合，bit7 = 选择。
    expect(sim.commands[0]!.element[0]).toBe(0x81)
    expect(sim.commands[1]!.element[0]).toBe(0x01)
  })

  test("选择被拒（COT=47 + P/N）后不下发执行帧", async () => {
    const sim = await startSubstation({ ca: 1, points: [] })
    sim.rejectSelect = true
    closers.push(sim.close)
    const session = sessionOf(sim.port)
    closers.push(() => session.close())
    await session.connect()

    await expect(session.write("45/6001", true)).rejects.toThrow(/被拒绝/u)
    expect(sim.commands.length).toBe(1)
  })

  test("select-before-operate=false：只发一条执行帧", async () => {
    const sim = await startSubstation({ ca: 1, points: [] })
    closers.push(sim.close)
    const session = sessionOf(sim.port, "&select-before-operate=false")
    closers.push(() => session.close())
    await session.connect()

    await session.write("45/6001", true)
    expect(sim.commands.length).toBe(1)
    expect(sim.commands[0]!.element[0]).toBe(0x01)
  })

  test("短浮点设定值：C_SE_NC_1 的 4 字节是高字节在前的 IEEE 754", async () => {
    const sim = await startSubstation({ ca: 1, points: [] })
    closers.push(sim.close)
    const session = sessionOf(sim.port, "&select-before-operate=false")
    closers.push(() => session.close())
    await session.connect()

    await session.write("50/6101", 1.5)
    expect(sim.commands.length).toBe(1)
    expect(sim.commands[0]!.element.slice(0, 4)).toEqual([0x3f, 0xc0, 0x00, 0x00])
  })

  test("时钟同步：C_CS_NA_1 + CP56Time2a，只等激活确认", async () => {
    const sim = await startSubstation({ ca: 1, points: [] })
    closers.push(sim.close)
    const session = sessionOf(sim.port)
    closers.push(() => session.close())
    await session.connect()

    const stamp = new Date(2026, 11, 12, 8, 30, 15, 250).getTime()
    await session.write("103/0", new Date(stamp))
    expect(sim.clocks.length).toBe(1)
    // 前两字节是「本分钟内的毫秒」：15s250ms = 15250 = 0x3B92，低字节在前。
    expect(sim.clocks[0]!.element).toEqual([0x92, 0x3b, 0x1e, 0x08, 0x0c, 0x0c, 0x1a])
    expect(sim.clocks[0]!.element).toEqual(cp56(stamp))
  })
})
