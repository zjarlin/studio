/**
 * 设备客户端会话表（所有协议共用）。
 *
 * 采集模块唯一会话表：`ClientRuntime.open()` 把订阅型客户端（MQTT / OPC UA /
 * IEC104）与 plc4x-ts 一问一答驱动的适配客户端都注册进来；业务侧只通过
 * `ClientRuntime` 门面访问。按连接 id 管会话；连接串/驱动变化时先关旧会话，
 * 避免改了 broker/endpoint 还往老地址发。会话断开不自愈——下一轮 ensure 检测到
 * `isConnected() === false` 才重建，写操作从不重放。
 *
 * 本运行时不认识任何具体协议：调用方在构造/注册时注入 DeviceClient 列表，按
 * driverId / protocolCode 分派。连接信息只认 DeviceConnectionLike，装配契约是
 * 它的超集，业务包可以直接传入，但本包不反向依赖业务包。
 *
 * 端点/安全策略的精确匹配属于协议语义（例如 OPC UA 不得因找不到端点就降级
 * 到 None），由各协议的 DeviceSession.connect() 自己保证，本运行时不介入。
 */
import {
  supportsAddressScan,
  supportsEventTypeBrowse,
  supportsEvents,
  supportsFrames,
  supportsInvoke,
  supportsWriteAck,
} from '../../shared/device/contract.ts'
import type { DeviceEventSubscriptionHandle } from '../../shared/device/contract.ts'
import type {
  DeviceAddressScanOptions,
  DeviceAddressScanResult,
  DeviceClient,
  DeviceConnectionLike,
  DeviceEvent,
  DeviceEventSubscription,
  DeviceEventTypeBrowseOptions,
  DeviceEventTypeNode,
  DeviceFrame,
  DeviceFrameSubscription,
  DeviceInvocation,
  DeviceInvocationResult,
  DeviceReading,
  DeviceSession,
  DeviceWriteAckOptions,
  DeviceWriteResult,
} from '../../shared/device/contract.ts'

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
  /** 这次建链对应的会话；`close()` 直接关它，让挂起的 `connect()` 尽快落定。 */
  readonly session: DeviceSession
}

const DEFAULT_TIMEOUT_MS = 3_000
/** 停机时给协议关闭钩子的上限；超过后只放弃等待，不改变会话已失效的状态。 */
const DEFAULT_CLOSE_TIMEOUT_MS = 1_000

/** 读 `aborted` 走函数边界：`await` 期间信号可能变化，不能被 TS 的收窄固定成 false。 */
function abortRequested(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true
}
/** 并发改版/关闭时最多重试次数，防止极端竞态下死循环。 */
const MAX_ENSURE_ATTEMPTS = 3

