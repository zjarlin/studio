import type { PlcAddress, PlcAddressDefaults } from "../shared/address.ts"
import type { PlcHealth, PlcHealthStatus } from "../shared/health.ts"
import { isPlcDataFormat, type PlcDataFormat } from "../shared/byte-order.ts"
import type {
  DeviceAddressScanOptions,
  DeviceAddressScanResult,
  DeviceSession,
} from "../shared/device/contract.ts"
import { supportsAddressScan } from "../shared/device/contract.ts"
import { PlcError, isTransportLoss, toPlcError } from "../shared/errors.ts"
import type { PlcUriAuth } from "../shared/uri.ts"
import type { PlcSample } from "../shared/quality.ts"
import { badSample, createSample } from "../shared/quality.ts"
import {
  applyScaling,
  isWritableTag,
  removeScaling,
  tagLength,
  type PlcTag,
} from "../shared/tag.ts"
import { modbusScanSource, runAddressScan, type AddressScanSource } from "./drivers/address-scan.ts"
import { parseModbusAddress } from "./drivers/modbus/address.ts"
import type { PlcDataType, PlcScalar } from "../shared/types.ts"
import type {
  PlcAddressUnit,
  PlcConnection,
  PlcConnectionState,
  PlcDriver,
  PlcReadRequest,
  PlcSession,
  PlcTarget,
  PlcWriteEntry,
  PlcWriteRequest,
} from "./contract.ts"
import {
  decodeArray,
  decodeScalar,
  decodeString,
  encodeScalar,
  encodeString,
  scalarByteWidth,
} from "./byte-transform.ts"
import { AsyncLock } from "./lock.ts"
import type { PlcLogger } from "./log.ts"
import type { PlcTransport } from "./transport.ts"

export interface PlcConnectionConfig {
  readonly id: string
  readonly driver: PlcDriver
  readonly transport: PlcTransport
  /**
   * 规范 URI（已打码）。日志与回显只认它，不接受调用方再拼一份。
   *
   * 不传时按 `<协议>:<传输 label>` 派生（`modbus-tcp:tcp://10.0.0.5:502`）——
   * 这正是 Kotlin `DeviceConnection.connectionString` 的形状，也能被
   * `parsePlcUri()` 原样读回。测试替身与一次性脚本因此不必构造 URI。
   */
  readonly uri?: string
  /** 协议自己的参数（URI 解析结果）。不传 = 全部走驱动默认值。 */
  readonly protocolParams?: Readonly<Record<string, string | number | boolean>>
  /**
   * 协议层认证原文。**只**下发给 `createSession()`，不进日志、不进 `uri`。
   *
   * 现场总线驱动不会被给到它（解析期已按 `supportsAuth` 拒绝），所以有值就说明
   * 是 OPC UA / MQTT 那类将来会声明的协议。
   */
  readonly auth?: PlcUriAuth
  readonly tags?: readonly PlcTag[]
  readonly timeoutMs?: number
  readonly reconnect?: boolean
  readonly dataFormat?: PlcDataFormat
  readonly zeroBased?: boolean
  readonly station?: number
  readonly log?: PlcLogger
}

/** 解析后的点位：tag 定义 + 结构化地址 + 编解码参数。 */
interface ResolvedTag {
  readonly tagId: string | undefined
  readonly address: PlcAddress
  readonly raw: string
  readonly dataType: PlcDataType
  readonly length: number
  readonly bit: boolean
  readonly format: PlcDataFormat
  readonly scale: number | undefined
  readonly bias: number | undefined
  readonly stringReverse: boolean
  /** 点位定义本身（注册点位或临时对象），写权限与长度校验都以它为准。 */
  readonly tag: Omit<PlcTag, "id"> & { readonly id?: string }
}

/**
 * 一个待读点位展开后的请求列表。
 *
 * 一个点位可能因为超过驱动单帧上限而被拆成多段；批量调度必须**先按点位展开、
 * 再整体发给会话、最后按点位回收**，否则分段字节会被错配到相邻点位上。
 */
interface ReadPlan {
  readonly resolved: ResolvedTag
  readonly requests: readonly PlcReadRequest[]
}

