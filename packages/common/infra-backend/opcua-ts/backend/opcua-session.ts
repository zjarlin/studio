/**
 * OPC UA 设备会话：实现通用 DeviceSession 最小集（connect / subscribe / read /
 * write / isConnected / close），并额外实现两个可选能力：INVOKE（Call Service）
 * 与 EVENTS（EventNotifier 订阅）。OBSERVE 不扩展方法集，仍由 subscribe(addresses)
 * 建立 Value 监控、read() 优先取订阅缓存。
 *
 * 只 import 细粒度包（node-opcua-client / node-opcua-nodeid / node-opcua-certificate-manager
 * 等），不 import umbrella `node-opcua`——后者在模块顶层执行 findPackageRoot(import.meta.dirname)，
 * bun build --compile 后 import.meta.dirname 是虚拟路径，导入即崩溃。
 *
 * 端点/策略精确匹配在这里保证：node-opcua 客户端的 endpointMustExist 在编译产物里失效，
 * 因此设 false 后自己按 policy + mode 匹配，找不到就抛错，绝不降级到 None。
 */
import type {
  DeviceSession,
  DeviceReading,
  DeviceConnectionLike,
  DeviceEvent,
  DeviceEventSource,
  DeviceEventSubscription,
  DeviceInvokable,
  DeviceInvocation,
  DeviceInvocationResult,
} from '@zjarlin/device-client-ts/shared'
import type { DeviceEventSubscriptionHandle } from '@zjarlin/device-client-ts/shared/contract'
import { OPCUAClient, AttributeIds, TimestampsToReturn, StatusCodes, MessageSecurityMode } from 'node-opcua-client'
import type { ClientSession } from 'node-opcua-client'
import { resolveNodeId } from 'node-opcua-nodeid'
import { Variant } from 'node-opcua-variant'
import { DataValue } from 'node-opcua-data-value'
import { OPCUACertificateManager } from 'node-opcua-certificate-manager'
import { parseOpcUaConnection, POLICY_URIS, type OpcUaSecuritySettings } from '../shared/security-settings.ts'
import { neutralValue, variantOptionsFor, argumentVariantOptions, type NodeValue } from '../shared/node-values.ts'
import type { OpcUaCertificateStore } from '../shared/certificate-store.ts'
import { preparePki } from './opcua-certificates.ts'
import { OpcUaSubscriptionManager } from './opcua-subscription.ts'

function statusText(status: { toString(): string } | undefined): string {
  return status?.toString() ?? 'OK'
}

/** 读 `aborted` 走函数边界：`await` 期间信号可能变化，不能被 TS 的收窄固定成 false。 */
function abortRequested(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true
}

export class OpcUaSession implements DeviceSession, DeviceInvokable, DeviceEventSource {
  private client: OPCUAClient | undefined
  private session: ClientSession | undefined
  private subscriptions: OpcUaSubscriptionManager | undefined
  private readonly settings: OpcUaSecuritySettings
  private connected = false
  private closed = false
  /**
   * 远端链路已被客户端观测到断开或会话被服务端关闭。
   *
   * node-opcua 的重连策略设为 `maxRetry: 0`，不会自愈；这个标志让
   * `isConnected()` 不再只信本地建链时的布尔值，采集 worker 下一轮就能看到
   * 失效并走 `close()` + `ensure()` 重建。
   */
  private remoteUnavailable = false

  constructor(
    private readonly connection: DeviceConnectionLike,
    _timeoutMs: number,
    private readonly certificateStore?: OpcUaCertificateStore,
  ) {
    // 超时已在 parseOpcUaConnection 里按 connection.timeoutMillis 算好。
    this.settings = parseOpcUaConnection(connection.connectionString, connection.timeoutMillis)
  }

