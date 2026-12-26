/** MQTT QoS 1 入站重传过滤：只在当前会话内折叠 Broker 的 DUP 重发。 */
import { createHash } from 'node:crypto'

/** 过滤器只关心 PUBLISH 的 QoS、DUP 与会话内报文号。 */
export interface Qos1PacketIdentity {
  readonly qos: number
  readonly dup: boolean
  readonly messageId?: number | undefined
}

export interface Qos1DuplicateFilterOptions {
  /** 指纹缓存上限；淘汰最旧项。 */
  readonly capacity?: number | undefined
  /** 指纹保留时长；超时后同一报文号可重新作为新消息接收。 */
  readonly ttlMillis?: number | undefined
}

/**
 * 会话级 QoS 1 去重。
 *
 * `messageId` 只在当前 MQTT 会话内唯一，并且 ACK 后可以复用，所以不能单独作为
 * 业务投递键。指纹同时包含主题、报文号与载荷摘要，并且只有 Broker 明确标了
 * `dup=true` 的重复指纹才丢弃。`dup=false` 即使报文号复用也始终接受，避免误合并
 * 两条合法的现场事件。缓存不跨会话持久化，不能承诺进程重启后的精确一次。
 */
export class Qos1DuplicateFilter {
  private readonly capacity: number
  private readonly ttlMillis: number
  private readonly seen = new Map<string, number>()

  constructor(options: Qos1DuplicateFilterOptions = {}) {
    this.capacity = Math.max(1, Math.floor(options.capacity ?? 4_096))
    this.ttlMillis = Math.max(1, Math.floor(options.ttlMillis ?? 10 * 60_000))
  }

  /** 返回 true 表示应继续入站；false 表示同一 QoS 1 报文的 DUP 重传。 */
  accept(
    topic: string,
    payload: Uint8Array,
    packet: Qos1PacketIdentity,
    nowMillis: number = Date.now(),
  ): boolean {
    if (packet.qos !== 1) return true
    this.removeExpired(nowMillis)
    const fingerprint = this.fingerprint(topic, payload, packet)
    if (this.seen.has(fingerprint) && packet.dup) return false
    this.remember(fingerprint, nowMillis)
    return true
  }

  clear(): void {
    this.seen.clear()
  }

  private fingerprint(topic: string, payload: Uint8Array, packet: Qos1PacketIdentity): string {
    const digest = createHash('sha256').update(payload).digest('hex')
    return `${topic}\u0000${packet.messageId ?? ''}\u0000${packet.qos}\u0000${digest}`
  }

  private remember(fingerprint: string, nowMillis: number): void {
    this.seen.delete(fingerprint)
    this.seen.set(fingerprint, nowMillis)
    while (this.seen.size > this.capacity) {
      const oldest = this.seen.keys().next()
      if (oldest.done === true) break
      this.seen.delete(oldest.value)
    }
  }

  private removeExpired(nowMillis: number): void {
    const oldestAllowed = nowMillis - this.ttlMillis
    while (true) {
      const oldest = this.seen.entries().next()
      if (oldest.done === true || oldest.value[1] > oldestAllowed) return
      this.seen.delete(oldest.value[0])
    }
  }
}
