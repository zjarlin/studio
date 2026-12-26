/**
 * IEC 60870-5-104 会话：一条 TCP 连接 = 一个子站（公共地址）。
 *
 * 与 plc4x-ts 的「一问一答」不同，104 是**子站主动上报**的协议：主站不能按点位
 * 点名读，只能发总召唤（C_IC_NA_1）让子站把当前值全送一遍，之后靠自发上送
 * （COT=3）刷新。所以：
 *
 * - `subscribe(addresses)` = 记住点位 + 触发一次总召唤，等「激活确认（7）」与
 *   「激活终止（10）」都到齐才算建订成功；
 * - `read(addresses)` 返回**缓存**里的最新值；没收到过的点是 `NO_DATA`，
 *   不能返回 0 当作真值。
 *
 * 链路参数按标准实现：k 发送窗口、w 接收窗口、t1 发送超时、t2 确认延时、
 * t3 空闲测试。序号是 15 位、逐帧加一；对端序号不连续时整条连接作废
 * （不猜、不跳过 —— 跳过会把后面所有帧错位解释）。
 *
 * 本期只做监视方向（读）。`write()` 明确抛错，等 M4 的遥控/设定值再补。
 */
import net from 'node:net'

import type { DeviceReading, DeviceSession } from '../../shared/device/index.ts'

import { ApciError, decodeApdu, encodeIFrame, encodeSFrame, encodeUFrame, takeApdu, U_FUNCTION } from '../../shared/iec104/apci.ts'
import type { Apdu } from '../../shared/iec104/apci.ts'
import { AsduError, CAUSE, CONTROL_TYPE_IDS, TYPE_ID, buildClockSyncAsdu, buildControlAsdu, buildInterrogationAsdu, parseAsdu } from '../../shared/iec104/asdu.ts'
import type { Iec104Asdu } from '../../shared/iec104/asdu.ts'
import { parseIoa, parseCommandAddress } from '../../shared/iec104/address.ts'
import type { CommandPhase } from '../../shared/iec104/address.ts'
import type { Iec104Settings } from '../../shared/iec104/settings.ts'

interface CachedReading {
  readonly value: boolean | number
  readonly raw: boolean | number
  readonly quality: string
  readonly error?: string
  readonly timeMillis?: number
}

interface IecValueListener {
  push(ioa: number, reading: CachedReading): void
  end(error: Error): void
}

interface Waiter {
  readonly resolve: () => void
  readonly reject: (error: Error) => void
  readonly timer: ReturnType<typeof setTimeout>
}

/** 在飞命令的回执等待。同一时刻最多一条（`write()` 串行化）。 */
interface CommandWaiter {
  readonly typeId: number
  readonly ioa: number
  /**
   * `select` / `execute` 是遥控的两阶段；`clock` 是时钟同步 —— 它只有激活确认
   * （COT=7）一条回执，没有激活终止，等终止会白等到超时。
   */
  readonly stage: CommandStage
  /** 执行阶段已收到激活确认（COT=7），还差终止。 */
  confirmed: boolean
  readonly resolve: () => void
  readonly reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout> | undefined
}

type CommandStage = CommandPhase | 'clock'

function stageLabel(stage: CommandStage): string {
  if (stage === 'clock') return '时钟同步'
  return stage === 'select' ? '选择' : '执行'
}

/** 传送原因的中文说明，只用于报错文案。 */
function causeText(cause: number): string {
  switch (cause) {
    case CAUSE.UNKNOWN_TYPE:
      return '不支持的类型标识'
    case CAUSE.UNKNOWN_CAUSE:
      return '不支持的传送原因'
    case CAUSE.UNKNOWN_COMMON_ADDRESS:
      return '未知公共地址'
    case CAUSE.UNKNOWN_INFORMATION_OBJECT_ADDRESS:
      return '未知信息对象地址'
    default:
      return `COT ${cause}`
  }
}

export class Iec104Session implements DeviceSession {
  private socket: net.Socket | undefined
  private buffer = Buffer.alloc(0)
  private connected = false
  private started = false