  async connect(): Promise<void> {
    if (this.connected && this.session !== undefined) return
    if (this.closed) throw new Error('设备会话已关闭')

    const s = this.settings
    const wantedMode = s.mode === 'None'
      ? MessageSecurityMode.None
      : s.mode === 'Sign'
        ? MessageSecurityMode.Sign
        : MessageSecurityMode.SignAndEncrypt
    // 阶段 2：把 cert:// 信任证书/客户端证书兑现到会话 PKI 目录；未配置时沿用阶段 1
    // 的自动接受行为。证书加载失败必须在建链前抛出，绝不降级成不校验的明文链路。
    const pki = await preparePki(s, this.certificateStore, ephemeralPki)
    const clientOptions: Record<string, unknown> = {
      // 编译产物里 endpointMustExist:true 会报 End point must exist，故设 false 自行匹配。
      endpointMustExist: false,
      securityPolicy: POLICY_URIS[s.policy],
      securityMode: wantedMode,
      requestedSessionTimeout: s.timeoutMillis,
      connectionStrategy: { maxRetry: 0 },
      clientCertificateManager: new OPCUACertificateManager({
        rootFolder: pki.rootFolder,
        automaticallyAcceptUnknownCertificate: pki.automaticallyAccept,
      }),
    }
    if (s.username !== undefined) {
      // 用户名身份在 createSession 时给出；PoC 发现未配置用户的 Server 会 BadUserAccessDenied。
      clientOptions.defaultIdentity = { userName: s.username, password: s.password ?? '' }
    }

    const client = OPCUAClient.create(clientOptions as never)
    this.client = client
    try {
      this.watchClient(client)
      await client.connect(s.endpointUrl)
      await this.assertEndpointMatches(s, wantedMode)
      const session = await client.createSession()
      this.session = session
      this.watchSession(session)
      this.subscriptions = new OpcUaSubscriptionManager(session)
      this.connected = true
    } catch (error) {
      await client.disconnect().catch(() => undefined)
      this.client = undefined
      throw error
    }
  }

  /**
   * 端点精确匹配（PoC 门禁3）：拿 getEndpoints 结果与配置的 policy/mode 比对，
   * 找不到就抛错，绝不因为找不到而降级到 None 明文链路。
   */
  private async assertEndpointMatches(s: OpcUaSecuritySettings, wantedMode: number): Promise<void> {
    const client = this.client
    if (client === undefined) return
    const endpoints = await client.getEndpoints()
    const matched = endpoints.some(
      (e) => e.securityPolicyUri === POLICY_URIS[s.policy] && e.securityMode === wantedMode,
    )
    if (!matched) {
      const available = endpoints
        .map((e) => `${e.securityPolicyUri}/${MessageSecurityMode[e.securityMode ?? 0]}`)
        .join(', ') || '无'
      throw new Error(
        `OPC UA 服务器未提供 ${s.policy}/${s.mode} 端点（可用：${available}）；不会自动降级`,
      )
    }
  }

  /** 订阅点位：把地址交给会话级监控管理器，变化值留在缓存供后续 read 复用。 */
  async subscribe(addresses: readonly string[]): Promise<void> {
    const subscriptions = this.requireSubscriptions()
    await subscriptions.observe(addresses)
  }

  /** 批量读：优先取订阅缓存，未命中时直读并回填；返回顺序与入参一致。 */
  async read(addresses: readonly string[]): Promise<readonly DeviceReading[]> {
    const subscriptions = this.requireSubscriptions()
    if (addresses.length === 0) return []
    const cached = addresses.map((address) => subscriptions.cached(address))
    const missing = addresses.filter((_, index) => cached[index] === undefined)
    if (missing.length === 0) {
      return cached.map((reading) => reading ?? { value: null, rawValue: null, quality: 'NO_DATA' })
    }
    const session = this.requireSession()
    const nodes = missing.map((address) => ({
      nodeId: resolveNodeId(address),
      attributeId: AttributeIds.Value,
    }))
    const values = await session.read(nodes, TimestampsToReturn.Both)
    const fresh = new Map<string, DeviceReading>()
    missing.forEach((address, index) => {
      const dv = values[index]
      if (dv === undefined) {
        fresh.set(address, { value: null, rawValue: null, quality: 'NO_DATA', error: '读取未返回数据值' })
        return
      }
      const quality = statusText(dv.statusCode)
      if (dv.statusCode?.value !== StatusCodes.Good.value && quality !== 'OK' && quality !== 'Good (0x00000000)') {
        fresh.set(address, { value: null, rawValue: null, quality, error: `读取失败：${quality}` })
        return
      }
      const sourceTimestamp = dv.sourceTimestamp?.getTime()
      fresh.set(address, {
        value: neutralValue(dv.value?.value),
        rawValue: dv.value?.value,
        quality: 'OK',
        ...(sourceTimestamp === undefined ? {} : { sourceTimeMillis: sourceTimestamp }),
      })
    })
    for (const [address, reading] of fresh) subscriptions.put(address, reading)
    return addresses.map((address, index) => cached[index] ?? fresh.get(address) ?? {
      value: null,
      rawValue: null,
      quality: 'NO_DATA',
    })
  }