/** 一个待写点位展开后的请求（写不允许分段，超限时在用法校验阶段就抛错）。 */
interface WritePlan {
  readonly resolved: ResolvedTag
  readonly request: PlcWriteRequest
  readonly value: PlcScalar | readonly PlcScalar[]
}

/**
 * 一条连接：状态机 + 点位解析 + 编解码 + 质量标注。
 *
 * 分工明确：
 * - **驱动**只管帧（`PlcSession.read/write`，收发原始字节）；
 * - **连接**管语义（数据类型、字节序、换算、质量、时间戳、重连）；
 * - **传输**只管 socket。
 *
 * 三条不变量：
 * 1. 设备/协议失败**不抛**，变成 `quality: 'bad'` 的样本；只有用法错误（未知 tag、
 *    地址语法错、写只读点）才抛。
 * 2. 所有往返串行（`AsyncLock`），并发调用排队。
 * 3. 链路断掉后下一次读会**惰性重连一次**，重建会话；`reconnect: false` 时直接失败。
 */
export class PlcConnectionImpl implements PlcConnection {
  readonly id: string
  readonly protocol: string
  readonly uri: string
  private readonly driver: PlcDriver
  private readonly transport: PlcTransport
  private readonly tagsById = new Map<string, PlcTag>()
  private readonly lock = new AsyncLock()
  private readonly timeoutMs: number
  private readonly reconnect: boolean
  private readonly defaults: PlcAddressDefaults
  private readonly log: PlcLogger
  private readonly disposeLoss: () => void
  private session: PlcSession | undefined
  private pending: Promise<void> | undefined
  private currentState: PlcConnectionState = "idle"
  private readonly subscriptionStops = new Set<() => void>()

  constructor(private readonly config: PlcConnectionConfig) {
    this.id = config.id
    this.protocol = config.driver.protocol
    this.uri = config.uri ?? `${config.driver.protocol}:${config.transport.label}`
    this.driver = config.driver
    this.transport = config.transport
    this.timeoutMs = config.timeoutMs ?? 3_000
    this.reconnect = config.reconnect ?? true
    this.log = config.log ?? (() => {})
    const model = config.protocolParams?.["model"]
    this.defaults = {
      ...(config.station === undefined ? {} : { station: config.station }),
      ...(config.zeroBased === undefined ? {} : { zeroBased: config.zeroBased }),
      ...(config.dataFormat === undefined ? {} : { dataFormat: config.dataFormat }),
      // S7 连接级机型：地址解析继承它，逐点 `model=…;` 前缀仍优先。
      ...(typeof model === "string" ? { model } : {}),
    }
    if (config.tags !== undefined) this.registerTags(config.tags)
    this.disposeLoss = this.transport.onLoss((error) => {
      if (this.currentState === "closed") return
      this.session = undefined
      this.currentState = "degraded"
      this.log("warn", `[${this.id}] 链路断开，等待下次读取时重连`, {
        code: error.code,
        message: error.message,
      })
    })
  }

  get state(): PlcConnectionState {
    return this.currentState
  }

  get tags(): ReadonlyMap<string, PlcTag> {
    return this.tagsById
  }

  registerTags(tags: readonly PlcTag[]): void {
    for (const tag of tags) this.tagsById.set(tag.id, tag)
  }

  parseAddress(raw: string): PlcAddress {
    return this.driver.parseAddress(raw, this.defaults)
  }

  async connect(): Promise<void> {
    if (this.currentState === "ready") return
    if (this.currentState === "connecting" && this.pending !== undefined) return await this.pending
    if (this.currentState === "closed") {
      throw new PlcError({ code: "CLOSED", message: `[${this.id}] 连接已关闭` })
    }
    this.currentState = "connecting"
    const attempt = (async () => {
      try {
        await this.transport.open()
        const session = this.driver.createSession({
          transport: this.transport,
          timeoutMs: this.timeoutMs,
          log: this.log,
          // 协议参数只在建链时下发一次：机架/槽位/网络号不会随点位变化。
          ...(this.config.protocolParams === undefined
            ? {}
            : { protocolParams: this.config.protocolParams }),
          ...(this.config.auth === undefined ? {} : { auth: this.config.auth }),
        })
        await session.connect()
        // 建链期间被 close()：不能把状态写回 ready，否则连接看起来活着、实际 socket 已关。
        if (this.currentState === "closed") {
          session.close()
          this.transport.close()
          throw new PlcError({ code: "CLOSED", message: `[${this.id}] 建链期间连接被关闭` })
        }
        this.session = session
        this.currentState = "ready"
      } catch (error) {
        this.session = undefined
        // `close()` 已经把状态钉成 `closed`，这里不能无条件回退成 `idle`：
        // 否则「建链期间被关闭」的连接看起来又能 connect()，CLOSED 就不再是终态。
        if (this.currentState !== "closed") this.currentState = "idle"
        this.transport.close()
        throw toPlcError(error, "CONNECT_FAILED")
      } finally {
        this.pending = undefined
      }
    })()
    this.pending = attempt
    return await attempt
  }