  /** 下一条 I 帧要用的发送序号。 */
  private sendSeq = 0
  /** 期望收到的下一条 I 帧序号（同时就是本端的接收计数）。 */
  private recvSeq = 0
  /** 对端已确认到的发送序号。 */
  private ackedSeq = 0
  /** 尚未被 S 帧确认的接收帧数。 */
  private pendingAcks = 0
  private ackTimer: ReturnType<typeof setTimeout> | undefined
  private idleTimer: ReturnType<typeof setTimeout> | undefined

  private readonly cache = new Map<number, CachedReading>()
  private readonly points = new Set<number>()

  private startWaiter: Waiter | undefined
  private testWaiter: Waiter | undefined
  private interrogation:
    | {
        readonly promise: Promise<void>
        readonly settle: { resolve: () => void; reject: (error: Error) => void }
        // 必填但可为 undefined：宿主开了 `exactOptionalPropertyTypes`，
        // 可选属性不收 `undefined`。
        timer: ReturnType<typeof setTimeout> | undefined
      }
    | undefined

  /** 命令串行链：前一条无论成败都放行下一条，但绝不同时在飞。 */
  private commandChain: Promise<void> = Promise.resolve()
  private commandWaiter: CommandWaiter | undefined
  private closing = false
  private readonly valueListeners = new Set<IecValueListener>()

  constructor(private readonly settings: Iec104Settings) {}

