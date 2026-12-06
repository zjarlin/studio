/**
 * 非 plc4x 设备客户端运行时。
 *
 * 与 plc4x-ts 的 `Plc4x` 平行：一个进程一个实例，按连接 id 管会话；连接串/驱动
 * 变化时先关旧会话，避免改了 broker/endpoint 还往老地址发。会话断开不自愈——
 * 下一轮 ensure 检测到 `isConnected() === false` 才重建，写操作从不重放。
 *
 * 本运行时不认识任何具体协议：调用方在构造时注入 DeviceClient 列表（MQTT、
 * OPC UA 等），按 driverId / protocolCode 分派。连接信息只认 DeviceConnectionLike，
 * 装配契约是它的超集，业务包可以直接传入，但本包不反向依赖业务包。
 *
 * 端点/安全策略的精确匹配属于协议语义（例如 OPC UA 不得因找不到端点就降级
 * 到 None），由各协议的 DeviceSession.connect() 自己保证，本运行时不介入。
 */
import { supportsEvents, supportsFrames, supportsInvoke, supportsWriteAck } from '../shared/contract.ts'
import type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceEvent,
  DeviceEventSubscription,
  DeviceFrame,
  DeviceFrameSubscription,
  DeviceInvocation,
  DeviceInvocationResult,
  DeviceReading,
  DeviceSession,
  DeviceWriteAckOptions,
  DeviceWriteResult,
} from '../shared/contract.ts'

interface Managed {
  readonly client: DeviceClient
  readonly session: DeviceSession
  readonly signature: string
  /** 已成功订阅的地址；重复 ensure 不再发无用 SUBSCRIBE。 */
  readonly subscribed: Set<string>
}

interface PendingSession {
  readonly signature: string
  readonly generation: number
  readonly promise: Promise<DeviceSession>
}

const DEFAULT_TIMEOUT_MS = 3_000

/** 读 `aborted` 走函数边界：`await` 期间信号可能变化，不能被 TS 的收窄固定成 false。 */
function abortRequested(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true
}
/** 并发改版/关闭时最多重试次数，防止极端竞态下死循环。 */
const MAX_ENSURE_ATTEMPTS = 3

export class DeviceClientRuntime {
  private readonly clients = new Map<string, DeviceClient>()
  private readonly managed = new Map<string, Managed>()
  /** 同一 id 正在建链的 promise：并发 ensure 共用一次 connect/subscribe。 */
  private readonly pending = new Map<string, PendingSession>()
  /** close() 递增，建链写入 managed 前校验，避免 close 返回后会话又被塞回。 */
  private readonly generations = new Map<string, number>()

  /** 必须显式注入具体协议客户端；通用包本身不依赖 MQTT / OPC UA。 */
  constructor(clients: readonly DeviceClient[] = []) {
    for (const client of clients) {
      for (const id of client.driverIds) this.clients.set(id.toLowerCase(), client)
    }
  }

  /** 分派用：这条连接是否归非 plc4x 运行时处理。 */
  supports(connection: DeviceConnectionLike): boolean {
    return this.clientOf(connection) !== undefined
  }

  /**
   * 该连接是否声明了原生结构化事件能力。
   *
   * 只看客户端声明，不建链：采集 worker 用它决定「该不该为这条装配启动事件任务」，
   * 不该让一条不支持的连接因为事件绑定而先建一次无用的会话。
   */
  supportsEvents(connection: DeviceConnectionLike): boolean {
    return this.clientOf(connection)?.supportsEvents === true
  }

  /** 某连接当前会话是否仍可用；没有会话或已断开时返回 false。 */
  isConnected(connection: DeviceConnectionLike): boolean {
    const id = connection.id ?? connection.name
    return this.managed.get(id)?.session.isConnected() ?? false
  }