  async close(): Promise<void> {
    this.currentState = "closed"
    for (const stop of this.subscriptionStops) stop()
    this.disposeLoss()
    try {
      this.session?.close()
    } finally {
      this.session = undefined
      this.transport.close()
    }
  }

  /**
   * 按点位读一轮再等一秒。`close()` 结束等待并停掉后续读取。
   * 没有点位时直接结束，不发请求。
   */
  async *subscribe(targets: readonly string[]): AsyncGenerator<PlcSample> {
    if (targets.length === 0 || this.currentState === "closed") return
    let stopped = false
    let wake: (() => void) | undefined
    const stop = (): void => {
      stopped = true
      const current = wake
      wake = undefined
      current?.()
    }
    this.subscriptionStops.add(stop)
    try {
      while (!stopped) {
        const samples: PlcSample[] = []
        for (const target of targets) {
          try {
            samples.push(await this.read(target))
          } catch (error) {
            if (stopped) return
            throw error
          }
          if (stopped) return
        }
        if (stopped) return
        for (const sample of samples) yield sample
        if (stopped) return
        const gate = Promise.withResolvers<void>()
        const timer = setTimeout(() => {
          wake = undefined
          gate.resolve()
        }, 1_000)
        wake = () => {
          clearTimeout(timer)
          gate.resolve()
        }
        await gate.promise
      }
    } finally {
      this.subscriptionStops.delete(stop)
    }
  }

  /**
   * 健康自检：确认「这条连接此刻能不能用」。
   *
   * **不额外发业务报文**，判据是「建链 + 协议握手能不能过」：
   *
   * - 未连过 / 已断链 → 真的去建一次（`ensureSession()`），
   *   失败就返回 `DOWN` + 错误码，不抛；
   * - 已经 `ready` → 直接 `UP`（不再发帧：一条正在采集的连接被自检插一帧，
   *   会和正在进行的请求抢同一条串行队列，把「自检」变成「制造超时」）；
   * - 先前 `degraded` 但这次重连成功 → `DEGRADED`，因为现场刚从断链恢复，
   *   值得让运维看到「刚才断过」而不是一条干净的 `UP`。
   *
   * 要验证「配置本身对不对」（还没登记过的连接），用服务层的 `probe()`：
   * 它按 URI 造一条临时连接、连上、再关掉，不污染注册表。
   */
  async ping(): Promise<PlcHealth> {
    const startedAt = Date.now()
    const previous = this.currentState
    const health = (
      status: PlcHealthStatus,
      message: string,
      code?: PlcHealth["code"],
    ): PlcHealth => ({
      id: this.id,
      protocol: this.protocol,
      uri: this.uri,
      status,
      message,
      durationMillis: Date.now() - startedAt,
      ...(code === undefined ? {} : { code }),
      checkedAt: new Date().toISOString(),
    })

    if (previous === "ready") {
      // 与「刚连上」同一判据：已就绪只证明传输在，不证明设备在应答。
      return this.driver.connectionHandshake === true
        ? health("UP", "链路已就绪，协议层握手已通过（本次自检未发帧）")
        : health(
            "DEGRADED",
            `链路已就绪，但 ${this.protocol} 没有协议层握手：端口通不等于设备在应答，需要读一个点位才能确认`,
          )
    }
    if (previous === "closed") return health("DOWN", "连接已关闭，需要重新创建才能自检", "CLOSED")

    try {
      await this.ensureSession()
      if (previous === "degraded") return health("DEGRADED", "链路曾断开，本次自检已重连成功")
      // 没有协议层握手的协议（Modbus / MC 3E / FINS-UDP）：`connect()` 成功只证明
      // 「TCP/UDP 通了」。现场最常见的故障恰恰是「网线插着、PLC 断电」，
      // 这时报 UP 会让运维以为设备正常，从而去查别的地方。
      if (this.driver.connectionHandshake !== true) {
        return health(
          "DEGRADED",
          `传输已连通，但 ${this.protocol} 没有协议层握手：端口通不等于设备在应答，需要读一个点位才能确认`,
        )
      }
      return health("UP", "建链与协议握手通过")
    } catch (error) {
      const info = toPlcError(error, "CONNECT_FAILED")
      return health("DOWN", `${info.code}：${info.message}`, info.code)
    }
  }