  /** 写入：先读原值推断节点类型（照 Kotlin NodeValues.asNative），再按 DataValue 正确形态写入。 */
  async write(address: string, value: unknown): Promise<void> {
    const session = this.requireSession()
    const nodeId = resolveNodeId(address)
    const previous = await session.read({ nodeId, attributeId: AttributeIds.Value }, TimestampsToReturn.Neither)
    const prevValue = previous.value
    const asPrevious: NodeValue | undefined = prevValue === undefined ? undefined : {
      dataType: prevValue.dataType,
      value: prevValue.value,
      array: prevValue.arrayType !== undefined && prevValue.arrayType !== 0,
    }
    const opts = variantOptionsFor(value, asPrevious)
    const status = await session.write({
      nodeId,
      attributeId: AttributeIds.Value,
      // PoC 门禁：write 的 value 必须是 DataValue 实例，直接传普通对象会在 Bun 严格模式下抛 readonly。
      value: new DataValue({ value: new Variant(opts) }),
    })
    const text = statusText(status)
    if (status?.value !== StatusCodes.Good.value && text !== 'OK' && text !== 'Good (0x00000000)') {
      throw new Error(`OPC UA 写入失败：${text}`)
    }
  }

  /**
   * 方法调用（OPC UA Call Service）。对应 Kotlin `NodeDeviceSession.invoke`：
   * 按 objectAddress / methodAddress 解析 NodeId，逐个把入参推成 Variant，
   * 一次 call 拿回结果；每个入参的结果码也要检查，不能只看整体 statusCode。
   */
  async invoke(request: DeviceInvocation): Promise<DeviceInvocationResult> {
    const session = this.requireSession()
    if (request.objectAddress.trim() === '' || request.methodAddress.trim() === '') {
      throw new Error('OPC UA 方法调用缺少 objectAddress 或 methodAddress')
    }
    const result = await session.call({
      objectId: resolveNodeId(request.objectAddress),
      methodId: resolveNodeId(request.methodAddress),
      inputArguments: request.arguments.map((arg) => new Variant(argumentVariantOptions(arg))),
    })
    const status = statusText(result.statusCode)
    if (result.statusCode?.value !== StatusCodes.Good.value && status !== 'OK' && status !== 'Good (0x00000000)') {
      throw new Error(`OPC UA 方法调用失败：${status}`)
    }
    // 入参逐个结果码：任一个非 Good 就报出下标与原因，避免「整体成功但参数被拒」被吞掉。
    const badIndex = result.inputArgumentResults?.findIndex(
      (code) => code !== undefined && code.value !== StatusCodes.Good.value,
    )
    if (badIndex !== undefined && badIndex >= 0) {
      const code = result.inputArgumentResults![badIndex]!
      throw new Error(`OPC UA 方法第 ${badIndex} 个入参未被接受：${statusText(code)}`)
    }
    return {
      quality: 'OK',
      outputs: (result.outputArguments ?? []).map((variant) => neutralValue(variant?.value)),
    }
  }

