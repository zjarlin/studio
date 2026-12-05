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
  private pending:
    | { readonly resolve: (frame: MessageFrame) => void; readonly reject: (error: unknown) => void }
    | undefined
  private failure: Error | undefined
  private closed = false

  /** 投递一帧；队列满时进入失败态并丢弃后续帧。 */
  offer(frame: MessageFrame): void {
    if (this.failure !== undefined || this.closed) return
    if (this.buffered.length >= FRAME_QUEUE_CAPACITY) {
      this.fail(new Error('MQTT 消费积压，采集订阅已中断'))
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
    const frame = this.buffered.shift()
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
    const frame = this.buffered.shift()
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

interface AckWaiter {
  readonly topic: string
  readonly sinceMillis: number
  readonly resolve: (frame: MessageFrame | undefined) => void
  readonly timer: ReturnType<typeof setTimeout>
}

export class MessageInbox {
  private readonly latest = new Map<string, MessageFrame>()
  private readonly waiters = new Set<AckWaiter>()
  private readonly consumers = new Set<FrameConsumer>()
  private failure: Error | undefined

  get error(): Error | undefined {
    return this.failure
  }

  /** 注册一个独立消费者；只收到调用之后的新帧，不补发 latest 里的旧帧。 */
  listen(): FrameConsumer {
    const consumer = new FrameConsumer()
    this.consumers.add(consumer)
    return consumer
  }

  /** 取消消费者；这里**不**退订主题，同连接的点位采集仍在用它们。 */
  remove(consumer: FrameConsumer): void {
    this.consumers.delete(consumer)
    consumer.stop()
  }

  accept(frame: MessageFrame): void {
    this.latest.set(frame.topic, frame)
    for (const consumer of [...this.consumers]) consumer.offer(frame)
    if (frame.retained) return
    for (const waiter of [...this.waiters]) {
      if (waiter.topic !== frame.topic || frame.receivedAt < waiter.sinceMillis) continue
      this.waiters.delete(waiter)
      clearTimeout(waiter.timer)
      waiter.resolve(frame)
    }
  }

  frame(topic: string): MessageFrame | undefined {
    return this.latest.get(topic)
  }

  /**
   * 等待发布时刻之后到达的非 retained 帧；超时或连接终止返回 undefined。
   * retained 帧不能当回执：它可能是上次控制残留的旧值。
   */
  waitFor(topic: string, sinceMillis: number, timeoutMs: number): Promise<MessageFrame | undefined> {
    const current = this.latest.get(topic)
    if (isFreshAck(current, sinceMillis)) return Promise.resolve(current)
    if (timeoutMs <= 0) return Promise.resolve(undefined)
    return new Promise((resolve) => {
      let waiter!: AckWaiter
      waiter = {
        topic,
        sinceMillis,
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

function isFreshAck(frame: MessageFrame | undefined, sinceMillis: number): boolean {
  return frame !== undefined && frame.retained === false && frame.receivedAt >= sinceMillis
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
