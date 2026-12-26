import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ClientSession } from 'node-opcua-client'
import type { DeviceConnectionLike } from '../../shared/device/index.ts'
import { MessageSecurityMode } from 'node-opcua-client'
import { OpcUaSession, type OpcUaClientLike } from '../../backend/opcua/opcua-session.ts'
import { POLICY_URIS } from '../../shared/opcua/security-settings.ts'

interface Deferred<T> {
  readonly promise: Promise<T>
  resolve(value: T): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

interface FakeSessionState {
  closeCalls: number
  readonly listeners: Map<string, () => void>
}

function fakeSession(state: FakeSessionState): ClientSession {
  const session = {
    on(event: string, handler: () => void): unknown {
      state.listeners.set(event, handler)
      return session
    },
    async close(): Promise<void> {
      state.closeCalls += 1
    },
    createSubscription2: async () => {
      throw new Error('本用例不建订阅')
    },
  }
  return session as unknown as ClientSession
}

let pkiRoot = ''

beforeAll(() => {
  // `preparePki` 需要真实绝对路径；测试进程没有 TMPDIR 时它会在建链前明确报错。
  pkiRoot = mkdtempSync(join(tmpdir(), 'opcua-session-test-'))
  process.env.OPCUA_PKI_DIR = pkiRoot
})

afterAll(() => {
  delete process.env.OPCUA_PKI_DIR
  if (pkiRoot !== '') rmSync(pkiRoot, { recursive: true, force: true })
})

function connection(): DeviceConnectionLike {
  return {
    id: 'opcua-close',
    name: 'opcua-close',
    driverId: 'opcua',
    protocolCode: 'opcua',
    connectionString: 'opc.tcp://127.0.0.1:4840',
    timeoutMillis: 1_000,
  }
}

/**
 * 建链可停在 createSession 的假客户端。
 *
 * `createSession` 的返回闸门用来复现「关闭恰好落在 createSession 落定之后」：
 * 旧实现在这里把 session 写回对象，而 `close()` 已因 `closed` 置位直接返回，
 * 迟到的 session 永远不会被关闭。
 */
class FakeClient implements OpcUaClientLike {
  readonly state = { closeCalls: 0, listeners: new Map<string, () => void>() }
  readonly sessionGate = deferred<ClientSession>()
  readonly sessionRequested = deferred<void>()
  connectCalls = 0
  disconnectCalls = 0
  endpointCalls = 0

  async connect(_endpointUrl: string): Promise<void> {
    this.connectCalls += 1
  }

  async getEndpoints(): Promise<readonly { securityPolicyUri: string; securityMode: number }[]> {
    this.endpointCalls += 1
    return [{ securityPolicyUri: POLICY_URIS.None, securityMode: MessageSecurityMode.None }]
  }

  async createSession(): Promise<ClientSession> {
    // 让用例确定性地等到建链进入 createSession，而不是靠 sleep 猜窗口。
    this.sessionRequested.resolve()
    return await this.sessionGate.promise
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls += 1
  }