  async read(target: PlcTarget): Promise<PlcSample> {
    // 解析与参数校验在 try 之外：地址写错是用法错误，必须抛给调用方。
    const plan = this.planRead(target)
    try {
      const chunks = await this.transact(async (session) => {
        const out: Uint8Array[] = []
        for (const request of plan.requests) out.push(await session.read(request))
        return out
      })
      return this.goodSample(plan.resolved, this.decode(plan.resolved, concat(chunks)))
    } catch (error) {
      return this.badResult(plan.resolved, error)
    }
  }

  /**
   * 批量读。所有点位先展开成请求，一次 `transact` 内交给会话合并；
   * 结果按展开时的边界回收，保证顺序与逐点读完全一致。
   */
  async readMany(targets: readonly PlcTarget[]): Promise<PlcSample[]> {
    if (targets.length === 0) return []
    const plans = targets.map((target) => this.planRead(target))
    const requests = plans.flatMap((plan) => plan.requests)
    let chunks: readonly (Uint8Array | PlcError)[]
    try {
      chunks = await this.transact(async (session) => {
        if (session.readMany !== undefined) return await session.readMany(requests)
        const out: Uint8Array[] = []
        for (const request of requests) out.push(await session.read(request))
        return out
      })
    } catch (error) {
      // 整批失败通常是链路问题。逐点重试保住「逐点独立成败」的既有契约：
      // 一个坏地址不该让同一批里的好点位全部变 bad。
      return await this.readPlansOneByOne(plans)
    }
    if (chunks.length !== requests.length) {
      // 驱动返回的块数与请求数不符：按错位字节解码会静默读出错值，宁可回退逐点。
      return await this.readPlansOneByOne(plans)
    }
    const samples: PlcSample[] = []
    let cursor = 0
    for (const plan of plans) {
      const count = plan.requests.length
      const parts = chunks.slice(cursor, cursor + count)
      cursor += count
      const bytes: Uint8Array[] = []
      let failure: PlcError | undefined
      for (const part of parts) {
        if (part instanceof PlcError) failure = part
        else bytes.push(part)
      }
      if (failure !== undefined) {
        samples.push(this.badResult(plan.resolved, failure))
        continue
      }
      try {
        samples.push(this.goodSample(plan.resolved, this.decode(plan.resolved, concat(bytes))))
      } catch (error) {
        samples.push(this.badResult(plan.resolved, error))
      }
    }
    return samples
  }

  async write(target: PlcTarget, value: PlcScalar | readonly PlcScalar[]): Promise<PlcSample> {
    const plan = this.planWrite(target, value)
    try {
      await this.transact((session) => session.write(plan.request))
      return this.goodSample(plan.resolved, plan.value)
    } catch (error) {
      return this.badResult(plan.resolved, error, "写入失败")
    }
  }

  async writeMany(entries: readonly PlcWriteEntry[]): Promise<PlcSample[]> {
    if (entries.length === 0) return []
    const plans = entries.map((entry) => this.planWrite(entry.target, entry.value))
    try {
      await this.transact(async (session) => {
        if (session.writeMany !== undefined) {
          await session.writeMany(plans.map((plan) => plan.request))
          return
        }
        for (const plan of plans) await session.write(plan.request)
      })
      return plans.map((plan) => this.goodSample(plan.resolved, plan.value))
    } catch (error) {
      // 写与读不同：批量可能已经部分生效，重放整批会重复副作用（脉冲输出、计数器累加）。
      // 因此整批标 bad，把「写没写进去不确定」如实告诉调用方。
      return plans.map((plan) => this.badResult(plan.resolved, error, "批量写入失败"))
    }
  }