  /**
   * 确保会话可用并订阅给定地址；返回会话供批量读。
   *
   * 同一个 id 的并发调用共享一次建链；连接参数变化或 close() 会让正在建链的
   * 会话作废后重建。地址集合不进 signature：读写指令只订阅单地址，不能把采集
   * 会话顶掉；改版时的订阅清理由调用方 close(id) 完成（见第 4 项装配改版）。
   */
  async ensure(connection: DeviceConnectionLike, addresses: readonly string[]): Promise<DeviceSession> {
    for (let attempt = 0; attempt < MAX_ENSURE_ATTEMPTS; attempt++) {
      const client = this.clientOf(connection)
      if (client === undefined) {
        throw new Error(`协议 ${connection.driverId || connection.protocolCode} 没有可用的设备客户端`)
      }
      const id = connection.id ?? connection.name
      const signature = this.signatureOf(connection)
      const pending = this.pending.get(id)

      if (pending !== undefined) {
        if (pending.signature === signature) {
          const session = await pending.promise
          const managed = this.managed.get(id)
          // 等待期间可能发生了 close/改版；会话已作废就重走一轮。
          if (
            managed?.session === session &&
            managed.signature === signature &&
            this.generationOf(id) === pending.generation
          ) {
            await this.subscribeMissing(managed, addresses)
            return session
          }
          continue
        }
        // 连接参数变化：等旧建链结束（无论成败），再按新参数重建。
        await pending.promise.catch(() => undefined)
        continue
      }

      const current = this.managed.get(id)
      if (
        current !== undefined &&
        (current.client !== client || current.signature !== signature || !current.session.isConnected())
      ) {
        await this.close(id)
        continue
      }
      if (current !== undefined) {
        await this.subscribeMissing(current, addresses)
        return current.session
      }

      const generation = this.generationOf(id)
      const timeoutMs = connection.timeoutMillis > 0 ? connection.timeoutMillis : DEFAULT_TIMEOUT_MS
      const creating = this.createSession(id, client, connection, timeoutMs, signature, generation, addresses)
      this.pending.set(id, { signature, generation, promise: creating })
      try {
        return await creating
      } finally {
        if (this.pending.get(id)?.promise === creating) this.pending.delete(id)
      }
    }
    throw new Error('设备会话并发变更过于频繁，请稍后重试')
  }

  async readMany(connection: DeviceConnectionLike, addresses: readonly string[]): Promise<readonly DeviceReading[]> {
    const session = await this.ensure(connection, addresses)
    return await session.read(addresses)
  }

  async read(connection: DeviceConnectionLike, address: string): Promise<DeviceReading> {
    const readings = await this.readMany(connection, [address])
    const first = readings[0]
    if (first === undefined) throw new Error('设备客户端读取没有返回样本')
    return first
  }

  async write(connection: DeviceConnectionLike, address: string, value: unknown): Promise<void> {
    const session = await this.ensure(connection, [address])
    await session.write(address, value)
  }

