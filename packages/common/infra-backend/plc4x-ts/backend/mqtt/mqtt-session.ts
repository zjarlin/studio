/**
 * MQTT 设备会话：翻译 Kotlin `protocol-mqtt/MessageDeviceSession.kt` 的读写语义。
 *
 * 差异（刻意不伪造能力）：调用方按轮询取最新值，不启动 Kotlin 那种 observe 流；
 * 写失败不做自动重发——Broker 确认只代表发布成功；点位配了 ackAddress 时走
 * writeAndWait，等设备上送新回执帧才报 OK，超时只落 TIMED_OUT 不重试。
 * 断线不自动重连（reconnectPeriod=0），由 DeviceClientRuntime 在下一轮 ensure 时重建，
 * 避免残留订阅在会话对象里假活。
 */
import { connect, type IClientOptions, type MqttClient } from 'mqtt'
import type {
  DeviceSession,
  DeviceReading,
  DeviceEvent,
  DeviceEventSource,
  DeviceEventSubscription,
  DeviceFrame,
  DeviceFrameSource,
  DeviceWriteAckOptions,
  DeviceWriteAcknowledged,
  DeviceWriteResult,
} from '../../shared/device/index.ts'
import type { DeviceEventSubscriptionHandle } from '../../shared/device/contract.ts'
import type { BrokerSettings } from '../../shared/mqtt/broker-settings.ts'
import { MessageInbox, FrameConsumer, readingOf, type DeviceFrameStream } from '../../shared/mqtt/message-inbox.ts'
import { parseTopicAddress, payloadOf } from '../../shared/mqtt/topic-address.ts'
import { validateMqttTopicFilter } from '../../shared/mqtt/event-data.ts'
import { subscribeMqttEvents } from './mqtt-event-subscription.ts'
import { Qos1DuplicateFilter } from './mqtt-qos1-duplicate-filter.ts'

const MAX_PAYLOAD_BYTES = 1_048_576
/** 取消时等待协议清理的上限；只释放调用方，迟到的回调仍由后续清理吞掉。 */
const DEFAULT_CANCEL_SETTLE_MILLIS = 1_000

/** MQTT 协议操作自身超时；与连接超时共用同一现场配置，不新增无人维护的参数。 */
class MqttOperationTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MqttOperationTimeoutError'
  }
}

/** 可替换的连接函数；生产用 `mqtt.connect`，测试用它注入可控客户端。 */
export type MqttSessionConnector = (broker: string, options: IClientOptions) => MqttClient

export class MqttSession implements DeviceSession, DeviceWriteAcknowledged, DeviceFrameSource, DeviceEventSource {
  private readonly inbox = new MessageInbox()
  private readonly qos1Duplicates = new Qos1DuplicateFilter()
  private readonly subscribed = new Set<string>()
  /** 写操作串行化：同一会话的回执不会串到另一条写指令上。 */
  private writeQueue: Promise<void> = Promise.resolve()
  private client: MqttClient | undefined
  private connecting: Promise<void> | undefined
  private closed = false

  constructor(
    private readonly settings: BrokerSettings,
    private readonly connector: MqttSessionConnector = connect,
    private readonly cancelSettleMillis: number = DEFAULT_CANCEL_SETTLE_MILLIS,
  ) {}

  async connect(): Promise<void> {
    if (this.closed) throw new Error('MQTT 会话已关闭')
    // 协议握手或发布超时后已经判定会话不可用；同一对象不能假装还能继续写。
    // 设备运行时看到 `isConnected() === false` 会关闭并重建，而不是复用坏连接。
    if (this.inbox.error !== undefined) throw this.inbox.error
    if (this.client?.connected === true) return
    if (this.connecting !== undefined) return await this.connecting
    const attempt = this.open().then(
      () => { this.connecting = undefined },
      (error: unknown) => { this.connecting = undefined; throw error },
    )
    this.connecting = attempt
    return await attempt
  }

  async subscribe(addresses: readonly string[]): Promise<void> {
    const topics = [...new Set(addresses.map((address) => parseTopicAddress(address).topic))]
    await this.subscribeTopics(topics)
  }

  async read(addresses: readonly string[]): Promise<readonly DeviceReading[]> {
    const failure = this.inbox.error
    if (failure !== undefined) throw failure
    return addresses.map((raw) => {
      const address = parseTopicAddress(raw)
      return readingOf(address, this.inbox.frame(address.topic), this.settings.maxAgeMillis)
    })
  }

