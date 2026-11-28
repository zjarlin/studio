/**
 * 每连接一份的有界报文inbox：只保留每个主题最新一帧，读点位时按主题取。
 * 翻译 Kotlin `protocol-mqtt/MessageInbox.kt` 的质量语义：
 * - 从未收到 → NO_DATA；retained → RETAINED（时间未知，不算有效值）；
 * - 超过 max-age → STALE；JSON 解析/缺字段 → INVALID_VALUE；否则 OK。
 *
 * 这里不设消费者队列：调用方按轮询取最新值，不是 Kotlin 的流式 observe。
 * 断线/超大报文通过 `fail()` 记录原因，让下一次 ensure 重建会话，而不是静默返回旧值。
 */
import type { DeviceReading } from '@zjarlin/device-client-ts/shared'
import { valueAt, type TopicAddress } from './topic-address.ts'

export interface MessageFrame {
  readonly topic: string
  readonly payload: Uint8Array
  readonly receivedAt: number
  readonly retained: boolean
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
  private failure: Error | undefined

  get error(): Error | undefined {
    return this.failure
  }

  accept(frame: MessageFrame): void {
    this.latest.set(frame.topic, frame)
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
    this.resolveWaiters(undefined)
  }

  clear(): void {
    this.latest.clear()
    this.failure = undefined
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