  /** 带回执的写入：不支持该能力的协议明确抛错，不退化成「发布成功即成功」。 */
  async writeAndWait(
    connection: DeviceConnectionLike,
    address: string,
    value: unknown,
    options: DeviceWriteAckOptions,
  ): Promise<DeviceWriteResult> {
    const session = await this.ensure(connection, [address])
    if (!supportsWriteAck(session)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持写入回执`)
    }
    return await session.writeAndWait(address, value, options)
  }

  /**
   * 服务端方法调用（OPC UA Call Service）。用 ensure 拿到的会话经 supportsInvoke
   * 守卫探测能力；不支持的协议明确抛错，绝不把「没执行」伪装成成功。
   */
  async invoke(connection: DeviceConnectionLike, request: DeviceInvocation): Promise<DeviceInvocationResult> {
    const session = await this.ensure(connection, [])
    if (!supportsInvoke(session)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持服务端方法调用`)
    }
    return await session.invoke(request)
  }

  /**
   * 结构化事件订阅；不支持的协议明确抛错，不退化成轮询或静默成功。
   *
   * 能力判断放在 `ensure()` **之前**：客户端没声明事件能力时不该先建一条没有
   * 用处的会话，否则采集 worker 的「不支持」分支会留下一个多余的连接。
   */
  async subscribeEvents(
    connection: DeviceConnectionLike,
    subscription: DeviceEventSubscription,
    onEvent: (event: DeviceEvent) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<() => Promise<void>> {
    if (!this.supportsEvents(connection)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持结构化事件订阅`)
    }
    if (abortRequested(signal)) return async () => undefined
    // 建链可能与取消同时发生：只检查 `ensure()` 前后两个点不够，内部
    // `connect()` 永不落定时调用方连句柄都拿不到。
    const pending = this.ensure(connection, [])
    if (signal !== undefined) {
      let onAbort = (): void => undefined
      const aborted = new Promise<{ readonly cancelled: true }>((resolve) => {
        onAbort = (): void => resolve({ cancelled: true })
        signal.addEventListener('abort', onAbort, { once: true })
      })
      let outcome: { readonly cancelled: true } | { readonly cancelled: false; readonly session: DeviceSession }
      try {
        outcome = await Promise.race([
          pending.then((session) => ({ cancelled: false as const, session })),
          aborted,
        ])
      } finally {
        signal.removeEventListener('abort', onAbort)
      }
      if (outcome.cancelled) {
        // 等 `ensure()` 落定后清掉可能刚建好的会话，避免取消之后还留着一条连接。
        void pending.then(
          (session) => session.close().catch(() => undefined),
          () => undefined,
        )
        return async () => undefined
      }
      if (!supportsEvents(outcome.session)) {
        throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持结构化事件订阅`)
      }
      return await outcome.session.subscribeEvents(subscription, onEvent, signal)
    }
    const session = await pending
    if (!supportsEvents(session)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持结构化事件订阅`)
    }
    return await session.subscribeEvents(subscription, onEvent)
  }

  /**
   * 该连接是否声明了原始帧流能力。与 `supportsEvents` 同样只看客户端声明、不建链：
   * 推送接入运行时按绑定表筛选，没有帧能力的协议不该先被建一次无用会话。
   */
  supportsFrames(connection: DeviceConnectionLike): boolean {
    return this.clientOf(connection)?.supportsFrames === true
  }

  /**
   * 订阅原始帧流；每一帧交给 `onFrame`。
   *
   * 返回 `cancel()` 与 `closed`：`cancel()` 停止消费并等待消费循环退出，
   * `closed` 在协议侧流自然结束（断线/会话关闭）时也落定。调用方**必须**用
   * `closed` 判断「连接真的断了」，否则会把「取消成功」误当成「订阅中断」而无谓重连。
   *
   * 能力判断在 `ensure()` **之前**，理由同 `subscribeEvents()`。取消只结束本次
   * 消费并释放它自己的队列，会话本身保留给同连接上的点位采集；会话的关闭由
   * 推送运行时在「不再被任何绑定使用」时显式 `close(id)`。
   */
  async subscribeFrames(
    connection: DeviceConnectionLike,
    topics: readonly string[],
    onFrame: (frame: DeviceFrame) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<DeviceFrameSubscription> {
    if (!this.supportsFrames(connection)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持原始帧订阅`)
    }
    const session = await this.ensure(connection, [])
    if (!supportsFrames(session)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持原始帧订阅`)
    }
    const controller = new AbortController()
    const abort = (): void => controller.abort()
    if (signal?.aborted === true) controller.abort()
    else signal?.addEventListener('abort', abort, { once: true })
    const iterator = session.frames(topics, controller.signal)[Symbol.asyncIterator]()
    let stopping = false
    const pump = (async () => {
      try {
        while (!stopping) {
          const next = await iterator.next()
          if (next.done === true) return
          // 单帧处理失败由调用方决定是否记录；这里不吞异常，异常会结束消费并交给
          // 调用方按退避重建。
          await onFrame(next.value)
        }
      } finally {
        stopping = true
        await iterator.return?.(undefined).catch(() => undefined)
        signal?.removeEventListener('abort', abort)
      }
    })()
    const closed = pump.then(
      () => ({ failed: false as const }),
      (error: unknown) => ({ failed: true as const, error }),
    )
    return {
      cancel: async () => {
        stopping = true
        controller.abort()
        await closed
      },
      closed,
    }
  }

  async close(id: string): Promise<void> {
    // 先提升代际：建链中的 promise 在写入 managed 前会校验并自我作废。
    this.generations.set(id, this.generationOf(id) + 1)
    const pending = this.pending.get(id)
    if (pending !== undefined) await pending.promise.catch(() => undefined)
    const current = this.managed.get(id)
    if (current === undefined) return
    this.managed.delete(id)
    await current.session.close().catch(() => undefined)
  }

  async dispose(): Promise<void> {
    const ids = new Set([...this.pending.keys(), ...this.managed.keys()])
    await Promise.all([...ids].map((id) => this.close(id)))
  }

  private clientOf(connection: DeviceConnectionLike): DeviceClient | undefined {
    for (const key of [connection.driverId, connection.protocolCode]) {
      const client = this.clients.get(key.trim().toLowerCase())
      if (client !== undefined) return client
    }
    return undefined
  }

  private generationOf(id: string): number {
    return this.generations.get(id) ?? 0
  }

  private signatureOf(connection: DeviceConnectionLike): string {
    return JSON.stringify([
      connection.driverId,
      connection.protocolCode,
      connection.connectionString,
      connection.timeoutMillis,
    ])
  }

  private async subscribeMissing(managed: Managed, addresses: readonly string[]): Promise<void> {
    const missing = addresses.filter((address) => !managed.subscribed.has(address))
    if (missing.length === 0) return
    await managed.session.subscribe(missing)
    for (const address of missing) managed.subscribed.add(address)
  }

  private async createSession(
    id: string,
    client: DeviceClient,
    connection: DeviceConnectionLike,
    timeoutMs: number,
    signature: string,
    generation: number,
    addresses: readonly string[],
  ): Promise<DeviceSession> {
    const session = client.createSession(connection, timeoutMs)
    try {
      await session.connect()
      // close() 可能发生在建链途中；此时不得把新会话交出去。
      if (this.generationOf(id) !== generation) {
        await session.close().catch(() => undefined)
        throw new Error(`设备会话 ${id} 在建立过程中已关闭`)
      }
      const managed: Managed = { client, session, signature, subscribed: new Set() }
      this.managed.set(id, managed)
      await this.subscribeMissing(managed, addresses)
      return session
    } catch (error) {
      const current = this.managed.get(id)
      if (current?.session === session) this.managed.delete(id)
      await session.close().catch(() => undefined)
      throw error
    }
  }
}