  on(_event: 'connection_lost', _handler: () => void): unknown {
    return this
  }
}

/** 只让 connect 永久挂起；其余阶段不会到达。 */
class HungConnectClient extends FakeClient {
  override async connect(_endpointUrl: string): Promise<void> {
    this.connectCalls += 1
    await new Promise<void>(() => undefined)
  }
}

/** connect 成功但端点查询永不返回。 */
class HungEndpointClient extends FakeClient {
  override async getEndpoints(): Promise<readonly { securityPolicyUri: string; securityMode: number }[]> {
    this.endpointCalls += 1
    await new Promise<void>(() => undefined)
    return []
  }
}

/** connect / getEndpoints 成功但服务端永不返回 ClientSession。 */
class HungSessionClient extends FakeClient {
  override async createSession(): Promise<ClientSession> {
    this.sessionRequested.resolve()
    await new Promise<void>(() => undefined)
    throw new Error('不可达')
  }
}

describe('OpcUaSession 建链与关闭串行化', () => {
  test('connect 永久挂起时 close 立即打断等待，不排在生命周期闸门后面', async () => {
    const client = new HungConnectClient()
    const session = new OpcUaSession(connection(), 1_000, undefined, () => client)
    const connecting = session.connect()
    await Bun.sleep(0)

    const closed = await Promise.race([
      session.close().then(() => 'closed' as const),
      Bun.sleep(200).then(() => 'timeout' as const),
    ])
    expect(closed).toBe('closed')
    await expect(connecting).rejects.toThrow(/已关闭/)
    expect(client.disconnectCalls).toBeGreaterThanOrEqual(1)
    expect(session.isConnected()).toBe(false)
  })

  test('connect 超过配置时限后拒绝并断开本次客户端', async () => {
    const client = new HungConnectClient()
    const session = new OpcUaSession(connection(), 25, undefined, () => client)
    await expect(session.connect()).rejects.toThrow('OPC UA 建立连接超时')
    expect(client.disconnectCalls).toBeGreaterThanOrEqual(1)
    expect(session.isConnected()).toBe(false)
    await session.close()
  })

  test('getEndpoints 超过配置时限后拒绝，不进入创建会话阶段', async () => {
    const client = new HungEndpointClient()
    const session = new OpcUaSession(connection(), 25, undefined, () => client)
    await expect(session.connect()).rejects.toThrow('OPC UA 读取端点超时')
    expect(client.endpointCalls).toBe(1)
    expect(client.disconnectCalls).toBeGreaterThanOrEqual(1)
    expect(session.isConnected()).toBe(false)
    await session.close()
  })

  test('createSession 超过配置时限后拒绝，并完成本次客户端清理', async () => {
    const client = new HungSessionClient()
    const session = new OpcUaSession(connection(), 25, undefined, () => client)
    const connecting = session.connect()
    await client.sessionRequested.promise
    await expect(connecting).rejects.toThrow('OPC UA 创建会话超时')
    expect(client.disconnectCalls).toBeGreaterThanOrEqual(1)
    expect(session.isConnected()).toBe(false)
    await session.close()
  })

  test('关闭落在 createSession 落定之前：迟到 session 由本次建链关闭', async () => {
    const client = new FakeClient()
    const session = new OpcUaSession(connection(), 1_000, undefined, () => client)
    const connecting = session.connect()
    // 建链已经进入 createSession 的等待；此时关闭不能只置一个布尔值就返回。
    await client.sessionRequested.promise
    const closing = session.close()
    client.sessionGate.resolve(fakeSession(client.state))
    await closing

    await expect(connecting).rejects.toThrow(/已关闭/)
    expect(client.state.closeCalls).toBe(1)
    expect(client.disconnectCalls).toBeGreaterThanOrEqual(1)
    expect(session.isConnected()).toBe(false)
  })

  test('关闭之后再 connect 直接拒绝，不创建新客户端', async () => {
    const client = new FakeClient()
    let factoryCalls = 0
    const session = new OpcUaSession(connection(), 1_000, undefined, () => {
      factoryCalls += 1
      return client
    })
    await session.close()
    await expect(session.connect()).rejects.toThrow(/已关闭/)
    expect(factoryCalls).toBe(0)
  })

  test('建订阶段取消：返回句柄的 closed 等到迟到清理结束才落定', async () => {
    const monitorGate = deferred<void>()
    let terminateCalls = 0
    const fake = {
      on() {
        return this
      },
      async close() {},
      async createSubscription2() {
        return {
          async monitor() {
            await monitorGate.promise
            return {
              statusCode: { value: 0, isGood: () => true },
              filterResult: undefined,
              on() {
                return this
              },
              async terminate() {
                terminateCalls += 1
              },
            }
          },
          on() {
            return this
          },
          async terminate() {},
        }
      },
    } as unknown as ClientSession
    const client = new FakeClient()
    const session = new OpcUaSession(connection(), 1_000, undefined, () => client)
    const connecting = session.connect()
    await client.sessionRequested.promise
    client.sessionGate.resolve(fake)
    await connecting

    const controller = new AbortController()
    const subscribing = session.subscribeEvents(
      { address: 'ns=2;s=Events', fields: ['Message'] },
      () => undefined,
      controller.signal,
    )
    // 等协议层真正进入 monitor() 再取消。
    await Bun.sleep(0)
    controller.abort()
    const handle = await subscribing
    let closed = false
    void handle.closed.then(() => { closed = true })
    await Bun.sleep(0)
    // 迟到清理尚未完成：句柄不能提前宣称已经收干净。
    expect(closed).toBe(false)
    expect(terminateCalls).toBe(0)

    monitorGate.resolve()
    await handle.closed
    expect(closed).toBe(true)
    expect(terminateCalls).toBe(1)
    // 再次取消幂等。
    await handle.cancel()
    expect(terminateCalls).toBe(1)
  })

  test('会话超时不沿用只有几秒的操作超时', async () => {
    const client = new FakeClient()
    let seen: Readonly<Record<string, unknown>> | undefined
    const session = new OpcUaSession(connection(), 1_000, undefined, (options) => {
      seen = options
      return client
    })
    const connecting = session.connect()
    await client.sessionRequested.promise
    client.sessionGate.resolve(fakeSession(client.state))
    await connecting
    expect(seen?.requestedSessionTimeout).toBe(60_000)
    await session.close()
  })

  test('正常建链后关闭只清理一次，重复关闭幂等', async () => {
    const client = new FakeClient()
    const session = new OpcUaSession(connection(), 1_000, undefined, () => client)
    const connecting = session.connect()
    await client.sessionRequested.promise
    client.sessionGate.resolve(fakeSession(client.state))
    await connecting
    expect(session.isConnected()).toBe(true)

    await session.close()
    await session.close()
    expect(client.state.closeCalls).toBe(1)
    expect(client.disconnectCalls).toBe(1)
    expect(session.isConnected()).toBe(false)
  })
})