  /**
   * 结构化事件订阅（OPC UA EventNotifier）。只对支持事件的服务器/节点有效，
   * 失败向上抛出；返回的取消函数只终止本次监控项，并由运行时在任务退出时调用。
   */
  async subscribeEvents(
    subscription: DeviceEventSubscription,
    onEvent: (event: DeviceEvent) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<DeviceEventSubscriptionHandle> {
    if (abortRequested(signal)) return idleEventSubscription()
    const subscriptions = this.requireSubscriptions()
    const pending = subscriptions.subscribeEvents(subscription, onEvent)
    if (signal === undefined) return await pending
    // 建订可能与取消同时发生：服务端无响应时不能只靠监控项创建自己超时。
    let onAbort = (): void => undefined
    const aborted = new Promise<{ readonly cancelled: true }>((resolve) => {
      onAbort = (): void => resolve({ cancelled: true })
      signal.addEventListener('abort', onAbort, { once: true })
    })
    let outcome:
      | { readonly cancelled: true }
      | { readonly cancelled: false; readonly handle: DeviceEventSubscriptionHandle }
    try {
      outcome = await Promise.race([
        pending.then((handle) => ({ cancelled: false as const, handle })),
        aborted,
      ])
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
    if (outcome.cancelled === true) {
      // 建订可能仍在进行；等它完成后终止监控项，避免取消之后留下一条订阅。
      void pending.then(
        (handle) => handle.cancel().catch(() => undefined),
        () => undefined,
      )
      return idleEventSubscription()
    }
    const handle = outcome.handle
    // 建订完成后、调用方拿到句柄前取消：立刻终止刚建立的监控项。
    if (abortRequested(signal)) {
      await handle.cancel()
      return idleEventSubscription()
    }
    return handle
  }

  isConnected(): boolean {
    return this.connected
      && !this.closed
      && !this.remoteUnavailable
      && (this.subscriptions?.isOperational() ?? false)
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.connected = false
    const subscriptions = this.subscriptions
    this.subscriptions = undefined
    await subscriptions?.dispose().catch(() => undefined)
    await this.session?.close().catch(() => undefined)
    await this.client?.disconnect().catch(() => undefined)
    this.session = undefined
    this.client = undefined
  }

  private requireSubscriptions(): OpcUaSubscriptionManager {
    this.requireSession()
    const subscriptions = this.subscriptions
    if (subscriptions === undefined) throw new Error('OPC UA 会话尚未连接')
    return subscriptions
  }

  private requireSession(): ClientSession {
    if (this.closed || this.session === undefined) throw new Error('设备会话已关闭')
    if (this.remoteUnavailable) throw new Error('OPC UA 远端链路已断开')
    return this.session
  }

  /**
   * 客户端级断链监听。
   *
   * `connection_lost` 是 node-opcua 在 secure channel 断开时发的权威信号；
   * `connection_reestablished` 只有在 `maxRetry > 0` 时才会出现，当前配置不会
   * 自愈，所以只标记不可用，由上层重建。
   */
  private watchClient(client: OPCUAClient): void {
    client.on('connection_lost', () => {
      this.remoteUnavailable = true
      this.connected = false
    })
  }

  /**
   * 会话级关闭/保活失败监听。
   *
   * `session_closed` 包括服务端主动关闭与超时；`keepalive_failure` 是保活请求
   * 失败后 node-opcua 自己认为网络中断。两者任一出现都应让本地会话作废。
   */
  private watchSession(session: ClientSession): void {
    session.on('session_closed', () => {
      this.remoteUnavailable = true
      this.connected = false
    })
    session.on('keepalive_failure', () => {
      this.remoteUnavailable = true
      this.connected = false
    })
  }
}

/** 建链阶段就被取消时的空事件句柄：没有留下监控项。 */
function idleEventSubscription(): DeviceEventSubscriptionHandle {
  return {
    cancel: async () => undefined,
    closed: Promise.resolve(),
  }
}

/** 未显式配置证书目录时的临时 PKI 路径：由调用方/环境提供，避免写死在编译虚拟路径。 */
function ephemeralPki(): string {
  const base = process.env.OPCUA_PKI_DIR ?? process.env.TMPDIR ?? process.env.TEMP
  if (base === undefined || base === '') {
    throw new Error('未配置 client-keystore，且环境没有 TMPDIR/TEMP/OPCUA_PKI_DIR 可用作临时证书目录')
  }
  return `${base.replace(/[\\/]$/, '')}/opcua-device-client-pki`
}