  /** 解析点位：注册过的 id → tag；给对象 → 现用现建；裸地址字符串 → 报错（缺 dataType）。 */
  private resolve(target: PlcTarget): ResolvedTag {
    let tag: (Omit<PlcTag, "id"> & { readonly id?: string }) | undefined
    let rawAddress: string
    if (typeof target === "string") {
      const registered = this.tagsById.get(target)
      if (registered === undefined) {
        throw new PlcError({
          code: "NOT_FOUND",
          message: `未注册的点位：${target}。裸地址读取请显式给出 dataType，例如 read({ address: "${target}", dataType: "uint16" })`,
          detail: { target },
        })
      }
      tag = registered
      rawAddress = registered.address
    } else {
      tag = target
      rawAddress = target.address
    }
    const address = this.driver.parseAddress(rawAddress, this.defaults)
    const dataType = tag.dataType
    const length = tagLength({ ...tag, id: tag.id ?? rawAddress })
    const bit = dataType === "bool"
    if (bit && !this.driver.capabilities.bitRead) {
      throw new PlcError({
        code: "UNSUPPORTED_ADDRESS",
        message: `${this.protocol} 驱动不支持位读`,
        detail: { address: rawAddress },
      })
    }
    return {
      tagId: tag.id,
      address,
      raw: rawAddress,
      dataType,
      length,
      bit,
      // 连接级 dataFormat 必须生效：否则 config.dataFormat 写了也白写，现场只看到驱动默认值。
      format: resolveFormat(tag, address, this.config.dataFormat ?? this.driver.defaultDataFormat),
      scale: tag.scale,
      bias: tag.bias,
      stringReverse: tag.stringReverse ?? false,
      tag,
    }
  }

  /** 把一个点位展开成请求列表：超帧上限时按驱动声明的地址单位切段。 */
  private planRead(target: PlcTarget): ReadPlan {
    const resolved = this.resolve(target)
    const bytes = resolved.bit
      ? resolved.length
      : resolved.length * scalarByteWidth(resolved.dataType)
    const limit = Math.max(1, this.driver.capabilities.maxBytesPerRequest)
    if (bytes <= limit) {
      return {
        resolved,
        requests: [{ address: resolved.address, bytes, bit: resolved.bit }],
      }
    }
    // 超出单帧上限要切段。**位读的 `bytes` 是位个数，其余是字节数**，单位不同，
    // 不能共用一个步长公式；地址推进也必须按驱动声明的单位算：
    // 直接拿字节数加 offset，会让 Modbus/三菱/欧姆龙的第二段跳到 240 号寄存器。
    const unit = this.driver.addressUnit?.(resolved.address, resolved.bit) ?? "byte"
    const bitsPerUnit = bitsPerUnitOf(unit)
    const step = resolved.bit ? limit : byteStep(limit, resolved.dataType, unit)
    const requests: PlcReadRequest[] = []
    let address = resolved.address
    let cursor = 0
    while (cursor < bytes) {
      const slice = Math.min(step, bytes - cursor)
      requests.push({ address, bytes: slice, bit: resolved.bit })
      cursor += slice
      if (cursor >= bytes) break
      address = advanceAddress(address, slice, resolved.bit, bitsPerUnit)
    }
    return { resolved, requests }
  }

  /** 自动寻址：只读探测，默认交给驱动的协议适配层。 */
  async scanAddresses(options: DeviceAddressScanOptions = {}): Promise<DeviceAddressScanResult> {
    if (this.driver.capabilities.addressScan !== true) {
      throw new PlcError({
        code: "UNSUPPORTED_OPERATION",
        message: `${this.protocol} 驱动不支持地址扫描`,
        detail: { protocol: this.protocol },
      })
    }
    if (options.signal?.aborted === true) {
      const error = new Error("地址扫描已取消")
      error.name = "AbortError"
      throw error
    }
    const scan = this.driver.scanAddresses
    if (this.protocol.startsWith("modbus-")) {
      return await this.transact(async (session) => {
        return await runAddressScan(this.modbusScanSource(session), options)
      })
    }
    if (scan !== undefined) {
      return await this.transact(async (session) => {
        return await scan.call(this.driver, session, options)
      })
    }
    return await this.transact(async (session) => {
      const sessionLike = session as unknown as DeviceSession
      if (supportsAddressScan(sessionLike)) {
        return await sessionLike.scanAddresses(options)
      }
      throw new PlcError({
        code: "UNSUPPORTED_OPERATION",
        message: `${this.protocol} 驱动没有地址扫描实现`,
        detail: { protocol: this.protocol },
      })
    })
  }