/** 有限等待；超时只释放调用方，底层 Promise 仍继续完成后台清理。 */
function waitAtMost<T>(pending: Promise<T>, millis: number): Promise<void> {
  if (!Number.isFinite(millis) || millis <= 0) return Promise.resolve()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, millis)
    if (typeof timer === 'object' && timer !== null) (timer as { unref?: () => void }).unref?.()
  })
  return Promise.race([pending.then(() => undefined), timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

/** 事件订阅在「建链阶段就被取消」时的空句柄：没有留下监控项或消费者。 */
function idleEventSubscription(): DeviceEventSubscriptionHandle {
  return {
    cancel: async () => undefined,
    closed: Promise.resolve(),
  }
}

/** 帧订阅在「建链阶段就被取消」时的空句柄：消费循环从未启动，`closed` 已正常落定。 */
function idleFrameSubscription(): DeviceFrameSubscription {
  return {
    cancel: async () => undefined,
    closed: Promise.resolve({ failed: false as const }),
  }
}

export class DeviceClientRuntime {
  private readonly clients = new Map<string, DeviceClient>()
  private readonly managed = new Map<string, Managed>()
  /** 同一 id 正在建链的 promise：并发 ensure 共用一次 connect/subscribe。 */
  private readonly pending = new Map<string, PendingSession>()
  /** close() 递增，建链写入 managed 前校验，避免 close 返回后会话又被塞回。 */
  private readonly generations = new Map<string, number>()

  /** 必须显式注入具体协议客户端；通用包本身不依赖 MQTT / OPC UA。 */
  constructor(
    clients: readonly DeviceClient[] = [],
    private readonly cancelSettleTimeoutMs = DEFAULT_CLOSE_TIMEOUT_MS,
  ) {
    for (const client of clients) {
      for (const id of client.driverIds) this.clients.set(id.toLowerCase(), client)
    }
  }

  /** 注册一个协议客户端；同名（大小写不敏感）后注册者生效，返回摘除函数。 */
  register(client: DeviceClient): () => void {
    const keys = client.driverIds.map((id) => id.toLowerCase())
    for (const key of keys) this.clients.set(key, client)
    return () => this.unregister(client)
  }

  /** 摘除一个协议客户端，只删仍指向它的键。 */
  unregister(client: DeviceClient): void {
    for (const [key, registered] of this.clients) {
      if (registered === client) this.clients.delete(key)
    }
  }

  /** 当前仍登记的连接 id（建链与已建好会话的都算）。 */
  list(): string[] {
    return [...new Set([...this.managed.keys(), ...this.pending.keys()])].sort()
  }

  /** 分派用：这条连接是否归运行时处理。 */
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

  /** 该连接是否声明了事件类型浏览能力；同样不建链。 */
  supportsEventTypeBrowse(connection: DeviceConnectionLike): boolean {
    return this.clientOf(connection)?.supportsEventTypeBrowse === true
  }

  /** 该连接是否声明了地址扫描能力；同样不建链。 */
  supportsAddressScan(connection: DeviceConnectionLike): boolean {
    return this.clientOf(connection)?.supportsAddressScan === true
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
            if (!this.stillManaged(id, managed, signature, pending.generation)) {
              throw new Error(`设备会话 ${id} 在订阅过程中已关闭`)
            }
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
        const generation = this.generationOf(id)
        await this.subscribeMissing(current, addresses)
        // 订阅等待期间也可能被 close/改版：不得把已关闭会话交给调用方，
        // 也不能在显式 close 之后又偷偷建一条新连接。
        if (!this.stillManaged(id, current, signature, generation)) {
          throw new Error(`设备会话 ${id} 在订阅过程中已关闭`)
        }
        return current.session
      }

      const generation = this.generationOf(id)
      const timeoutMs = connection.timeoutMillis > 0 ? connection.timeoutMillis : DEFAULT_TIMEOUT_MS
      const session = client.createSession(connection, timeoutMs)
      const creating = this.createSession(id, client, session, signature, generation, addresses)
      this.pending.set(id, { signature, generation, promise: creating, session })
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
  ): Promise<DeviceEventSubscriptionHandle> {
    if (!this.supportsEvents(connection)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持结构化事件订阅`)
    }
    if (abortRequested(signal)) return idleEventSubscription()
    // 建链可能与取消同时发生：只检查 `ensure()` 前后两个点不够，内部
    // `connect()` 永不落定时调用方连句柄都拿不到。取消只放弃本次事件订阅，
    // 不关闭共享会话：同一条连接上的点位采集可能正需要它。
    const pending = this.ensure(connection, [])
    const session = await this.awaitOrCancel(pending, signal)
    if (session === undefined) {
      // 迟到的建链仍可能失败；吞掉它，避免无人消费的 rejection。
      void pending.catch(() => undefined)
      return idleEventSubscription()
    }
    if (!supportsEvents(session)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持结构化事件订阅`)
    }
    // 建链成功后、建订启动前再核对一次：`abort` 可能恰好发生在竞速落定与这里之间。
    if (abortRequested(signal)) return idleEventSubscription()
    // 协议层建订（如 OPC UA `CreateMonitoredItems`）可能自己忽略外部 signal 并挂起。
    // 把这段也纳入竞速：调用方取消后立即拿到句柄；迟到的订阅一旦成功就立刻终止，
    // 失败则吞掉，避免留下一条没人消费的监控项。
    const subscribing = session.subscribeEvents(subscription, onEvent, signal)
    if (signal === undefined) return await subscribing
    const handle = await this.awaitOrCancel(subscribing, signal)
    if (handle === undefined) {
      void subscribing.then(
        (late) => late.cancel().catch(() => undefined),
        () => undefined,
      )
      return idleEventSubscription()
    }
    // 竞速胜出但建订落定前信号已取消：句柄已经拿到，直接终止本次订阅。
    if (abortRequested(signal)) {
      await handle.cancel()
      return idleEventSubscription()
    }
    return handle
  }

  /**
   * 浏览协议原生事件类型。只读操作，可与采集共用会话。
   *
   * 能力在 `ensure()` 之前判断，原因同事件订阅：不支持的协议不应因为一次
   * 浏览请求而先建一条无用连接。
   */
  async browseEventTypes(
    connection: DeviceConnectionLike,
    options: DeviceEventTypeBrowseOptions = {},
  ): Promise<DeviceEventTypeNode> {
    if (!this.supportsEventTypeBrowse(connection)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持浏览事件类型`)
    }
    const session = await this.ensure(connection, [])
    if (!supportsEventTypeBrowse(session)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持浏览事件类型`)
    }
    return await session.browseEventTypes(options)
  }

  /**
   * 地址扫描。能力判断放在 `ensure()` 之前，理由同事件类型浏览：
   * 不支持的协议不应因为一次扫描请求而先建一条无用会话。
   */
  async scanAddresses(
    connection: DeviceConnectionLike,
    options: DeviceAddressScanOptions = {},
  ): Promise<DeviceAddressScanResult> {
    if (!this.supportsAddressScan(connection)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持地址扫描`)
    }
    const session = await this.ensure(connection, [])
    if (!supportsAddressScan(session)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持地址扫描`)
    }
    return await session.scanAddresses(options)
  }

  /**
   * 让任意 promise 与取消信号竞速；取消时返回 `undefined`，否则返回原结果。
   *
   * 只负责「调用方等不等」，不会取消底层 promise。建订/建链的迟到清理由调用方
   * 根据值的类型决定，避免在这里误关共享资源。
   */
  private async awaitOrCancel<T>(pending: Promise<T>, signal: AbortSignal | undefined): Promise<T | undefined> {
    if (signal === undefined) return await pending
    if (abortRequested(signal)) return undefined
    let onAbort = (): void => undefined
    const aborted = new Promise<{ readonly cancelled: true }>((resolve) => {
      onAbort = (): void => resolve({ cancelled: true })
      signal.addEventListener('abort', onAbort, { once: true })
    })
    try {
      const outcome = await Promise.race([
        pending.then((value) => ({ cancelled: false as const, value })),
        aborted,
      ])
      if (outcome.cancelled === false) return outcome.value
      return undefined
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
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
    if (abortRequested(signal)) return idleFrameSubscription()
    // 建链可能与取消同时发生：只检查 `ensure()` 前后两个点不够，内部
    // `connect()` 永不落定时调用方连句柄都拿不到。这与 `subscribeEvents()`
    // 同一条取消语义：建链阶段被取消后立即返回，迟到会话不启动消费，也不被
    // 本次取消关闭（同连接上的采集任务可能正需要它）。
    const pending = this.ensure(connection, [])
    let session: DeviceSession
    if (signal !== undefined) {
      let onAbort = (): void => undefined
      const aborted = new Promise<{ readonly cancelled: true }>((resolve) => {
        onAbort = (): void => resolve({ cancelled: true })
        signal.addEventListener('abort', onAbort, { once: true })
      })
      let outcome: { readonly cancelled: true } | { readonly cancelled: false; readonly session: DeviceSession }
      try {
        outcome = await Promise.race([
          pending.then((value) => ({ cancelled: false as const, session: value })),
          aborted,
        ])
      } finally {
        signal.removeEventListener('abort', onAbort)
      }
      if (outcome.cancelled === true) {
        // 不关闭可能刚建好的会话：它可能正被同连接上的点位采集使用。取消只放弃
        // 本次帧消费；会话的关闭由「不再被任何任务使用」的所有者显式 `close(id)`。
        void pending.catch(() => undefined)
        return idleFrameSubscription()
      }
      session = outcome.session
    } else {
      session = await pending
    }
    if (!supportsFrames(session)) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 不支持原始帧订阅`)
    }
    // 建链完成后、消费启动前再次核对：`abort` 可能恰好发生在竞速落定与这里之间。
    if (abortRequested(signal)) return idleFrameSubscription()
    const controller = new AbortController()
    // 外部 abort 必须在同一同步栈里先置停止位。只 abort controller 时，已经
    // 落定但尚未恢复的 iterator.next() 仍可能抢先执行下一行，把取消后的一帧交给
    // 调用方。cancel() 与外部信号最终走同一套清理。
    let stopping = false
    const abort = (): void => {
      stopping = true
      controller.abort()
    }
    if (signal?.aborted === true) abort()
    else signal?.addEventListener('abort', abort, { once: true })
    const iterator = session.frames(topics, controller.signal)[Symbol.asyncIterator]()
    let onAbort!: () => void
    const cancelled = new Promise<{ readonly cancelled: true }>((resolve) => {
      onAbort = (): void => resolve({ cancelled: true })
      controller.signal.addEventListener('abort', onAbort, { once: true })
    })
    const nextFrame = async (): Promise<IteratorResult<DeviceFrame, void>> => {
      const outcome = await Promise.race([
        iterator.next().then((value) => ({ cancelled: false as const, value })),
        cancelled,
      ])
      if (outcome.cancelled) return { done: true, value: undefined }
      return outcome.value
    }
    const pump = (async () => {
      try {
        while (!stopping) {
          const next = await nextFrame()
          if (next.done === true) return
          // 取消与帧到达竞速：abort 胜出后，迟到的帧不能再交给调用方。
          if (stopping) return
          // 单帧处理失败由调用方决定是否记录；这里不吞异常，异常会结束消费并交给
          // 调用方按退避重建。
          await onFrame(next.value)
        }
      } finally {
        stopping = true
        // 生成器的 return() 可能等它内部的建订回调；取消不能让这个等待无限延长。
        // 超时后底层生成器仍会由协议清理收尾，这里只释放调用方。
        await waitAtMost(
          Promise.resolve(iterator.return?.(undefined)).then(() => undefined, () => undefined),
          this.cancelSettleTimeoutMs,
        )
        controller.signal.removeEventListener('abort', onAbort)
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
        // 消费循环若仍在协议清理里，只释放调用方；迟到帧已由停止标记屏蔽。
        await waitAtMost(closed, this.cancelSettleTimeoutMs)
      },
      closed,
    }
  }

  /**
   * 关闭某连接；会话状态同步摘除，协议关闭在后台收尾。
   *
   * 真实协议的 `close()` 也可能挂住（MQTT 等 TCP 的 `client.end` 回调、OPC UA
   * 关闭 secure channel / 断开客户端）。停机与改配置不能被这些钩子无限拖住：
   * 状态先移除，`isConnected()` 立即为 false，迟到的建链按代际自我作废；协议
   * 关闭只负责释放网络资源，失败与超时都不再阻塞调用方。
   *
   * 在途建链必须同时从 `pending` 摘除。只关会话不够：`connect()` 若永不落定，
   * 旧 promise 会一直留在表里，同 id 的下一次 `ensure()` 仍去 `await` 它，停机
   * 刚修好的路径又被原样挂住。摘除后旧的 `ensure()` 由代际校验拒绝，新的
   * `ensure()` 直接建新会话。
   */
  async close(id: string): Promise<void> {
    // 先提升代际：建链中的 promise 在写入 managed 前会校验并自我作废。
    this.generations.set(id, this.generationOf(id) + 1)
    const pending = this.pending.get(id)
    const current = this.managed.get(id)
    // 建链可能刚好成功、pending 尚未清理：同一会话可能同时在两处登记。
    if (current !== undefined) this.managed.delete(id)
    // `ensure()` 的 finally 只在 promise 仍是表里那一项时才删；这里先摘掉，
    // 迟到的旧建链就不会再覆盖新一轮的状态。
    if (pending !== undefined && this.pending.get(id) === pending) this.pending.delete(id)
    const session = pending?.session ?? current?.session
    if (session === undefined) return
    this.detachSession(id, session)
  }

  /**
   * 协议会话关闭的兜底：调用即返回，超时只记一次警告。
   *
   * 关闭的最终状态由会话自己维护；这里不把失败往上抛，调用方已经明确在停机或
   * 改配置，不能让一次清理失败挡住后续任务。警告带上连接 id 与实际等待时长，
   * 便于区分偶发停机与同一连接反复重建。
   */
  private detachSession(id: string, session: DeviceSession): void {
    const startedAt = Date.now()
    // 用 async 包一层：协议 `close()` 同步抛错时也只变成被吞掉的 rejection，
    // 不会从 `close(id)` 漏给调用方。
    const closing = (async () => {
      try {
        await session.close()
      } catch {
        // 停机清理失败不改变「会话已从运行时摘除」这个事实。
      }
    })()
    const timer = setTimeout(() => {
      console.warn(
        `[device-client] 协议会话关闭超时，继续释放运行时（连接 ${id}，已等待 ${Date.now() - startedAt}ms）`,
      )
    }, DEFAULT_CLOSE_TIMEOUT_MS)
    // 不要因为兜底计时器让进程多活一个超时窗口。
    if (typeof timer === 'object' && timer !== null) (timer as { unref?: () => void }).unref?.()
    void closing.finally(() => clearTimeout(timer))
  }

  async dispose(): Promise<void> {
    const ids = new Set([...this.pending.keys(), ...this.managed.keys()])
    // `close(id)` 会等在途建链的 finally；协议实现若忽略取消并永久挂起，
    // `dispose()` 仍不能跟着挂住停机。超时只释放调用方，后台清理继续。
    await waitAtMost(
      Promise.all([...ids].map((id) => this.close(id))).then(() => undefined),
      this.cancelSettleTimeoutMs,
    )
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

  /** 会话仍是这次 ensure 登记的那一份、签名与代际都未变，才可交给调用方。 */
  private stillManaged(id: string, managed: Managed, signature: string, generation: number): boolean {
    return this.managed.get(id) === managed
      && managed.signature === signature
      && this.generationOf(id) === generation
      && managed.session.isConnected()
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
    session: DeviceSession,
    signature: string,
    generation: number,
    addresses: readonly string[],
  ): Promise<DeviceSession> {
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
      // 建链完成后的订阅阶段同样可能被 close()：会话已关闭时不能返回。
      if (!this.stillManaged(id, managed, signature, generation)) {
        throw new Error(`设备会话 ${id} 在订阅过程中已关闭`)
      }
      return session
    } catch (error) {
      const current = this.managed.get(id)
      if (current?.session === session) this.managed.delete(id)
      await session.close().catch(() => undefined)
      throw error
    }
  }
}