  async connect(): Promise<void> {
    if (this.connected) return
    const socket = net.connect({ host: this.settings.host, port: this.settings.port })
    socket.setNoDelay(true)
    this.socket = socket
    socket.on('data', (chunk: Buffer) => this.onData(chunk))
    socket.on('error', (error: Error) => this.fail(error))
    socket.on('close', () => this.fail(new Error('104 连接已被对端关闭')))

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup()
        reject(new Error(`104 建链超时（t0）：${this.settings.host}:${this.settings.port}`))
      }, this.settings.connectTimeoutMs)
      const onConnect = (): void => {
        cleanup()
        resolve()
      }
      const onError = (error: Error): void => {
        cleanup()
        reject(error)
      }
      const cleanup = (): void => {
        clearTimeout(timer)
        socket.off('connect', onConnect)
        socket.off('error', onError)
      }
      socket.once('connect', onConnect)
      socket.once('error', onError)
    })

    this.connected = true
    // STARTDT 之后子站才开始送数据；没等到确认就发总召唤，子站会直接丢帧。
    this.send(encodeUFrame(U_FUNCTION.STARTDT_ACT))
    await this.awaitStartDt()
    this.started = true
    this.armIdle()
  }

  async subscribe(addresses: readonly string[]): Promise<void> {
    const ioas: number[] = []
    for (const address of addresses) {
      const ioa = parseIoa(address)
      ioas.push(ioa)
      this.points.add(ioa)
    }
    if (ioas.length === 0 || !this.started) return
    await this.interrogate()
  }

  /**
   * 先挂上监听再总召唤，避免总召唤期间的值被丢掉。
   * `close()` 让迭代结束。链路失败让迭代抛错。
   */
  async *values(addresses: readonly string[]): AsyncGenerator<{ address: string, reading: DeviceReading }> {
    const wanted = new Set<number>()
    for (const address of addresses) wanted.add(parseIoa(address))
    const queue: { address: string, reading: DeviceReading }[] = []
    let notify: (() => void) | undefined
    let failure: Error | undefined
    const listener: IecValueListener = {
      push: (ioa, reading) => {
        if (!wanted.has(ioa)) return
        queue.push({
          address: String(ioa),
          reading: {
            value: reading.value,
            rawValue: reading.raw,
            quality: reading.quality,
            ...(reading.timeMillis === undefined ? {} : { sourceTimeMillis: reading.timeMillis }),
          },
        })
        const current = notify
        notify = undefined
        current?.()
      },
      end: (error) => {
        failure = error
        const current = notify
        notify = undefined
        current?.()
      },
    }
    this.valueListeners.add(listener)
    try {
      await this.subscribe(addresses)
      while (true) {
        const next = queue.shift()
        if (next !== undefined) {
          yield next
          continue
        }
        if (failure !== undefined) {
          if (this.closing) return
          throw failure
        }
        const gate = Promise.withResolvers<void>()
        notify = gate.resolve
        const late = queue.shift()
        if (late !== undefined || failure !== undefined) {
          notify = undefined
          gate.resolve()
          if (late !== undefined) queue.unshift(late)
          continue
        }
        await gate.promise
      }
    } finally {
      this.valueListeners.delete(listener)
      const current = notify
      notify = undefined
      current?.()
    }
  }

  async read(addresses: readonly string[]): Promise<readonly DeviceReading[]> {
    return addresses.map((address) => {
      const ioa = parseIoa(address)
      const cached = this.cache.get(ioa)
      if (cached === undefined) {
        return {
          value: undefined,
          rawValue: undefined,
          quality: 'NO_DATA',
        } satisfies DeviceReading
      }
      return {
        value: cached.value,
        rawValue: cached.raw,
        quality: cached.quality,
        ...(cached.timeMillis === undefined ? {} : { sourceTimeMillis: cached.timeMillis }),
        ...(cached.error === undefined ? {} : { error: cached.error }),
      } satisfies DeviceReading
    })
  }

  async write(address: string, value: unknown): Promise<void> {
    const command = parseCommandAddress(address)
    // 命令必须串行：104 的回执只带「类型 + IOA + 原因」，两条命令同时在飞时
    // 无法区分哪条被确认（选择阶段尤其要命）。
    const run = this.commandChain.then(async () => await this.runCommand(command, value))
    this.commandChain = run.then(
      () => undefined,
      () => undefined,
    )
    return await run
  }

  /** 时钟同步：C_CS_NA_1，IOA 固定 0。 */
  private async syncClock(timeMillis: number): Promise<void> {
    const waiter = this.expectCommand(TYPE_ID.C_CS_NA_1, 0, 'clock')
    try {
      this.send(this.nextIFrame(buildClockSyncAsdu(this.settings.commonAddress, timeMillis)))
    } catch (error) {
      this.dropWaiter(error)
      throw error
    }
    return await waiter
  }

  private async runCommand(command: { typeId: number; ioa: number }, value: unknown): Promise<void> {
    if (!this.isConnected()) throw new Error('104 连接不可用，命令未下发')
    if (command.typeId === TYPE_ID.C_CS_NA_1) {
      const millis = value instanceof Date ? value.getTime() : Number(value)
      if (!Number.isFinite(millis)) throw new Error(`时钟同步需要毫秒时间戳（或 Date）：${String(value)}`)
      await this.syncClock(millis)
      return
    }
    if (this.settings.selectBeforeOperate) {
      await this.issue(command, value, true)
      // 选择成功才执行；选择被拒就到此为止，绝不在没选上的情况下直接合闸。
      await this.issue(command, value, false)
      return
    }
    await this.issue(command, value, false)
  }

  /** 发一条命令并等它这一阶段落定（选择：等确认；执行：等确认 + 终止）。 */
  private async issue(command: { typeId: number; ioa: number }, value: unknown, select: boolean): Promise<void> {
    const phase = select ? 'select' : 'execute'
    const waiter = this.expectCommand(command.typeId, command.ioa, phase)
    try {
      this.send(
        this.nextIFrame(
          buildControlAsdu({
            commonAddress: this.settings.commonAddress,
            typeId: command.typeId,
            ioa: command.ioa,
            value,
            select,
          }),
        ),
      )
    } catch (error) {
      this.dropWaiter(error)
      throw error
    }
    return await waiter
  }

  private expectCommand(typeId: number, ioa: number, stage: CommandStage): Promise<void> {
    if (this.commandWaiter !== undefined) {
      throw new Error('104 命令队列异常：上一条命令还没落定')
    }
    return new Promise<void>((resolve, reject) => {
      const entry: CommandWaiter = {
        typeId,
        ioa,
        stage,
        confirmed: false,
        resolve,
        reject,
        timer: undefined,
      }
      entry.timer = setTimeout(() => {
        if (this.commandWaiter !== entry) return
        this.commandWaiter = undefined
        reject(
          new Error(
            `104 命令${stageLabel(stage)}超时（${this.settings.commandTimeoutMs}ms）：类型 ${typeId}，IOA ${ioa}，公共地址 ${this.settings.commonAddress}`,
          ),
        )
      }, this.settings.commandTimeoutMs)
      entry.timer.unref?.()
      this.commandWaiter = entry
    })
  }

  private dropWaiter(error: unknown): void {
    const entry = this.commandWaiter
    if (entry === undefined) return
    this.commandWaiter = undefined
    clearTimeout(entry.timer)
    entry.reject(error instanceof Error ? error : new Error(String(error)))
  }

  /**
   * 命令回执落定。
   *
   * - 否定确认（COT 44..47 或 P/N 位）：无条件下判 —— 串行化保证同一时刻只有一条命令在飞；
   * - 激活确认（COT 7）：选择阶段到此成功；执行阶段还要等激活终止（COT 10）；
   * - 激活终止（COT 10）：执行成功。
   */
  private settleCommand(asdu: Iec104Asdu): boolean {
    const entry = this.commandWaiter
    if (entry === undefined) return false
    const isNegative = asdu.negative || asdu.cause >= CAUSE.UNKNOWN_TYPE
    const sameType = asdu.typeId === entry.typeId
    if (!sameType) return false
    if (isNegative) {
      this.commandWaiter = undefined
      clearTimeout(entry.timer)
      entry.reject(
        new Error(
          `104 命令被拒绝（${causeText(asdu.cause)}，${asdu.negative ? 'P/N=1' : `COT=${asdu.cause}`}）：类型 ${entry.typeId}，IOA ${entry.ioa}`,
        ),
      )
      return true
    }
    if (asdu.cause === CAUSE.ACTIVATION_CONFIRM && !entry.confirmed) {
      entry.confirmed = true
      // 选择与时钟同步都只等这一条；执行的「成功」要等终止。
      if (entry.stage !== 'execute') {
        this.commandWaiter = undefined
        clearTimeout(entry.timer)
        entry.resolve()
      }
      return true
    }
    if (asdu.cause === CAUSE.ACTIVATION_TERMINATION) {
      this.commandWaiter = undefined
      clearTimeout(entry.timer)
      entry.resolve()
      return true
    }
    return false
  }

  isConnected(): boolean {
    return this.connected && this.started && this.socket?.destroyed === false
  }

  async close(): Promise<void> {
    if (this.closing) return
    this.closing = true
    this.clearTimers()
    this.connected = false
    this.started = false
    const socket = this.socket
    this.socket = undefined
    if (socket !== undefined) {
      socket.removeAllListeners()
      socket.destroy()
    }
    const closed = new Error('104 会话已关闭')
    this.rejectWaiters(closed)
    this.endValueListeners(closed)
  }

  /** 发总召唤并等「激活确认 + 激活终止」；并发调用共用同一次。 */
  private async interrogate(): Promise<void> {
    const current = this.interrogation
    if (current !== undefined) return await current.promise

    let settle: { resolve: () => void; reject: (error: Error) => void } = { resolve: () => undefined, reject: () => undefined }
    const promise = new Promise<void>((resolve, reject) => {
      settle = { resolve, reject }
    })
    const entry = { promise, settle, timer: undefined as ReturnType<typeof setTimeout> | undefined }
    this.interrogation = entry
    entry.timer = setTimeout(() => {
      if (this.interrogation === entry) this.interrogation = undefined
      settle.reject(new Error(`104 总召唤超时（t1=${this.settings.t1Ms}ms）：公共地址 ${this.settings.commonAddress}`))
    }, this.settings.t1Ms)
    entry.timer.unref?.()

    try {
      this.send(this.nextIFrame(buildInterrogationAsdu(this.settings.commonAddress)))
    } catch (error) {
      this.settleInterrogation(error instanceof Error ? error : new Error(String(error)))
    }
    return await promise
  }

  private settleInterrogation(error?: Error): void {
    const entry = this.interrogation
    if (entry === undefined) return
    this.interrogation = undefined
    if (entry.timer !== undefined) clearTimeout(entry.timer)
    if (error === undefined) entry.settle.resolve()
    else entry.settle.reject(error)
  }

  /** 组装下一条 I 帧并推进发送序号（k 窗口在这里守住）。 */
  private nextIFrame(asdu: Uint8Array): Uint8Array {
    const outstanding = this.sendSeq - this.ackedSeq
    if (outstanding >= this.settings.k) {
      throw new Error(`104 发送窗口已满（k=${this.settings.k}）：对端未确认 ${outstanding} 帧`)
    }
    const frame = encodeIFrame(asdu, this.sendSeq, this.recvSeq)
    this.sendSeq = (this.sendSeq + 1) % 32768
    return frame
  }

  private send(frame: Uint8Array): void {
    const socket = this.socket
    if (socket === undefined || socket.destroyed) throw new Error('104 连接已断开，无法发送')
    socket.write(frame)
    this.armIdle()
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    for (;;) {
      let taken: ReturnType<typeof takeApdu>
      try {
        taken = takeApdu(this.buffer)
      } catch (error) {
        // 帧界已经坏了，继续读只会把后续字节错位解释；整条连接作废。
        this.fail(error instanceof Error ? error : new Error(String(error)))
        return
      }
      if (taken === undefined) return
      this.buffer = Buffer.from(taken.rest)
      try {
        this.dispatch(decodeApdu(taken.frame))
      } catch (error) {
        if (error instanceof ApciError || error instanceof AsduError) {
          this.fail(error)
          return
        }
        throw error
      }
      this.armIdle()
    }
  }

  private dispatch(apdu: Apdu): void {
    if (apdu.kind === 'i') {
      if (apdu.sendSeq !== this.recvSeq) {
        this.fail(new Error(`104 接收序号不连续：期望 ${this.recvSeq}，收到 ${apdu.sendSeq}`))
        return
      }
      this.recvSeq = (this.recvSeq + 1) % 32768
      this.noteReceived()
      this.applyAsdu(apdu.asdu)
      return
    }
    if (apdu.kind === 's') {
      this.ackedSeq = apdu.recvSeq
      return
    }
    switch (apdu.control) {
      case U_FUNCTION.STARTDT_ACT:
        this.send(encodeUFrame(U_FUNCTION.STARTDT_CON))
        return
      case U_FUNCTION.STARTDT_CON: {
        const waiter = this.startWaiter
        this.startWaiter = undefined
        if (waiter !== undefined) {
          clearTimeout(waiter.timer)
          waiter.resolve()
        }
        return
      }
      case U_FUNCTION.STOPDT_ACT:
        this.started = false
        this.send(encodeUFrame(U_FUNCTION.STOPDT_CON))
        return
      case U_FUNCTION.TESTFR_ACT:
        this.send(encodeUFrame(U_FUNCTION.TESTFR_CON))
        return
      case U_FUNCTION.TESTFR_CON: {
        const waiter = this.testWaiter
        this.testWaiter = undefined
        if (waiter !== undefined) {
          clearTimeout(waiter.timer)
          waiter.resolve()
        }
        return
      }
      case U_FUNCTION.STOPDT_CON:
      default:
        return
    }
  }

  private applyAsdu(bytes: Uint8Array): void {
    const asdu = parseAsdu(bytes)
    for (const object of asdu.objects) {
      // 命令回执里的 IOA 是「被控点」，与遥信/遥测同号时会把命令字节灌进缓存。
      if (CONTROL_TYPE_IDS.has(asdu.typeId)) break
      if (!this.points.has(object.ioa)) continue
      const reading = readingOf(object)
      this.cache.set(object.ioa, reading)
      for (const listener of this.valueListeners) listener.push(object.ioa, reading)
    }
    // 命令回执先配：同一类型标识既可能是回执，也可能是上送（例如 45/46 不会上送，
    // 但 103 的时钟确认只在命令链路出现），配不上再走总召唤判定。
    if (this.settleCommand(asdu)) return
    if (asdu.cause === CAUSE.ACTIVATION_CONFIRM && asdu.typeId === 100 && asdu.negative) {
      this.settleInterrogation(new Error(`104 总召唤被拒绝（否定确认，公共地址 ${asdu.commonAddress}）`))
      return
    }
    if (asdu.cause === CAUSE.ACTIVATION_TERMINATION && asdu.typeId === 100) {
      this.settleInterrogation()
    }
  }

  /** 收到 I 帧后按 t2 / w 决定什么时候回 S 帧。 */
  private noteReceived(): void {
    this.pendingAcks += 1
    if (this.pendingAcks >= this.settings.w / 2) {
      this.flushAcks()
      return
    }
    if (this.ackTimer !== undefined) return
    this.ackTimer = setTimeout(() => this.flushAcks(), this.settings.t2Ms)
    this.ackTimer.unref?.()
  }

  private flushAcks(): void {
    if (this.ackTimer !== undefined) {
      clearTimeout(this.ackTimer)
      this.ackTimer = undefined
    }
    if (this.pendingAcks === 0 || !this.connected) return
    this.pendingAcks = 0
    this.send(encodeSFrame(this.recvSeq))
  }

  private armIdle(): void {
    if (this.idleTimer !== undefined) clearTimeout(this.idleTimer)
    if (!this.connected) return
    this.idleTimer = setTimeout(() => void this.probe(), this.settings.t3Ms)
    this.idleTimer.unref?.()
  }

  /** t3 到点：发 TESTFR，等不到确认就判定链路死亡（交给运行时重建）。 */
  private async probe(): Promise<void> {
    if (!this.connected) return
    try {
      this.send(encodeUFrame(U_FUNCTION.TESTFR_ACT))
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.testWaiter = undefined
          reject(new Error(`104 链路测试超时（t1=${this.settings.t1Ms}ms）`))
        }, this.settings.t1Ms)
        timer.unref?.()
        this.testWaiter = { resolve, reject, timer }
      })
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error(String(error)))
    }
  }

  private awaitStartDt(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.startWaiter = undefined
        reject(new Error(`104 STARTDT 未在 t1=${this.settings.t1Ms}ms 内确认`))
      }, this.settings.t1Ms)
      timer.unref?.()
      this.startWaiter = { resolve, reject, timer }
    })
  }

  /** 任一致命错误：连接作废，所有等待者立刻失败，不让调用方挂到超时。 */
  private fail(error: Error): void {
    if (!this.connected && this.socket === undefined) return
    this.connected = false
    this.started = false
    this.clearTimers()
    const socket = this.socket
    this.socket = undefined
    if (socket !== undefined) {
      socket.removeAllListeners()
      socket.destroy()
    }
    this.rejectWaiters(error)
    if (!this.closing) this.endValueListeners(error)
  }

  private endValueListeners(error: Error): void {
    for (const listener of this.valueListeners) listener.end(error)
  }

  private rejectWaiters(error: Error): void {
    for (const waiter of [this.startWaiter, this.testWaiter]) {
      if (waiter === undefined) continue
      clearTimeout(waiter.timer)
      waiter.reject(error)
    }
    this.startWaiter = undefined
    this.testWaiter = undefined
    // 命令必须在断链时立刻失败：等超时再报会让现场以为「命令发出去了」。
    this.dropWaiter(error)
    this.settleInterrogation(error)
  }

  private clearTimers(): void {
    if (this.ackTimer !== undefined) clearTimeout(this.ackTimer)
    if (this.idleTimer !== undefined) clearTimeout(this.idleTimer)
    this.ackTimer = undefined
    this.idleTimer = undefined
    this.pendingAcks = 0
  }
}

/**
 * 品质位 → 平台口径。
 *
 * IV 是「值不可信」，必须落 `INVALID_VALUE`；NT / SB / BL 都是「值可能不是现在这个」，
 * 落 `STALE` 并把原因写进 `error`。不把 IV 折成 0：下游看到 0 会当成真实读数。
 */
function readingOf(object: ReturnType<typeof parseAsdu>['objects'][number]): CachedReading {
  const { quality } = object
  const base = {
    value: object.value,
    raw: object.value,
    ...(object.timestampMillis === undefined ? {} : { timeMillis: object.timestampMillis }),
  }
  if (quality.invalid) return { ...base, quality: 'INVALID_VALUE', error: '子站标记 IV（无效）' }
  if (quality.notTopical) return { ...base, quality: 'STALE', error: '子站标记 NT（非当前）' }
  if (quality.substituted) return { ...base, quality: 'STALE', error: '子站标记 SB（人工置入）' }
  if (quality.blocked) return { ...base, quality: 'STALE', error: '子站标记 BL（封锁）' }
  return { ...base, quality: 'OK' }
}
