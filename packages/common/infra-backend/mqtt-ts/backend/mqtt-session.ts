/**
 * MQTT 设备会话：翻译 Kotlin `protocol-mqtt/MessageDeviceSession.kt` 的读写语义。
 *
 * 差异（刻意不伪造能力）：调用方按轮询取最新值，不启动 Kotlin 那种 observe 流；
 * 写失败不做自动重发——Broker 确认只代表发布成功；点位配了 ackAddress 时走
 * writeAndWait，等设备上送新回执帧才报 OK，超时只落 TIMED_OUT 不重试。
 * 断线不自动重连（reconnectPeriod=0），由 DeviceClientRuntime 在下一轮 ensure 时重建，
 * 避免残留订阅在会话对象里假活。
 */
import { connect, type MqttClient } from 'mqtt'
import type {
  DeviceSession,
  DeviceReading,
  DeviceWriteAckOptions,
  DeviceWriteAcknowledged,
  DeviceWriteResult,
} from '@zjarlin/device-client-ts/shared'
import type { BrokerSettings } from '../shared/broker-settings.ts'
import { MessageInbox, readingOf } from '../shared/message-inbox.ts'
import { parseTopicAddress, payloadOf } from '../shared/topic-address.ts'

const MAX_PAYLOAD_BYTES = 1_048_576

export class MqttSession implements DeviceSession, DeviceWriteAcknowledged {
  private readonly inbox = new MessageInbox()
  private readonly subscribed = new Set<string>()
  /** 写操作串行化：同一会话的回执不会串到另一条写指令上。 */
  private writeQueue: Promise<void> = Promise.resolve()
  private client: MqttClient | undefined
  private connecting: Promise<void> | undefined
  private closed = false

  constructor(private readonly settings: BrokerSettings) {}

  async connect(): Promise<void> {
    if (this.closed) throw new Error('MQTT 会话已关闭')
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
    await this.connect()
    const client = this.client
    if (client === undefined) throw new Error('MQTT 客户端未就绪')
    const topics = [...new Set(addresses.map((address) => parseTopicAddress(address).topic))]
    const missing = topics.filter((topic) => !this.subscribed.has(topic))
    if (missing.length === 0) return
    await new Promise<void>((resolve, reject) => {
      client.subscribe(missing, { qos: this.settings.qos }, (error, granted) => {
        if (error !== null && error !== undefined) {
          reject(error)
          return
        }
        if (granted?.some((item) => item.qos === 128) === true) {
          reject(new Error('Broker 拒绝订阅主题'))
          return
        }
        for (const topic of missing) this.subscribed.add(topic)
        resolve()
      })
    })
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
      const startedAt = Date.now()
      await this.publish(address, value)
      const frame = await this.inbox.waitFor(
        ackTopic,
        startedAt,
        options.timeoutMs ?? this.settings.ackTimeoutMs,
      )
      if (frame === undefined) {
        return { quality: 'TIMED_OUT', error: this.closed ? '会话已关闭' : '等待设备回执超时' }
      }
      return { quality: 'OK' }
    })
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
    await new Promise<void>((resolve, reject) => {
      client.publish(target.topic, payload, { qos: this.settings.qos, retain: false }, (error) => {
        if (error !== null && error !== undefined) reject(error)
        else resolve()
      })
    })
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
    await new Promise<void>((resolve) => {
      client.end(true, () => resolve())
    })
  }

  private async open(): Promise<void> {
    const settings = this.settings
    const client = connect(settings.broker, {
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