  /** Modbus 兜底扫描源：不依赖驱动是否实现 `scanAddresses`。 */
  private modbusScanSource(session: PlcSession): AddressScanSource {
    return modbusScanSource(
      this.protocol,
      async (candidate) => {
        const address = parseModbusAddress(candidate.address, this.defaults, this.protocol)
        return await session.read({ address, bytes: candidate.bytes, bit: candidate.bit })
      },
      async (candidates) => {
        const requests = candidates.map((candidate) => ({
          address: parseModbusAddress(candidate.address, this.defaults, this.protocol),
          bytes: candidate.bytes,
          bit: candidate.bit,
        }))
        if (session.readMany === undefined) {
          return requests.map(() => new PlcError({ code: "PROTOCOL_ERROR", message: "Modbus 会话不支持批量读" }))
        }
        return await session.readMany(requests)
      },
    )
  }

  /** 逐点读回退：批量失败时保住「逐点独立成败」，每段仍在一次 lock 内串行。 */
  private async readPlansOneByOne(plans: readonly ReadPlan[]): Promise<PlcSample[]> {
    const samples: PlcSample[] = []
    for (const plan of plans) {
      try {
        const chunks = await this.transact(async (session) => {
          const out: Uint8Array[] = []
          for (const request of plan.requests) out.push(await session.read(request))
          return out
        })
        samples.push(this.goodSample(plan.resolved, this.decode(plan.resolved, concat(chunks))))
      } catch (error) {
        samples.push(this.badResult(plan.resolved, error))
      }
    }
    return samples
  }