  async write(address: string, value: unknown): Promise<void> {
    await this.serialize(() => this.publish(address, value))
  }

  /** 先订阅回执主题再发布，只认发布时刻之后到达的非 retained 报文。 */
  async writeAndWait(
    address: string,
    value: unknown,
    options: DeviceWriteAckOptions,
  ): Promise<DeviceWriteResult> {
    return await this.serialize(async () => {
      if (this.closed) throw new Error('MQTT 会话已关闭')
      const ackTopic = parseTopicAddress(options.ackAddress).topic
      await this.subscribe([options.ackAddress])
      const position = this.inbox.position(ackTopic)
      const timeoutMs = options.timeoutMs ?? this.settings.ackTimeoutMs
      await this.publish(address, value)
      // `0` 的契约是“发布成功即 OK”，不能因为 inbox 中没有下一帧就判超时。
      if (timeoutMs === 0) return { quality: 'OK' }
      const frame = await this.inbox.waitFor(position, timeoutMs)
      if (frame === undefined) {
        return { quality: 'TIMED_OUT', error: this.closed ? '会话已关闭' : '等待设备回执超时' }
      }
      return { quality: 'OK' }
    })
  }

  /**
   * 原始帧流：每个调用者一条独立的有界队列。
   *
   * 主题允许 `+` / `#`，所以**不能**走 `parseTopicAddress()`（那是点位地址，
   * 明确拒绝通配符）。订阅复用同一份 `subscribed` 记录：取消一个消费者只移除
   * 它自己的队列，不退订主题 —— 同连接上可能还有点位采集在等这些主题的最新帧。
   * 会话关闭或断线时由 `MessageInbox.fail()` 统一中断全部消费者。
   */
  frames(topics: readonly string[], signal?: AbortSignal): DeviceFrameStream {
    const normalized = normalizeTopics(topics)
    const inbox = this.inbox
    // 同一连接可能同时承载点位采集、写回执与多条事件绑定；消费者必须只收自己
    // 订阅的主题，否则别的主题的 JSON 会被当成事件或遥测数据。
    const consumer = inbox.listen(normalized, { admitted: false })
    // 队列积压只打断这个消费者，但它已经不再收帧；把积压提升为会话失效，让
    // `DeviceClientRuntime` 的健康检查重建整条连接，而不是留下一条静默停摆的订阅。
    consumer.onOverflow((error) => {
      if (this.inbox.error === undefined) this.inbox.fail(error)
    })
    let started = false
    let closed = false
    const close = (): void => {
      if (closed) return
      closed = true
      inbox.remove(consumer)
    }
    let readyResolve!: () => void
    let readyReject!: (error: unknown) => void
    const ready = new Promise<void>((resolve, reject) => {
      readyResolve = resolve
      readyReject = reject
    })
    // 没有消费者等待 `ready` 时，建订失败不能被当成未处理的 rejection。
    ready.catch(() => undefined)
    const session = this
    const iterable: DeviceFrameStream = {
      ready,
      async *[Symbol.asyncIterator](): AsyncGenerator<DeviceFrame, void, unknown> {
        if (started) throw new Error('MQTT 原始帧流不能被重复消费')
        started = true
        const onAbort = (): void => {
          if (!closed) readyReject(abortError())
          close()
        }
        signal?.addEventListener('abort', onAbort, { once: true })
        try {
          // 握手成功之前到达的帧不能交付：`subscribeEvents()` 必须在建订成功后才
          // 返回，回调也不能早于那个时刻。先开闸再建订会让握手期报文漏出去，
          // 所以顺序固定为「建订 → 开闸 → ready」。
          await session.subscribeTopics(normalized, signal)
          if (closed || signal?.aborted === true) return
          consumer.admit()
          readyResolve()
          while (!closed) {
            const currentSignal = signal
            if (currentSignal?.aborted === true) return
            const frame = await consumer.next(currentSignal)
            yield {
              channel: frame.topic,
              payload: frame.payload,
              attributes: {
                receivedAt: String(frame.receivedAt),
                retained: String(frame.retained),
              },
            }
          }
        } catch (error) {
          readyReject(error)
          if (closed || signal?.aborted === true || (error as { name?: string }).name === 'AbortError') return
          throw error
        } finally {
          signal?.removeEventListener('abort', onAbort)
          close()
        }
      },
    }
    return iterable
  }

