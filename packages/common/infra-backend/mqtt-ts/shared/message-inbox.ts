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

export class MessageInbox {
  private readonly latest = new Map<string, MessageFrame>()
  private failure: Error | undefined

  get error(): Error | undefined {
    return this.failure
  }

  accept(frame: MessageFrame): void {
    this.latest.set(frame.topic, frame)
  }

  frame(topic: string): MessageFrame | undefined {
    return this.latest.get(topic)
  }

  fail(error: Error): void {
    this.failure ??= error
  }

  clear(): void {
    this.latest.clear()
    this.failure = undefined
  }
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
