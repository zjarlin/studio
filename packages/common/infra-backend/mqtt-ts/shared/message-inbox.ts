/**
 * 每连接一份的有界报文 inbox：既保留每个主题最新一帧供点位读取，也向每个
 * `listen()` 出来的消费者分发新帧。
 *
 * 两条路径的质量语义不同，不能混用：
 * - 点位读取只看 `latest`，从没收到 → NO_DATA；retained → RETAINED（时间未知，
 *   不算有效值）；超过 max-age → STALE；JSON 解析/缺字段 → INVALID_VALUE；否则 OK。
 * - 原始帧流只投递**注册消费者之后**到达的帧，retained 照常投递（由入站服务自己
 *   决定语义），每个消费者各有一条容量 1024 的队列；队列满就只中断该消费者，
 *   不静默丢帧。单个报文超过 1 MiB 或连接断开时 `fail()` 会中断全部消费者，
 *   让运行时重建会话。
 */
import type { DeviceFrame, DeviceReading } from '@zjarlin/device-client-ts/shared'
import { valueAt, type TopicAddress } from './topic-address.ts'

/**
 * 原始帧流句柄：除可迭代的帧之外，还暴露「协议订阅是否建立完成」。
 *
 * 事件订阅必须先知道 SUBSCRIBE 是否被 Broker 接受，才能决定 `subscribeEvents()`
 * 是成功返回还是拒绝。首帧不能承担这个信号：空闲主题可能很久没有报文。
 * 帧流实现应在 `subscribeTopics()` 成功后 resolve，在任何建订失败时 reject。
 */
export interface DeviceFrameStream extends AsyncIterable<DeviceFrame> {
  readonly ready: Promise<void>
}

export interface MessageFrame {
  readonly topic: string
  readonly payload: Uint8Array
  readonly receivedAt: number
  readonly retained: boolean
}

/** 每个帧消费者的有界队列容量，与 Kotlin `MessageInbox` 的 Channel 容量一致。 */
export const FRAME_QUEUE_CAPACITY = 1024

/**
 * 一个原始帧消费者自己的队列。
 *
 * 队列满时**只**中断这个消费者：同连接上的点位采集和其它消费者必须继续工作。
 * `next()` 可被 `AbortSignal` 打断，取消时由调用方负责把它从 inbox 移除。
 */
export class FrameConsumer {
  private readonly buffered: MessageFrame[] = []
  private readonly filters: readonly string[]
  private pending:
    | { readonly resolve: (frame: MessageFrame) => void; readonly reject: (error: unknown) => void }
    | undefined
  private failure: Error | undefined
  private closed = false
  private admitting: boolean
  private overflowListener: ((error: Error) => void) | undefined

  /**
   * `filters` 是 MQTT 主题过滤器，只投递匹配的帧。
   *
   * 同一连接上的所有 PUBLISH 都会进 `MessageInbox.accept()`；消费者若不按自己的
   * 订阅过滤，就会把别的主题（点位采集、写回执、另一条事件绑定）当成自己的数据。
   * 空数组表示接收全部主题，供只关心「所有报文」的内部测试使用。
   */
  constructor(filters: readonly string[] = [], options: { readonly admitted?: boolean } = {}) {
    this.filters = filters
    this.admitting = options.admitted ?? true
  }

  /**
   * 开闸后才允许 `next()` 交付帧。`frames()` 在 SUBSCRIBE 被 Broker 接受前
   * 已经注册消费者，此时到达的报文属于握手期；不能假装订阅已成功而先回调。
   */
  admit(): void {
    this.admitting = true
    this.deliver()
  }

  /** 队列溢出时通知会话失效；只保留第一个监听者。 */
  onOverflow(listener: (error: Error) => void): void {
    this.overflowListener = listener
  }

  /** 投递一帧；主题不匹配时直接忽略，队列满时进入失败态并丢弃后续帧。 */
  offer(frame: MessageFrame): void {
    if (this.failure !== undefined || this.closed) return
    if (this.filters.length > 0 && !this.filters.some((filter) => topicMatches(filter, frame.topic))) return
    if (this.buffered.length >= FRAME_QUEUE_CAPACITY) {
      const error = new Error('MQTT 消费积压，采集订阅已中断')
      this.fail(error)
      this.overflowListener?.(error)
      return
    }
    this.buffered.push(frame)
    this.deliver()
  }

