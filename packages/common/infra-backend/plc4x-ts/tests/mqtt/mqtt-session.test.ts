import { describe, expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import type { IClientOptions, MqttClient, OnMessageCallback } from 'mqtt'
import type { IPublishPacket } from 'mqtt-packet'
import { MqttSession } from '../../backend/mqtt/mqtt-session.ts'
import type { BrokerSettings } from '../../shared/mqtt/broker-settings.ts'

const SETTINGS: BrokerSettings = {
  broker: 'mqtt://127.0.0.1:1883',
  protocolVersion: 4,
  qos: 1,
  maxAgeMillis: 10_000,
  keepAliveSeconds: 10,
  connectTimeoutMs: 1_000,
  ackTimeoutMs: 5_000,
  clientId: 'session-test',
}

/** 只实现 MqttSession 使用的客户端面；其余 MqttClient 成员不进入这条测试路径。 */
class FakeMqttClient extends EventEmitter {
  connected = true
  readonly published: Array<{ readonly topic: string; readonly payload: string }> = []
  publishHook: ((topic: string, payload: Uint8Array) => void) | undefined
  readonly subscribeCallbacks: Array<(error: Error | null, granted: Array<{ readonly qos: number }>) => void> = []
  readonly subscribedTopics: string[][] = []
  readonly publishCallbacks: Array<(error?: Error) => void> = []
  subscribeCalls = 0
  holdSuback = false
  holdPuback = false

  subscribe(
    topics: readonly string[],
    _options: unknown,
    callback: (error: Error | null, granted: Array<{ readonly qos: number }>) => void,
  ): void {
    this.subscribeCalls += 1
    this.subscribedTopics.push([...topics])
    if (this.holdSuback) {
      this.subscribeCallbacks.push(callback)
      return
    }
    queueMicrotask(() => callback(null, topics.map(() => ({ qos: 1 }))))
  }

  publish(
    topic: string,
    payload: Uint8Array,
    _options: unknown,
    callback: (error?: Error) => void,
  ): void {
    const text = new TextDecoder().decode(payload)
    this.published.push({ topic, payload: text })
    this.publishHook?.(topic, payload)
    if (this.holdPuback) this.publishCallbacks.push(callback)
    else queueMicrotask(() => callback())
  }

  end(_force: boolean, callback: () => void): void {
    this.connected = false
    queueMicrotask(callback)
  }

  receive(
    topic: string,
    payload: string,
    options: { readonly qos?: 0 | 1 | 2; readonly dup?: boolean; readonly messageId?: number } = {},
  ): void {
    const bytes = Buffer.from(payload)
    const packet: IPublishPacket = {
      cmd: 'publish',
      topic,
      payload: bytes,
      qos: options.qos ?? 1,
      dup: options.dup ?? false,
      retain: false,
      messageId: options.messageId ?? 1,
    }
    ;(this.emit as (event: 'message', ...args: Parameters<OnMessageCallback>) => boolean)('message', topic, bytes, packet)
  }
}

function sessionWith(client: FakeMqttClient, settings: Partial<BrokerSettings> = {}): MqttSession {
  const merged = { ...SETTINGS, ...settings }
  return new MqttSession(merged, (_broker: string, _options: IClientOptions) => {
    // `open()` 注册 `once('connect')` 后才能推握手事件；若在客户端构造时推送，
    // Bun 与 Node 的微任务调度差异会让会话偶发永远等不到连接。
    queueMicrotask(() => client.emit('connect'))
    return client as unknown as MqttClient
  })
}

describe('MqttSession 写回执边界', () => {
  test('ack-timeout-ms=0 时发布成功直接返回 OK，不等待下一帧', async () => {
    const client = new FakeMqttClient()
    const session = sessionWith(client, { ackTimeoutMs: 0 })
    try {
      await expect(session.writeAndWait('device/write', 1, { ackAddress: 'device/ack' }))
        .resolves.toEqual({ quality: 'OK' })
      expect(client.published).toEqual([{ topic: 'device/write', payload: '1' }])
    } finally {
      await session.close()
    }
  })

  test('发布前已到达且 receivedAt 相同的旧帧不会冒充新回执', async () => {
    const client = new FakeMqttClient()
    const session = sessionWith(client)
    const realNow = Date.now
    Date.now = () => 12_345
    try {
      client.receive('device/ack', '{"done":true}')
      await expect(session.writeAndWait('device/write', 1, {
        ackAddress: 'device/ack',
        timeoutMs: 10,
      })).resolves.toMatchObject({ quality: 'TIMED_OUT' })
    } finally {
      Date.now = realNow
      await session.close()
    }
  })

  test('发布后到达的新帧即使 receivedAt 与旧帧相同也返回 OK', async () => {
    const client = new FakeMqttClient()
    const session = sessionWith(client)
    const realNow = Date.now
    Date.now = () => 12_345
    try {
      client.receive('device/ack', '{"done":"old"}')
      client.publishHook = () => {
        client.receive('device/ack', '{"done":"new"}')
      }
      await expect(session.writeAndWait('device/write', 1, {
        ackAddress: 'device/ack',
        timeoutMs: 100,
      })).resolves.toEqual({ quality: 'OK' })
    } finally {
      Date.now = realNow
      await session.close()
    }
  })
})

describe('MqttSession 原始帧主题过滤', () => {
  test('非法通配符在建订前拒绝，合法空层主题照常归一化', async () => {
    const first = sessionWith(new FakeMqttClient())
    try {
      expect(() => first.frames(['plant/#/alarm'])).toThrow('MQTT 订阅主题过滤器非法')
      expect(() => first.frames(['room+'])).toThrow('MQTT 订阅主题过滤器非法')
    } finally {
      await first.close()
    }

    const client = new FakeMqttClient()
    const second = sessionWith(client)
    const frames = second.frames([' plant//alarm ', 'plant//alarm'])
    const iterator = frames[Symbol.asyncIterator]()
    try {
      const pending = iterator.next().catch(() => undefined)
      await frames.ready
      expect(client.subscribedTopics).toEqual([['plant//alarm']])
      // 没有新帧时生成器停在 consumer.next()，关闭会话是解除等待的既有路径。
      await second.close()
      await pending
    } finally {
      await second.close()
    }
  })
})

describe('MqttSession QoS 1 入站重传', () => {
  test('同一会话的 DUP 重传不会进入帧流', async () => {
    const client = new FakeMqttClient()
    const session = sessionWith(client)
    const frames = session.frames(['plant/#'])
    const iterator = frames[Symbol.asyncIterator]()
    try {
      const first = iterator.next()
      await frames.ready
      client.receive('plant/a/alarm', '{"code":"A"}', { qos: 1, dup: false, messageId: 9 })
      expect((await first).value?.channel).toBe('plant/a/alarm')

      const next = iterator.next()
      client.receive('plant/a/alarm', '{"code":"A"}', { qos: 1, dup: true, messageId: 9 })
      client.receive('plant/a/alarm', '{"code":"B"}', { qos: 1, dup: false, messageId: 10 })
      expect((await next).value?.channel).toBe('plant/a/alarm')
      expect(new TextDecoder().decode((await next).value?.payload)).toBe('{"code":"B"}')
    } finally {
      await iterator.return?.()
      await session.close()
    }
  })
})

describe('MqttSession 建订取消边界', () => {
  test('SUBACK 永不回调时建订在连接超时内失败，并让会话健康状态失效', async () => {
    const client = new FakeMqttClient()
    client.holdSuback = true
    const session = sessionWith(client, { connectTimeoutMs: 20 })
    try {
      await expect(session.subscribe(['plant/state'])).rejects.toThrow('MQTT 订阅确认超时')
      expect(session.isConnected()).toBe(false)

      // 超时后迟到的 SUBACK 仍可能到达；它不能把主题回填到已失效的会话。
      client.subscribeCallbacks[0]!(null, [{ qos: 1 }])
      const subscribed = (session as unknown as { readonly subscribed: ReadonlySet<string> }).subscribed
      expect(subscribed.has('plant/state')).toBe(false)
      expect(session.isConnected()).toBe(false)
    } finally {
      await session.close()
    }
  })

  test('SUBACK 永不回调时取消让 ready 与迭代器 next 有界结束，迟到 SUBACK 不恢复订阅', async () => {
    const client = new FakeMqttClient()
    client.holdSuback = true
    const session = sessionWith(client, { connectTimeoutMs: 100 })
    // 给会话一个很短的清理上限，断言只针对取消不再等协议回调。
    ;(session as unknown as { cancelSettleMillis: number }).cancelSettleMillis = 20
    const controller = new AbortController()
    const frames = session.frames(['plant/#'], controller.signal)
    const iterator = frames[Symbol.asyncIterator]()
    const first = iterator.next()
    await waitFor(() => client.subscribeCallbacks.length === 1, 'SUBSCRIBE 已发出')

    controller.abort()
    const readyOutcome = await Promise.race([
      frames.ready.then(() => 'resolved' as const, () => 'rejected' as const),
      Bun.sleep(200).then(() => 'timeout' as const),
    ])
    const firstOutcome = await Promise.race([
      first.then(() => 'done' as const),
      Bun.sleep(200).then(() => 'timeout' as const),
    ])
    expect(readyOutcome).toBe('rejected')
    expect(firstOutcome).toBe('done')

    const callback = client.subscribeCallbacks[0]!
    callback(null, [{ qos: 1 }])
    // 迟到的 SUBACK 只清理反射，不能把主题加回已订阅集合。
    client.holdSuback = false
    await session.subscribe(['plant/state'])
    expect(client.subscribeCalls).toBe(2)
    expect(session.isConnected()).toBe(true)
    await session.close()
  })

  test('会话 close 等待 client.end 也有上限，迟到的 end 回调不会挂住停机', async () => {
    const client = new FakeMqttClient()
    const session = sessionWith(client, {})
    ;(session as unknown as { cancelSettleMillis: number }).cancelSettleMillis = 20
    ;(client as unknown as { end: (force: boolean, callback: () => void) => void }).end = () => undefined
    const outcome = await Promise.race([
      session.close().then(() => 'done' as const),
      Bun.sleep(200).then(() => 'timeout' as const),
    ])
    expect(outcome).toBe('done')
  })
})

describe('MqttSession 发布确认边界', () => {
  test('PUBACK 永不回调时写入有界失败，后续串行写也立即收口而不是永久排队', async () => {
    const client = new FakeMqttClient()
    client.holdPuback = true
    const session = sessionWith(client, { connectTimeoutMs: 20 })
    try {
      const first = session.write('device/write', 1).then(
        () => 'resolved',
        (error: unknown) => error instanceof Error ? error.message : String(error),
      )
      await waitFor(() => client.published.length === 1, '第一条 PUBLISH 已发出')
      const second = session.write('device/write', 2).then(
        () => 'resolved',
        (error: unknown) => error instanceof Error ? error.message : String(error),
      )

      const outcomes = await Promise.race([
        Promise.all([first, second]),
        Bun.sleep(200).then(() => 'timeout' as const),
      ])
      expect(outcomes).not.toBe('timeout')
      if (outcomes === 'timeout') throw new Error('串行写在 PUBACK 缺失时仍然挂起')
      expect(outcomes[0]).toContain('MQTT 发布确认超时')
      // 第二条无需再次 PUBLISH 后才失败：会话已失效，队列直接推进到失败态。
      expect(outcomes[1]).not.toBe('resolved')
      expect(session.isConnected()).toBe(false)

      // 迟到的 PUBACK 不影响已经返回的失败结果。
      client.publishCallbacks[0]!()
      await Bun.sleep(0)
      expect(session.isConnected()).toBe(false)
    } finally {
      await session.close()
    }
  })
})

async function waitFor(condition: () => boolean, message: string): Promise<void> {
  for (let index = 0; index < 100; index += 1) {
    if (condition()) return
    await Bun.sleep(5)
  }
  throw new Error(`等待超时：${message}`)
}
