import { afterEach, describe, expect, test } from 'bun:test'
import net from 'node:net'

import { Iec104Session } from '../../backend/iec104/session.ts'
import { decodeApdu, encodeIFrame, encodeUFrame, takeApdu, U_FUNCTION } from '../../shared/iec104/apci.ts'
import type { Apdu } from '../../shared/iec104/apci.ts'
import { CAUSE, CONTROL_TYPE_IDS, TYPE_ID, parseAsdu } from '../../shared/iec104/asdu.ts'
import { parseIec104Connection } from '../../shared/iec104/settings.ts'

/** 组一条监视方向 ASDU（单信息对象）。 */
function asduOf(typeId: number, cause: number, commonAddress: number, ioa: number, body: readonly number[]): Uint8Array {
  return new Uint8Array([
    typeId,
    0x01,
    cause,
    0x00,
    commonAddress & 0xff,
    (commonAddress >> 8) & 0xff,
    ioa & 0xff,
    (ioa >> 8) & 0xff,
    (ioa >> 16) & 0xff,
    ...body,
  ])
}

function cp56Of(date: Date): number[] {
  const millis = date.getSeconds() * 1000 + date.getMilliseconds()
  return [
    millis & 0xff,
    (millis >> 8) & 0xff,
    date.getMinutes(),
    date.getHours(),
    date.getDate(),
    date.getMonth() + 1,
    date.getFullYear() % 100,
  ]
}

function floatBody(value: number, quality: number, time?: Date): number[] {
  const buffer = new ArrayBuffer(4)
  new DataView(buffer).setFloat32(0, value, false)
  const bytes = [...new Uint8Array(buffer)]
  return [...bytes, quality, ...(time === undefined ? [] : cp56Of(time))]
}

/** 一台最小子站：只实现 STARTDT、总召唤应答与自发上送。 */
class FakeStation {
  readonly received: Apdu[] = []
  private server: net.Server | undefined
  private socket: net.Socket | undefined
  private buffer = Buffer.alloc(0)
  private sendSeq = 0
  private recvSeq = 0
  private onInterrogation: ((station: FakeStation) => void) | undefined
  /** 收到命令帧（45/46/50/103）时的回执策略；默认按标准回确认。 */
  onControl: ((station: FakeStation, apdu: Apdu) => void) | undefined
  private readonly ignoreStartDt: boolean

  constructor(options: { readonly ignoreStartDt?: boolean } = {}) {
    this.ignoreStartDt = options.ignoreStartDt === true
  }

  async listen(): Promise<number> {
    this.server = net.createServer((socket) => {
      this.socket = socket
      socket.on('data', (chunk: Buffer) => this.onData(chunk))
      socket.on('error', () => undefined)
    })
    await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve))
    const address = this.server?.address()
    if (address === null || typeof address === 'string' || address === undefined) {
      throw new Error('fake station 没有拿到端口')
    }
    return address.port
  }

  /** 总召唤到点时由用例决定回什么。 */
  respondInterrogation(handler: (station: FakeStation) => void): void {
    this.onInterrogation = handler
  }

  sendI(typeId: number, cause: number, ioa: number, body: readonly number[]): void {
    this.send(encodeIFrame(asduOf(typeId, cause, 1, ioa, body), this.sendSeq, this.recvSeq))
    this.sendSeq = (this.sendSeq + 1) % 32768
  }

  /** 故意发一个不连续的序号，验证会话会拒绝而不是错位解释。 */
  sendWithSeq(asdu: Uint8Array, sendSeq: number): void {
    this.send(encodeIFrame(asdu, sendSeq, this.recvSeq))
  }

  async close(): Promise<void> {
    this.socket?.destroy()
    await new Promise<void>((resolve) => this.server?.close(() => resolve()) ?? resolve())
  }

  private send(frame: Uint8Array): void {
    this.socket?.write(frame)
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    for (;;) {
      const taken = takeApdu(this.buffer)
      if (taken === undefined) return
      this.buffer = Buffer.from(taken.rest)
      const apdu = decodeApdu(taken.frame)
      this.received.push(apdu)
      if (apdu.kind === 'i') {
        this.recvSeq = (this.recvSeq + 1) % 32768
        const typeId = apdu.asdu[0] ?? 0
        const cause = (apdu.asdu[2] ?? 0) & 0x3f
        if (typeId === TYPE_ID.C_IC_NA_1 && cause === CAUSE.ACTIVATION) {
          this.onInterrogation?.(this)
        } else if (CONTROL_TYPE_IDS.has(typeId)) {
          this.onControl?.(this, apdu)
        }
        continue
      }
      if (apdu.kind === 'u' && apdu.control === U_FUNCTION.STARTDT_ACT && !this.ignoreStartDt) {
        this.send(encodeUFrame(U_FUNCTION.STARTDT_CON))
      }
      if (apdu.kind === 'u' && apdu.control === U_FUNCTION.TESTFR_ACT) {
        this.send(encodeUFrame(U_FUNCTION.TESTFR_CON))
      }
    }
  }
}