  /** 写一个点位的用法校验与编码；调用方在发报文前就要拿到用法错误。 */
  private planWrite(target: PlcTarget, value: PlcScalar | readonly PlcScalar[]): WritePlan {
    const resolved = this.resolve(target)
    if (!this.driver.capabilities.write) {
      throw new PlcError({
        code: "UNSUPPORTED_OPERATION",
        message: `${this.protocol} 驱动不支持写入`,
      })
    }
    // 注册点位与临时点位一视同仁：`access` 默认是 read，不能因为「没注册」就绕过写权限检查。
    const tag = resolved.tag
    if (!isWritableTag({ ...tag, id: tag.id ?? resolved.raw })) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `点位 ${tag.id ?? resolved.raw} 未声明可写（access=${tag.access ?? "read"}）`,
        detail: { tagId: tag.id, access: tag.access ?? "read" },
      })
    }
    const payload = this.encode(resolved, value)
    // 「一次写不完」是**点表/用法的错**，不是设备错：写没有分段（半条写出去无法回滚），
    // 所以要在发报文前拦下并抛给调用方，不能变成 quality: bad 让现场以为设备没回。
    const limit = Math.max(1, this.driver.capabilities.maxBytesPerRequest)
    if (payload.length > limit) {
      throw new PlcError({
        code: "UNSUPPORTED_OPERATION",
        message: `单次写入 ${payload.length} 字节超过 ${this.protocol} 上限 ${limit}`,
        detail: { bytes: payload.length, limit },
      })
    }
    return {
      resolved,
      value,
      request: { address: resolved.address, bytes: payload.length, bit: resolved.bit, payload },
    }
  }

  private goodSample(resolved: ResolvedTag, value: PlcScalar | readonly PlcScalar[]): PlcSample {
    return createSample({
      ...(resolved.tagId === undefined ? {} : { tagId: resolved.tagId }),
      address: resolved.raw,
      dataType: resolved.dataType,
      value,
      quality: "good",
    })
  }

  /** 一次串行往返；链路类失败会先标记 degraded，让下一次调用触发重连。 */
  private async transact<T>(run: (session: PlcSession) => Promise<T>): Promise<T> {
    return await this.lock.run(async () => {
      const session = await this.ensureSession()
      try {
        return await run(session)
      } catch (error) {
        if (isTransportLoss(error)) {
          this.session = undefined
          this.currentState = "degraded"
        }
        throw error
      }
    })
  }

  private async ensureSession(): Promise<PlcSession> {
    if (this.currentState === "ready" && this.session !== undefined) return this.session
    if (this.currentState === "closed") {
      throw new PlcError({ code: "CLOSED", message: `[${this.id}] 连接已关闭` })
    }
    if (!this.reconnect && this.currentState === "degraded") {
      throw new PlcError({
        code: "NOT_CONNECTED",
        message: `[${this.id}] 链路已断开且未开启自动重连`,
      })
    }
    await this.connect()
    if (this.session === undefined) {
      throw new PlcError({ code: "NOT_CONNECTED", message: `[${this.id}] 未能建立会话` })
    }
    return this.session
  }

  private decode(resolved: ResolvedTag, raw: Uint8Array): PlcScalar | readonly PlcScalar[] {
    const { dataType, length, format } = resolved
    if (dataType === "bytes") return raw
    if (dataType === "string") {
      return decodeString(raw, { encoding: "ascii", reverseWords: resolved.stringReverse })
    }
    if (dataType === "bool") {
      const values = Array.from({ length }, (_, index) => ((raw[index] ?? 0) & 1) !== 0)
      return length === 1 ? (values[0] ?? false) : values
    }
    const values = decodeArray(dataType, raw, length, format).map((value) =>
      typeof value === "number" && (resolved.scale !== undefined || resolved.bias !== undefined)
        ? applyScaling(value, { id: "", address: resolved.raw, dataType, ...pickScaling(resolved) })
        : value,
    )
    return length === 1 ? (values[0] ?? 0) : values
  }

  private encode(resolved: ResolvedTag, value: PlcScalar | readonly PlcScalar[]): Uint8Array {
    const { dataType, length, format } = resolved
    const values: readonly PlcScalar[] = Array.isArray(value) ? value : [value as PlcScalar]
    if (dataType === "bool") {
      // 位写必须与声明长度一致：少写几位不会报错，但会把「只写了一部分」当成成功。
      if (values.length !== length) {
        throw new PlcError({
          code: "INVALID_VALUE",
          message: `位点位 ${resolved.raw} 声明 ${length} 位，实际写入 ${values.length} 位`,
          detail: { raw: resolved.raw, length, received: values.length },
        })
      }
      const out = new Uint8Array(values.length)
      values.forEach((item, index) => {
        if (typeof item !== "boolean") {
          throw new PlcError({
            code: "INVALID_VALUE",
            message: `bool 点位需要布尔值：${String(item)}`,
          })
        }
        out[index] = item ? 1 : 0
      })
      return out
    }
    if (dataType === "string") {
      const text = typeof value === "string" ? value : String(value)
      const encoded = encodeString(text, {
        encoding: "ascii",
        reverseWords: resolved.stringReverse,
      })
      assertExactLength(resolved, encoded.length, length)
      return encoded
    }
    if (dataType === "bytes") {
      if (!(value instanceof Uint8Array)) {
        throw new PlcError({ code: "INVALID_VALUE", message: "bytes 点位需要 Uint8Array" })
      }
      assertExactLength(resolved, value.length, length)
      return value
    }
    if (values.length !== length) {
      throw new PlcError({
        code: "INVALID_VALUE",
        message: `点位 ${resolved.raw} 需要 ${length} 个元素，实际 ${values.length}`,
      })
    }
    const parts = values.map((item) => {
      const raw =
        typeof item === "number" && (resolved.scale !== undefined || resolved.bias !== undefined)
          ? removeScaling(item, {
              id: "",
              address: resolved.raw,
              dataType,
              ...pickScaling(resolved),
            })
          : item
      return encodeScalar(dataType, raw, format)
    })
    return concat(parts)
  }

  private badResult(resolved: ResolvedTag, error: unknown, label = "读取失败"): PlcSample {
    const info = toPlcError(error, "PROTOCOL_ERROR").toInfo()
    this.log("warn", `[${this.id}] ${label}`, { address: resolved.raw, code: info.code })
    return badSample({
      ...(resolved.tagId === undefined ? {} : { tagId: resolved.tagId }),
      address: resolved.raw,
      dataType: resolved.dataType,
      error: info,
    })
  }
}

