/**
 * 非 plc4x 设备客户端运行时。
 *
 * 与 plc4x-ts 的 `Plc4x` 平行：一个进程一个实例，按连接 id 管会话；连接串/驱动
 * 变化时先关旧会话，避免改了 broker 还往老地址发。会话断开不自愈——下一轮
 * ensure 检测到 `isConnected() === false` 才重建，写操作从不重放。
 *
 * 连接信息只认 `DeviceConnectionLike`：装配契约是它的超集，业务包可以直接传入，
 * 但本包不反向依赖业务包。
 */
import type { DeviceClient, DeviceConnectionLike, DeviceReading, DeviceSession } from '../shared/contract.ts'
import { createMqttDeviceClient } from './mqtt-client.ts'

interface Managed {
  readonly client: DeviceClient
  readonly session: DeviceSession
  readonly signature: string
}

const DEFAULT_TIMEOUT_MS = 3_000

export class DeviceClientRuntime {
  private readonly clients = new Map<string, DeviceClient>()
  private readonly managed = new Map<string, Managed>()

  constructor(clients: readonly DeviceClient[] = [createMqttDeviceClient()]) {
    for (const client of clients) {
      for (const id of client.driverIds) this.clients.set(id.toLowerCase(), client)
    }
  }

  /** 分派用：这条连接是否归非 plc4x 运行时处理。 */
  supports(connection: DeviceConnectionLike): boolean {
    return this.clientOf(connection) !== undefined
  }

  /** 确保会话可用并订阅给定地址；返回会话供批量读。 */
  async ensure(connection: DeviceConnectionLike, addresses: readonly string[]): Promise<DeviceSession> {
    const client = this.clientOf(connection)
    if (client === undefined) {
      throw new Error(`协议 ${connection.driverId || connection.protocolCode} 没有可用的设备客户端`)
    }
    const id = connection.id ?? connection.name
    const signature = JSON.stringify([
      connection.driverId,
      connection.protocolCode,
      connection.connectionString,
      connection.timeoutMillis,
    ])
    const current = this.managed.get(id)
    if (current !== undefined && (current.client !== client || current.signature !== signature || !current.session.isConnected())) {
      await this.close(id)
    }
    const existing = this.managed.get(id)
    if (existing !== undefined) {
      await existing.session.subscribe(addresses)
      return existing.session
    }
    const session = client.createSession(connection, connection.timeoutMillis > 0 ? connection.timeoutMillis : DEFAULT_TIMEOUT_MS)
    this.managed.set(id, { client, session, signature })
    try {
      await session.connect()
      await session.subscribe(addresses)
      return session
    } catch (error) {
      this.managed.delete(id)
      await session.close().catch(() => undefined)
      throw error
    }
  }

  async readMany(connection: DeviceConnectionLike, addresses: readonly string[]): Promise<readonly DeviceReading[]> {
    const session = await this.ensure(connection, addresses)
    return await session.read(addresses)
  }

  async read(connection: DeviceConnectionLike, address: string): Promise<DeviceReading> {
    const readings = await this.readMany(connection, [address])
    const first = readings[0]
    if (first === undefined) throw new Error('MQTT 读取没有返回样本')
    return first
  }

  async write(connection: DeviceConnectionLike, address: string, value: unknown): Promise<void> {
    const session = await this.ensure(connection, [address])
    await session.write(address, value)
  }

  async close(id: string): Promise<void> {
    const current = this.managed.get(id)
    if (current === undefined) return
    this.managed.delete(id)
    await current.session.close().catch(() => undefined)
  }

  async dispose(): Promise<void> {
    const sessions = [...this.managed.values()].map((item) => item.session)
    this.managed.clear()
    await Promise.all(sessions.map((session) => session.close().catch(() => undefined)))
  }

  private clientOf(connection: DeviceConnectionLike): DeviceClient | undefined {
    for (const key of [connection.driverId, connection.protocolCode]) {
      const client = this.clients.get(key.trim().toLowerCase())
      if (client !== undefined) return client
    }
    return undefined
  }
}