const sessions: Iec104Session[] = []
const stations: FakeStation[] = []

function track(session: Iec104Session): Iec104Session {
  sessions.push(session)
  return session
}

async function stationOf(options?: { readonly ignoreStartDt?: boolean }): Promise<{ station: FakeStation; port: number }> {
  const station = new FakeStation(options)
  stations.push(station)
  return { station, port: await station.listen() }
}

afterEach(async () => {
  await Promise.all(sessions.splice(0).map((session) => session.close()))
  await Promise.all(stations.splice(0).map((station) => station.close()))
})

describe('104 会话：建链与总召唤', () => {
  test('STARTDT → 总召唤 → 激活确认/终止，读缓存值与品质', async () => {
    const { station, port } = await stationOf()
    station.respondInterrogation((self) => {
      // 激活确认
      self.sendI(TYPE_ID.C_IC_NA_1, CAUSE.ACTIVATION_CONFIRM, 0, [20])
      // 遥测：3001 = 12.5，好值 + 时标（M_ME_TF_1 才带 CP56Time2a）
      self.sendI(TYPE_ID.M_ME_TF_1, CAUSE.INTERROGATED_BY_STATION, 3001, floatBody(12.5, 0x00, new Date(2026, 11, 12, 8, 30, 15, 250)))
      // 遥信：4001 = 合，但带 IV
      self.sendI(TYPE_ID.M_SP_NA_1, CAUSE.INTERROGATED_BY_STATION, 4001, [0x01 | 0x80])
      // 激活终止
      self.sendI(TYPE_ID.C_IC_NA_1, CAUSE.ACTIVATION_TERMINATION, 0, [20])
    })

    const session = track(new Iec104Session(parseIec104Connection(`iec104:tcp://127.0.0.1:${port}?t1-ms=1000&t2-ms=100&t3-ms=5000`)))
    await session.connect()
    await session.subscribe(['3001', '4001'])

    const [telemetry, indication, missing] = await session.read(['3001', '4001', '9999'])
    expect(telemetry?.value).toBe(12.5)
    expect(telemetry?.quality).toBe('OK')
    expect(telemetry?.sourceTimeMillis).toBe(new Date(2026, 11, 12, 8, 30, 15, 250).getTime())
    expect(indication?.value).toBe(true)
    expect(indication?.quality).toBe('INVALID_VALUE')
    expect(indication?.error).toContain('IV')
    expect(missing?.quality).toBe('NO_DATA')
    expect(missing?.value).toBeUndefined()

    // 总召唤帧本身：CA=1、QOI=20
    const interrogation = station.received.find(
      (apdu) => apdu.kind === 'i' && apdu.asdu[0] === TYPE_ID.C_IC_NA_1,
    )
    expect(interrogation).toBeDefined()
    if (interrogation?.kind !== 'i') return
    expect(interrogation.asdu[9]).toBe(20)
    expect(interrogation.sendSeq).toBe(0)
  })

  test('自发上送刷新缓存（不需要重新总召唤）', async () => {
    const { station, port } = await stationOf()
    station.respondInterrogation((self) => {
      self.sendI(TYPE_ID.C_IC_NA_1, CAUSE.ACTIVATION_CONFIRM, 0, [20])
      self.sendI(TYPE_ID.M_ME_NC_1, CAUSE.INTERROGATED_BY_STATION, 3001, floatBody(12.5, 0x00))
      self.sendI(TYPE_ID.C_IC_NA_1, CAUSE.ACTIVATION_TERMINATION, 0, [20])
    })

    const session = track(new Iec104Session(parseIec104Connection(`iec104:tcp://127.0.0.1:${port}?t1-ms=1000&t2-ms=100&t3-ms=5000`)))
    await session.connect()
    await session.subscribe(['3001'])
    expect((await session.read(['3001']))[0]?.value).toBe(12.5)

    station.sendI(TYPE_ID.M_ME_NC_1, CAUSE.SPONTANEOUS, 3001, floatBody(13.5, 0x00))
    // 自发帧到达是异步的：轮询到值变化为止，最多 500ms。
    const deadline = Date.now() + 500
    for (;;) {
      const reading = (await session.read(['3001']))[0]
      if (reading?.value === 13.5) break
      if (Date.now() > deadline) throw new Error(`自发上送未刷新缓存：${String(reading?.value)}`)
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect((await session.read(['3001']))[0]?.quality).toBe('OK')
  })

  test('总召唤被否定确认时订阅失败，不留下假成功', async () => {
    const { station, port } = await stationOf()
    station.respondInterrogation((self) => {
      // COT 7 + PN 位（0x40）＝否定确认
      self.sendI(TYPE_ID.C_IC_NA_1, CAUSE.ACTIVATION_CONFIRM | 0x40, 0, [20])
    })
    const session = track(new Iec104Session(parseIec104Connection(`iec104:tcp://127.0.0.1:${port}?t1-ms=1000&t2-ms=100&t3-ms=5000`)))
    await session.connect()
    await expect(session.subscribe(['3001'])).rejects.toThrow('否定确认')
  })
})

describe('104 会话：链路异常', () => {
  test('STARTDT 没有确认时建链失败（不等满默认 t1）', async () => {
    const { port } = await stationOf({ ignoreStartDt: true })
    const session = track(new Iec104Session(parseIec104Connection(`iec104:tcp://127.0.0.1:${port}?t1-ms=200&t2-ms=100&t3-ms=5000`)))
    await expect(session.connect()).rejects.toThrow('STARTDT')
    expect(session.isConnected()).toBe(false)
  })

  test('接收序号不连续时整条连接作废，不跳过、不错位解释', async () => {
    const { station, port } = await stationOf()
    const session = track(new Iec104Session(parseIec104Connection(`iec104:tcp://127.0.0.1:${port}?t1-ms=1000&t2-ms=100&t3-ms=5000`)))
    await session.connect()
    station.sendWithSeq(asduOf(TYPE_ID.M_SP_NA_1, CAUSE.SPONTANEOUS, 1, 4001, [0x01]), 5)
    const deadline = Date.now() + 500
    while (session.isConnected() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect(session.isConnected()).toBe(false)
  })

  test('写地址不带命令类型 → 在发帧之前就报错', async () => {
    const { port } = await stationOf()
    const session = track(new Iec104Session(parseIec104Connection(`iec104:tcp://127.0.0.1:${port}?t1-ms=1000&t2-ms=100&t3-ms=5000`)))
    await expect(session.write('6001', true)).rejects.toThrow('命令类型')
    await expect(session.write('1/6001', true)).rejects.toThrow('不支持的写命令类型')
    await expect(session.write('103/3001', 0)).rejects.toThrow('IOA 固定为 0')
  })
})

/** 从收到的 I 帧里挑出命令帧。 */
function commandsOf(station: FakeStation): { typeId: number; cause: number; ioa: number; body: number[] }[] {
  return station.received
    .filter((apdu): apdu is Extract<Apdu, { kind: 'i' }> => apdu.kind === 'i')
    .map((apdu) => apdu.asdu)
    .filter((asdu) => CONTROL_TYPE_IDS.has(asdu[0] ?? 0))
    .map((asdu) => ({
      typeId: asdu[0] ?? 0,
      cause: (asdu[2] ?? 0) & 0x3f,
      ioa: (asdu[6] ?? 0) | ((asdu[7] ?? 0) << 8) | ((asdu[8] ?? 0) << 16),
      body: [...asdu.slice(9)],
    }))
}

describe('104 命令方向：遥控、设定值与时钟同步', () => {
  async function connectedSession(query = 't1-ms=1000&t2-ms=100&t3-ms=5000&command-timeout-ms=300'): Promise<{
    station: FakeStation
    session: Iec104Session
  }> {
    const { station, port } = await stationOf()
    const session = track(new Iec104Session(parseIec104Connection(`iec104:tcp://127.0.0.1:${port}?${query}`)))
    await session.connect()
    return { station, session }
  }

  test('单点遥控：先选择后执行，S/E 位正确，回执到齐才 resolve', async () => {
    const { station, session } = await connectedSession()
    station.onControl = (self, apdu) => {
      const asdu = apdu.kind === 'i' ? apdu.asdu : new Uint8Array()
      const ioa = (asdu[6] ?? 0) | ((asdu[7] ?? 0) << 8) | ((asdu[8] ?? 0) << 16)
      const element = [...asdu.slice(9)]
      self.sendI(TYPE_ID.C_SC_NA_1, CAUSE.ACTIVATION_CONFIRM, ioa, element)
      // 执行阶段还要一条终止；选择阶段不要。
      if (((element[0] ?? 0) & 0x80) === 0) {
        self.sendI(TYPE_ID.C_SC_NA_1, CAUSE.ACTIVATION_TERMINATION, ioa, element)
      }
    }

    await session.write('45/6001', true)

    const commands = commandsOf(station)
    expect(commands).toHaveLength(2)
    expect(commands[0]?.body[0]).toBe(0x81) // 选择 + 合
    expect(commands[1]?.body[0]).toBe(0x01) // 执行 + 合
    expect(commands[0]?.ioa).toBe(6001)
  })

  test('选择被拒 → 不再发执行帧（绝不「没选上就合闸」）', async () => {
    const { station, session } = await connectedSession()
    station.onControl = (self, apdu) => {
      const asdu = apdu.kind === 'i' ? apdu.asdu : new Uint8Array()
      self.sendI(TYPE_ID.C_SC_NA_1, CAUSE.UNKNOWN_INFORMATION_OBJECT_ADDRESS, 6001, [...asdu.slice(9)])
    }

    await expect(session.write('45/6001', true)).rejects.toThrow('未知信息对象地址')
    expect(commandsOf(station)).toHaveLength(1)
  })

  test('执行只回激活确认不回终止 → 超时并说明是执行阶段', async () => {
    const { station, session } = await connectedSession()
    station.onControl = (self, apdu) => {
      const asdu = apdu.kind === 'i' ? apdu.asdu : new Uint8Array()
      self.sendI(TYPE_ID.C_SC_NA_1, CAUSE.ACTIVATION_CONFIRM, 6001, [...asdu.slice(9)])
    }

    await expect(session.write('45/6001', true)).rejects.toThrow('执行超时')
  })

  test('双点遥控按 1/2 下发，布尔值映射为合=2', async () => {
    const { station, session } = await connectedSession('t1-ms=1000&t2-ms=100&t3-ms=5000&command-timeout-ms=300&select-before-operate=false')
    station.onControl = (self) => {
      self.sendI(TYPE_ID.C_DC_NA_1, CAUSE.ACTIVATION_CONFIRM, 6002, [0x02])
      self.sendI(TYPE_ID.C_DC_NA_1, CAUSE.ACTIVATION_TERMINATION, 6002, [0x02])
    }

    await session.write('46/6002', true)
    const commands = commandsOf(station)
    expect(commands).toHaveLength(1) // 关了选择就只有执行
    expect(commands[0]?.body[0]).toBe(0x02)
  })

  test('短浮点设定值：IEEE 754 高字节在前', async () => {
    const { station, session } = await connectedSession('t1-ms=1000&t2-ms=100&t3-ms=5000&command-timeout-ms=300&select-before-operate=false')
    station.onControl = (self) => {
      self.sendI(TYPE_ID.C_SE_NC_1, CAUSE.ACTIVATION_CONFIRM, 6101, [0x00, 0x00, 0xc0, 0x3f, 0x00])
      self.sendI(TYPE_ID.C_SE_NC_1, CAUSE.ACTIVATION_TERMINATION, 6101, [0x00, 0x00, 0xc0, 0x3f, 0x00])
    }

    await session.write('50/6101', 1.5)
    const body = commandsOf(station)[0]?.body ?? []
    expect(body.slice(0, 4)).toEqual([0x3f, 0xc0, 0x00, 0x00])
  })

  test('时钟同步 103/0：CP56Time2a 前两字节是本分钟内毫秒', async () => {
    const { station, session } = await connectedSession()
    station.onControl = (self, apdu) => {
      const asdu = apdu.kind === 'i' ? apdu.asdu : new Uint8Array()
      self.sendI(TYPE_ID.C_CS_NA_1, CAUSE.ACTIVATION_CONFIRM, 0, [...asdu.slice(9)])
    }
    const time = new Date(2026, 11, 12, 8, 30, 15, 250)

    await session.write('103/0', time.getTime())

    const command = commandsOf(station)[0]
    expect(command?.typeId).toBe(TYPE_ID.C_CS_NA_1)
    expect(command?.body[0]).toBe((15 * 1000 + 250) & 0xff)
    expect(command?.body[2]).toBe(30)
    expect(command?.body[3]).toBe(8)
    // 子站回执的 CP56 也能被解回同一时刻
    const ack = parseAsdu(new Uint8Array([TYPE_ID.C_CS_NA_1, 0x01, CAUSE.ACTIVATION_CONFIRM, 0, 1, 0, 0, 0, 0, ...(command?.body ?? [])]))
    expect(ack.objects[0]?.timestampMillis).toBe(time.getTime())
  })
})