/**
 * 字节序优先级：点位显式声明 > 地址前缀 `format=` > 驱动默认。
 *
 * 地址里带 `format=` 是上游 Modbus 的写法（`s=1;x=3;format=DCBA;40001`），
 * 现场点表大量存在，不能在迁移时静默丢掉。
 */
function resolveFormat(
  tag: Omit<PlcTag, "id"> & { readonly id?: string },
  address: PlcAddress,
  fallback: PlcDataFormat,
): PlcDataFormat {
  if (tag.dataFormat !== undefined) return tag.dataFormat
  const fromAddress = address.options?.format
  if (typeof fromAddress === "string" && isPlcDataFormat(fromAddress)) return fromAddress
  return fallback
}

/** 一个地址单位里有多少位：位单位=1、字节单位=8、字单位=16。 */
function bitsPerUnitOf(unit: PlcAddressUnit): number {
  if (unit === "bit") return 1
  // 位读落在字节/字地址上时（S7 的 DB1.DBX0.0、三菱的 D100.3），一个单位仍是 8/16 位。
  if (unit === "word") return 16
  return 8
}

/** 字节读的一段最多多少字节：按元素宽度对齐，字单位还要保证偶数。 */
function byteStep(limit: number, dataType: PlcDataType, unit: PlcAddressUnit): number {
  const elementBytes = scalarByteWidth(dataType)
  let step = Math.max(1, Math.floor(limit / elementBytes)) * elementBytes
  if (unit === "word" && step % 2 !== 0) step = Math.max(2, step - 1)
  return step
}

/**
 * 下一段的起始地址。
 *
 * 用**绝对量**换算，而不是「offset += 段长 / 单位字节」：位读可能从字中间开始
 * （`D100.3` 读 20 位），按单位整除会把剩下的位丢掉。折算成绝对位号再拆回
 * `offset + bit`，任何起点、任何段长都落得回去。
 */
function advanceAddress(
  address: PlcAddress,
  slice: number,
  bit: boolean,
  bitsPerUnit: number,
): PlcAddress {
  if (bit) {
    const absolute = address.offset * bitsPerUnit + (address.bit ?? 0) + slice
    const offset = Math.floor(absolute / bitsPerUnit)
    const nextBit = absolute % bitsPerUnit
    // `...address` 可能带着原来的 `bit`，所以先解构掉再按需要放回去：
    // 位单位的地址（三菱 M0、GE I1）没有独立位号字段，该让 `bit` **缺键**
    // （`exactOptionalPropertyTypes` 下写 `bit: undefined` 与「不写」不是同一个类型）。
    const { bit: _previousBit, ...rest } = address
    const next: PlcAddress = { ...rest, offset }
    return bitsPerUnit === 1 ? next : { ...next, bit: nextBit }
  }
  const bytesPerUnit = bitsPerUnit / 8
  if (slice % bytesPerUnit !== 0) {
    throw new PlcError({
      code: "INVALID_VALUE",
      message: `地址 ${address.raw} 的偏移单位与分段长度不匹配：${slice} 字节 / ${bytesPerUnit} 字节每单位`,
      detail: { raw: address.raw, slice, bytesPerUnit },
    })
  }
  return { ...address, offset: address.offset + slice / bytesPerUnit }
}

function assertExactLength(resolved: ResolvedTag, actual: number, declared: number): void {
  if (actual === declared) return
  throw new PlcError({
    code: "INVALID_VALUE",
    message: `点位 ${resolved.raw} 声明 ${declared} 字节，实际写入 ${actual} 字节`,
    detail: { raw: resolved.raw, declared, actual },
  })
}

function pickScaling(resolved: ResolvedTag): { scale?: number; bias?: number } {
  return {
    ...(resolved.scale === undefined ? {} : { scale: resolved.scale }),
    ...(resolved.bias === undefined ? {} : { bias: resolved.bias }),
  }
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0] ?? new Uint8Array(0)
  let total = 0
  for (const part of parts) total += part.length
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** 供测试与上层复用：把任意 thrown 值收敛成可展示的样本。 */
export { decodeScalar, encodeScalar }