  /**
   * 结构化事件订阅：主题上的 JSON 报文按 `fields` 投影成 `DeviceEvent.data`。
   *
   * 复用 `frames()` 的独立消费者队列，所以取消一条事件订阅不会退订主题，也不会
   * 影响同会话的点位采集或推送接入。保留消息与坏报文在事件层丢弃；接收时间不冒充
   * `sourceTimeMillis`，缺失时落库保持 NULL。
   */
  async subscribeEvents(
    subscription: DeviceEventSubscription,
    onEvent: (event: DeviceEvent) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<DeviceEventSubscriptionHandle> {
    return await subscribeMqttEvents(this, subscription, onEvent, signal === undefined ? {} : { signal })
  }

  /** 原始报文主题的订阅：允许通配符，其它校验与点位订阅一致。 */
  private async subscribeTopics(topics: readonly string[], signal?: AbortSignal): Promise<void> {
    await this.connect()
    if (signal?.aborted === true || this.closed) throw abortError()
    const client = this.client
    if (client === undefined) throw new Error('MQTT 客户端未就绪')
    const missing = topics.filter((topic) => !this.subscribed.has(topic))
    if (missing.length === 0) return
    await this.awaitSubscribe(client, missing, signal)
  }

  /**
   * 等 Broker 的 SUBACK。取消与关闭都只释放调用方；迟到的回调必须忽略，
   * 不能在取消之后把主题重新标成已订阅或打开消费者闸门。
   */
  private async awaitSubscribe(
    client: MqttClient,
    topics: readonly string[],
    signal?: AbortSignal,
  ): Promise<void> {
    if (signal?.aborted === true || this.closed) throw abortError()
    let settled = false
    const pending = new Promise<void>((resolve, reject) => {
      client.subscribe([...topics], { qos: this.settings.qos }, (error, granted) => {
        // 超时或取消后迟到的 SUBACK 没有调用方，也不能把主题重新标成已订阅。
        if (settled) return
        if (error !== null && error !== undefined) {
          settled = true
          reject(error)
          return
        }
        if (granted?.some((item) => item.qos === 128) === true) {
          settled = true
          reject(new Error('Broker 拒绝订阅主题'))
          return
        }
        if (this.closed) {
          settled = true
          reject(new Error('MQTT 会话已关闭'))
          return
        }
        settled = true
        for (const topic of topics) this.subscribed.add(topic)
        resolve()
      })
    })
    const timeoutMs = this.settings.connectTimeoutMs
    const bounded = withTimeout(
      pending,
      timeoutMs,
      new MqttOperationTimeoutError(`MQTT 订阅确认超时（${timeoutMs}ms）`),
    )
    try {
      await (signal === undefined ? bounded : untilAborted(bounded, signal))
    } catch (error) {
      settled = true
      // 取消只结束当前订阅；Broker 超时则必须让整条会话失效，否则采集循环会一直
      // 把 `connected=true` 当成健康状态，实际却再也收不到任何主题。
      if (error instanceof MqttOperationTimeoutError && !this.closed) this.inbox.fail(error)
      throw error
    }
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(work, work)
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private async publish(address: string, value: unknown): Promise<void> {
    await this.connect()
    const client = this.client
    if (client === undefined) throw new Error('MQTT 客户端未就绪')
    const target = parseTopicAddress(address)
    // `mqtt` 的 `publish` 收 `string | Buffer`，而 `payloadOf` 刻意返回 `Uint8Array`
    // （浏览器侧也要能用，`shared/topic-address.ts` 不 import `node:buffer`）。
    // 两者在运行期是同一块字节，包一层 `Buffer.from` 让类型对上，不做拷贝语义变更之外的事
    // —— `Buffer.from(Uint8Array)` 只是视图包装，没有额外复制成本。
    const payload = Buffer.from(payloadOf(value, target))
    let settled = false
    const pending = new Promise<void>((resolve, reject) => {
      client.publish(target.topic, payload, { qos: this.settings.qos, retain: false }, (error) => {
        // 超时后的迟到 PUBACK 只能被忽略；否则调用方已经拿到失败，队列却像成功一样继续。
        if (settled) return
        settled = true
        if (error !== null && error !== undefined) reject(error)
        else resolve()
      })
    })
    const timeoutMs = this.settings.connectTimeoutMs
    try {
      await withTimeout(
        pending,
        timeoutMs,
        new MqttOperationTimeoutError(`MQTT 发布确认超时（${timeoutMs}ms）`),
      )
    } catch (error) {
      settled = true
      // 同一条 TCP 上健康标志仍可能是 true；必须把缺回执提升为会话失效，运行时
      // 才能在下一轮关闭旧会话并重建，而不是让后续写永久排在坏连接后面。
      if (error instanceof MqttOperationTimeoutError && !this.closed) this.inbox.fail(error)
      throw error
    }
  }

  isConnected(): boolean {
    return this.closed === false && this.client?.connected === true && this.inbox.error === undefined
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    const client = this.client
    this.client = undefined
    this.inbox.clear()
    if (client === undefined) return
    await waitAtMost(new Promise<void>((resolve) => {
      client.end(true, () => resolve())
    }), this.cancelSettleMillis)
  }

  private async open(): Promise<void> {
    const settings = this.settings
    const client = this.connector(settings.broker, {
      clientId: settings.clientId,
      protocolVersion: settings.protocolVersion,
      clean: true,
      reconnectPeriod: 0,
      connectTimeout: settings.connectTimeoutMs,
      keepalive: settings.keepAliveSeconds,
      ...(settings.username === undefined ? {} : { username: settings.username }),
      ...(settings.password === undefined ? {} : { password: settings.password }),
    })
    this.client = client
    client.on('message', (topic, payload, packet) => {
      if (payload.byteLength > MAX_PAYLOAD_BYTES) {
        this.inbox.fail(new Error('MQTT 报文超过 1 MiB'))
        return
      }
      // QoS 1 的 DUP 是 Broker 在同一会话内的重传信号；先过滤再进 latest，
      // 避免同一条现场事件同时污染遥测读取与结构化事件订阅。
      if (!this.qos1Duplicates.accept(topic, payload, packet)) return
      this.inbox.accept({
        topic,
        payload: new Uint8Array(payload),
        receivedAt: Date.now(),
        retained: packet.retain === true,
      })
    })
    client.on('error', (error) => this.inbox.fail(error))
    client.on('close', () => {
      if (this.closed === false) this.inbox.fail(new Error('MQTT 连接已断开'))
    })
    await new Promise<void>((resolve, reject) => {
      const onConnect = (): void => {
        cleanup()
        resolve()
      }
      const onError = (error: Error): void => {
        cleanup()
        reject(error)
      }
      const cleanup = (): void => {
        client.off('connect', onConnect)
        client.off('error', onError)
      }
      client.once('connect', onConnect)
      client.once('error', onError)
    })
  }
}

/** 原始帧主题校验：与事件订阅共用同一套 MQTT 过滤器语法，再去重保序。 */
function normalizeTopics(topics: readonly string[]): readonly string[] {
  if (topics.length === 0) throw new Error('MQTT 订阅主题不能为空')
  const normalized: string[] = []
  for (const raw of topics) {
    const topic = validateMqttTopicFilter(raw, 'MQTT 订阅主题')
    if (!normalized.includes(topic)) normalized.push(topic)
  }
  return normalized
}

/** 订阅取消不是错误：调用方按生命周期结束处理。 */
function abortError(): Error {
  const error = new Error('MQTT 订阅已取消')
  error.name = 'AbortError'
  return error
}

/** 给 Broker 回调设置硬上界；超时后底层迟到回调仍由调用点的 settled 标志忽略。 */
function withTimeout<T>(pending: Promise<T>, millis: number, timeoutError: Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(timeoutError), millis)
    if (typeof timer === 'object' && timer !== null) (timer as { unref?: () => void }).unref?.()
  })
  return Promise.race([pending, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

/** 与协议 Promise 竞速；超时只释放调用方，底层清理仍可在后台完成。 */
function waitAtMost<T>(pending: Promise<T>, millis: number): Promise<T | undefined> {
  if (!Number.isFinite(millis) || millis <= 0) return Promise.resolve(undefined)
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), millis)
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) timer.unref()
  })
  return Promise.race([pending, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

function untilAborted<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    pending.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}