  /** 连接断开/超大报文：唤醒等待者并让后续 `next()` 直接失败。 */
  fail(error: Error): void {
    this.failure ??= error
    this.buffered.length = 0
    this.deliver()
  }

  /** 正常结束（会话关闭或消费者被移除）；已缓冲的帧不再交付。 */
  stop(): void {
    this.closed = true
    this.buffered.length = 0
    this.deliver()
  }

  get error(): Error | undefined {
    return this.failure
  }

  async next(signal?: AbortSignal): Promise<MessageFrame> {
    if (this.failure !== undefined) throw this.failure
    const frame = this.admitting ? this.buffered.shift() : undefined
    if (frame !== undefined) return frame
    if (this.closed) throw new Error('MQTT 帧订阅已结束')
    if (signal?.aborted === true) throw abortError()
    return await new Promise<MessageFrame>((resolve, reject) => {
      const cleanup = (): void => {
        signal?.removeEventListener('abort', onAbort)
      }
      const onAbort = (): void => {
        this.pending = undefined
        cleanup()
        reject(abortError())
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      this.pending = {
        resolve: (value) => {
          cleanup()
          resolve(value)
        },
        reject: (error) => {
          cleanup()
          reject(error)
        },
      }
    })
  }

  private deliver(): void {
    const pending = this.pending
    if (pending === undefined) return
    if (this.failure !== undefined) {
      this.pending = undefined
      pending.reject(this.failure)
      return
    }
    const frame = this.admitting ? this.buffered.shift() : undefined
    if (frame !== undefined) {
      this.pending = undefined
      pending.resolve(frame)
      return
    }
    if (this.closed) {
      this.pending = undefined
      pending.reject(new Error('MQTT 帧订阅已结束'))
    }
  }
}

function abortError(): Error {
  const error = new Error('MQTT 帧订阅已取消')
  error.name = 'AbortError'
  return error
}

/** 某主题在本连接内的帧序号；写回执用它划出“发布前”边界。 */
export interface MessageFramePosition {
  readonly topic: string
  readonly sequence: number
}

interface AckWaiter {
  readonly position: MessageFramePosition
  readonly resolve: (frame: MessageFrame | undefined) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export class MessageInbox {
  private readonly latest = new Map<string, MessageFrame>()
  private readonly sequences = new Map<string, number>()
  private readonly waiters = new Set<AckWaiter>()
  private readonly consumers = new Set<FrameConsumer>()
  private failure: Error | undefined

  get error(): Error | undefined {
    return this.failure
  }

  /** 注册一个独立消费者；只收到调用之后、且匹配 `filters` 的新帧，不补发 latest。 */
  listen(filters: readonly string[] = [], options: { readonly admitted?: boolean } = {}): FrameConsumer {
    const consumer = new FrameConsumer(filters, options)
    this.consumers.add(consumer)
    return consumer
  }

  /** 取消消费者；这里**不**退订主题，同连接的点位采集仍在用它们。 */
  remove(consumer: FrameConsumer): void {
    this.consumers.delete(consumer)
    consumer.stop()
  }

  accept(frame: MessageFrame): void {
    const sequence = (this.sequences.get(frame.topic) ?? 0) + 1
    this.sequences.set(frame.topic, sequence)
    this.latest.set(frame.topic, frame)
    for (const consumer of [...this.consumers]) consumer.offer(frame)
    if (frame.retained) return
    for (const waiter of [...this.waiters]) {
      if (waiter.position.topic !== frame.topic || sequence <= waiter.position.sequence) continue
      this.waiters.delete(waiter)
      clearTimeout(waiter.timer)
      waiter.resolve(frame)
    }
  }

  frame(topic: string): MessageFrame | undefined {
    return this.latest.get(topic)
  }

  /** 捕获主题当前帧序号；后续 `waitFor()` 只接受序号更大的非 retained 帧。 */
  position(topic: string): MessageFramePosition {
    return { topic, sequence: this.sequences.get(topic) ?? 0 }
  }

  /**
   * 等待帧序号边界之后的非 retained 帧；超时或连接终止返回 undefined。
   *
   * 墙钟毫秒不能表达“发布之后”：同一毫秒内先到的旧回执会被当成新回执。
   * 帧序号由本 inbox 在接收时单调递增，与设备时间戳和系统时钟无关。
   */
  waitFor(position: MessageFramePosition, timeoutMs: number): Promise<MessageFrame | undefined> {
    const current = this.latest.get(position.topic)
    const currentSequence = this.sequences.get(position.topic) ?? 0
    if (currentSequence > position.sequence && current?.retained === false) {
      return Promise.resolve(current)
    }
    if (timeoutMs <= 0) return Promise.resolve(undefined)
    return new Promise((resolve) => {
      let waiter!: AckWaiter
      waiter = {
        position,
        resolve,
        timer: setTimeout(() => {
          this.waiters.delete(waiter)
          resolve(undefined)
        }, timeoutMs),
      }
      this.waiters.add(waiter)
    })
  }

  fail(error: Error): void {
    this.failure ??= error
    for (const consumer of [...this.consumers]) consumer.fail(error)
    this.resolveWaiters(undefined)
  }

  /** 会话关闭：点位缓存作废，帧消费者全部中断。 */
  clear(): void {
    this.latest.clear()
    this.sequences.clear()
    this.failure = undefined
    for (const consumer of [...this.consumers]) consumer.fail(new Error('MQTT 会话已关闭'))
    this.resolveWaiters(undefined)
  }

  private resolveWaiters(frame: MessageFrame | undefined): void {
    for (const waiter of [...this.waiters]) {
      this.waiters.delete(waiter)
      clearTimeout(waiter.timer)
      waiter.resolve(frame)
    }
  }
}

/**
 * MQTT 主题过滤器匹配：`+` 匹配恰好一层，`#` 只允许作为末尾并匹配零到多层。
 *
 * 订阅 `plant/#` 必须收到 `plant` 本身，这是 MQTT 规范对 `#` 的定义；`+` 不跨层级，
 * 所以 `+/alarm` 不能命中 `a/b/alarm`。这里按 `/` 切分后逐段比较，不做字符串前缀
 * 匹配 —— 前缀匹配会让 `plant/#` 收到 `planters/x`，也会让 `a/+` 收到 `a/b/c`。
 */
export function topicMatches(filter: string, topic: string): boolean {
  // MQTT 规范要求首层通配符不能命中 `$` 开头的保留主题；否则订阅 `#` 的
  // 普通消费者会收到 Broker 的 `$SYS` 报文。显式写 `$SYS/#` 仍可正常匹配。
  if (topic.startsWith('$') && (filter.startsWith('#') || filter.startsWith('+'))) return false
  const filterLevels = filter.split('/')
  const topicLevels = topic.split('/')
  for (let index = 0; index < filterLevels.length; index += 1) {
    const level = filterLevels[index]
    if (level === '#') return index === filterLevels.length - 1
    if (index >= topicLevels.length) return false
    if (level === '+') continue
    if (level !== topicLevels[index]) return false
  }
  return filterLevels.length === topicLevels.length
}

/** 一帧报文按点位地址解读成协议样本；rawValue 保留解析前的 JSON 值。 */
export function readingOf(
  address: TopicAddress,
  frame: MessageFrame | undefined,
  maxAgeMillis: number,
): DeviceReading {
  if (frame === undefined) {
    return { value: null, rawValue: null, quality: 'NO_DATA', error: '尚未收到设备报文' }
  }
  if (frame.retained) {
    return {
      value: null, rawValue: null, quality: 'RETAINED',
      sourceTimeMillis: frame.receivedAt,
      error: '保留消息时间未知，等待设备实时上报',
    }
  }
  if (Date.now() - frame.receivedAt > maxAgeMillis) {
    return {
      value: null, rawValue: null, quality: 'STALE',
      sourceTimeMillis: frame.receivedAt,
      error: '设备数据已过期',
    }
  }
  try {
    const value = valueAt(frame.payload, address)
    if (value === undefined) {
      return {
        value: null, rawValue: null, quality: 'INVALID_VALUE',
        sourceTimeMillis: frame.receivedAt,
        error: '报文缺少配置的字段',
      }
    }
    return {
      value, rawValue: value, quality: 'OK', sourceTimeMillis: frame.receivedAt,
    }
  } catch (error) {
    return {
      value: null, rawValue: null, quality: 'INVALID_VALUE',
      sourceTimeMillis: frame.receivedAt,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
