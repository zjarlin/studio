/**
 * OPC UA 设备会话：实现通用 DeviceSession 最小集（connect / subscribe / read /
 * write / isConnected / close），并额外实现两个可选能力：INVOKE（Call Service）
 * 与 EVENTS（EventNotifier 订阅）。OBSERVE 的变化由 `values()` 产出。
 * `subscribe(addresses)` 仍建立 Value 监控，`read()` 优先取订阅缓存。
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
  DeviceEventTypeBrowseOptions,
  DeviceEventTypeNode,
  DeviceEventTypeSource,
  DeviceInvokable,
  DeviceInvocation,
  DeviceInvocationResult,
} from '../../shared/device/index.ts'
import type { DeviceEventSubscriptionHandle } from '../../shared/device/contract.ts'
import { OPCUAClient, AttributeIds, TimestampsToReturn, StatusCodes, MessageSecurityMode } from 'node-opcua-client'
import type { ClientSession } from 'node-opcua-client'
import { resolveNodeId } from 'node-opcua-nodeid'
import { Variant } from 'node-opcua-variant'
import { DataValue } from 'node-opcua-data-value'
import { OPCUACertificateManager } from 'node-opcua-certificate-manager'
import { parseOpcUaConnection, POLICY_URIS, type OpcUaSecuritySettings } from '../../shared/opcua/security-settings.ts'
import { neutralValue, variantOptionsFor, argumentVariantOptions, type NodeValue } from '../../shared/opcua/node-values.ts'
import type { OpcUaCertificateStore } from '../../shared/opcua/certificate-store.ts'
import { preparePki } from './opcua-certificates.ts'
import { OpcUaSubscriptionManager } from './opcua-subscription.ts'
import { browseOpcUaEventTypes } from './opcua-event-type-browser.ts'
import { browseOpcUaChildren, type OpcUaBrowseNode } from './opcua-node-browser.ts'

function statusText(status: { toString(): string } | undefined): string {
  return status?.toString() ?? 'OK'
}

/** 读 `aborted` 走函数边界：`await` 期间信号可能变化，不能被 TS 的收窄固定成 false。 */
function abortRequested(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true
}

/**
 * 建链所需的 OPC UA 客户端最小面。
 *
 * `connect()` 在每步 `await` 之后都要复检关闭请求，迟到的 `createSession()`
 * 结果必须由本次建链自己关掉。把这段生命周期放进会话本身无法用真实服务器
 * 稳定复现「关闭恰好落在 createSession 落定之后」，因此客户端创建收成一个
 * 可注入的工厂；生产入口仍然只传默认值。
 */
export interface OpcUaClientLike {
  connect(endpointUrl: string): Promise<void>
  getEndpoints(): Promise<readonly { readonly securityPolicyUri?: string; readonly securityMode?: number }[]>
  createSession(): Promise<ClientSession>
  disconnect(): Promise<void>
  on(event: 'connection_lost', handler: () => void): unknown
}

/** 建链阶段超时与现场配置错误分开，便于日志指出卡在哪个 OPC UA 操作。 */
class OpcUaOperationTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OpcUaOperationTimeoutError'
  }
}

export class OpcUaSession implements DeviceSession, DeviceInvokable, DeviceEventSource, DeviceEventTypeSource {
  private client: OpcUaClientLike | undefined
  private session: ClientSession | undefined
  private subscriptions: OpcUaSubscriptionManager | undefined
  private readonly settings: OpcUaSecuritySettings
  private readonly operationTimeoutMs: number
  /** 关闭只触发一次；建链中的每个协议步骤都与它竞速，挂起的 connect 不能拖住停机。 */
  private readonly closeSignal = new AbortController()
  private connected = false
  private closed = false
  /**
   * 建链 / 关闭共用的生命周期闸门。
   *
   * 只检查 `closed` 布尔值挡不住「`connect()` 正在 await、`close()` 先返回」：
   * 迟到的建链会把 session 与订阅管理器重新写回对象，而第二次 `close()` 又因
   * `closed === true` 直接返回，资源永远不释放。所有建链步骤串行在这条链上，
   * 每个 await 之后重新检查关闭请求，并显式清理本次创建的 client 与 session。
   */
  private lifecycle: Promise<void> = Promise.resolve()
  /**
   * 远端链路已被客户端观测到断开或会话被服务端关闭。
   *
   * node-opcua 的重连策略设为 `maxRetry: 0`，不会自愈；这个标志让
   * `isConnected()` 不再只信本地建链时的布尔值，采集 worker 下一轮就能看到
   * 失效并走 `close()` + `ensure()` 重建。
   */
  private remoteUnavailable = false

  constructor(
    connection: DeviceConnectionLike,
    timeoutMs: number,
    private readonly certificateStore?: OpcUaCertificateStore,
    /** 仅测试注入：默认仍走 `OPCUAClient.create`，生产调用方不传。 */
    private readonly clientFactory?: (
      options: Readonly<Record<string, unknown>>,
    ) => OpcUaClientLike,
  ) {
    // 连接串解析与显式参数使用同一现场超时；调用方没有给正值时才退回连接默认值。
    this.settings = parseOpcUaConnection(connection.connectionString, connection.timeoutMillis)
    this.operationTimeoutMs = timeoutMs > 0 ? timeoutMs : this.settings.timeoutMillis
  }

  async connect(): Promise<void> {
    if (this.connected && this.session !== undefined) return
    if (this.closed) throw new Error('设备会话已关闭')
    const connecting = this.lifecycle.then(async () => await this.connectOnce())
    this.lifecycle = connecting.catch(() => undefined)
    return await connecting
  }

  private async connectOnce(): Promise<void> {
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
    const pki = await this.withinDeadline(
      preparePki(s, this.certificateStore, ephemeralPki),
      '准备证书',
    )
    // preparePki 会读写证书目录，可能等待文件系统；关闭请求在它期间到达时不应再建链。
    this.throwIfCloseRequested()
    const clientOptions: Record<string, unknown> = {
      // 编译产物里 endpointMustExist:true 会报 End point must exist，故设 false 自行匹配。
      endpointMustExist: false,
      securityPolicy: POLICY_URIS[s.policy],
      securityMode: wantedMode,
      // timeoutMillis 是单次建链/读写的等待上限，常见只有几秒。会话超时是服务端
      // 在多久没有客户端请求后作废会话，不能跟操作超时共用；过短会在关闭订阅时
      // 撞上 BadSessionInvalid，并触发 node-opcua 的会话修复。
      requestedSessionTimeout: Math.max(s.timeoutMillis, 60_000),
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

    const client = (this.clientFactory ?? defaultClientFactory)(clientOptions)
    this.client = client
    try {
      this.watchClient(client)
      await this.withinDeadline(
        client.connect(s.endpointUrl),
        '建立连接',
        async () => await client.disconnect(),
      )
      this.throwIfCloseRequested()
      await this.assertEndpointMatches(s, wantedMode)
      this.throwIfCloseRequested()
      const creating = client.createSession()
      let session: ClientSession
      try {
        session = await this.withinDeadline(creating, '创建会话')
      } catch (error) {
        // 超时/关闭先让调用方结束，但服务端仍可能稍后返回一个 ClientSession；
        // 那个迟到对象从未交给会话字段，必须在这里自行关闭，否则会永久泄漏。
        void creating.then(
          async (late) => await late.close().catch(() => undefined),
          () => undefined,
        )
        throw error
      }
      // 关闭可能恰好发生在 createSession 落定之后：这个 session 从未交给调用方，
      // 必须在这里自己关掉，不能靠第二次 close()（它会因 closed 已置位而直接返回）。
      if (this.closed) {
        await session.close().catch(() => undefined)
        throw new Error('设备会话已关闭')
      }
      this.session = session
      this.watchSession(session)
      this.subscriptions = new OpcUaSubscriptionManager(session)
      this.connected = true
    } catch (error) {
      // 失败路径也要释放本次建链已经拿到的资源：subscription 先终止，再关 session，
      // 最后断开 client。引用只在仍指向本次 client 时清理，避免误伤后续重建。
      this.connected = false
      const subscriptions = this.subscriptions
      const session = this.session
      this.subscriptions = undefined
      this.session = undefined
      await subscriptions?.dispose().catch(() => undefined)
      await session?.close().catch(() => undefined)
      await client.disconnect().catch(() => undefined)
      if (this.client === client) this.client = undefined
      throw error
    }
  }

  /** 建链每个 await 之后复检：工厂创建前收到的关闭请求必须让本次建链失败。 */
  private throwIfCloseRequested(): void {
    if (this.closed) throw new Error('设备会话已关闭')
  }

  /**
   * 端点精确匹配（PoC 门禁3）：拿 getEndpoints 结果与配置的 policy/mode 比对，
   * 找不到就抛错，绝不因为找不到而降级到 None 明文链路。
   */
  private async assertEndpointMatches(s: OpcUaSecuritySettings, wantedMode: number): Promise<void> {
    const client = this.client
    if (client === undefined) return
    const endpoints = await this.withinDeadline(client.getEndpoints(), '读取端点')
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

  /** 监控项变化流。会话还没连上时直接失败，不返回空迭代。 */
  values(addresses: readonly string[]): AsyncIterable<{ address: string, reading: DeviceReading }> {
    return this.requireSubscriptions().watch(addresses)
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
      // 建订可能仍在进行。返回的句柄必须让调用方仍能等到迟到清理结束：
      // 只返回一个已落定的空句柄，调用方以为「一切都收干净了」，而实际上
      // CreateMonitoredItems 还在服务端排队，随后会留下一条无人消费的订阅。
      const settled = pending.then(
        (handle) => handle.cancel().catch(() => undefined),
        () => undefined,
      )
      return {
        cancel: async () => await settled,
        closed: settled,
      }
    }
    const handle = outcome.handle
    // 建订完成后、调用方拿到句柄前取消：立刻终止刚建立的监控项。
    if (abortRequested(signal)) {
      await handle.cancel()
      return idleEventSubscription()
    }
    return handle
  }

  /** 浏览 BaseEventType 子树；浏览复用当前采集会话，不另建连接。 */
  async browseEventTypes(
    options: DeviceEventTypeBrowseOptions = {},
  ): Promise<DeviceEventTypeNode> {
    return await browseOpcUaEventTypes(this.requireSession(), options)
  }

  /** 浏览地址空间一层子节点；缺省从 ObjectsFolder 开始。 */
  async browseNodes(address = 'i=85'): Promise<readonly OpcUaBrowseNode[]> {
    return await browseOpcUaChildren(this.requireSession(), address)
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
    // 先唤醒建链中的协议等待；connectOnce 的 catch 会断开已经创建的 client。
    const closing = this.lifecycle.then(async () => await this.closeOnce())
    this.lifecycle = closing.catch(() => undefined)
    this.closeSignal.abort()
    // 最后一道停机上界：即使证书目录或协议 disconnect 自身卡住，close() 也不能永久挂住。
    await settleAtMost(closing, this.operationTimeoutMs)
  }

  /**
   * 给建链阶段一个与配置一致的硬上界，同时允许 close() 立即打断等待。
   * 底层 Promise 无法真正取消时，迟到结果由调用方提供的回调清理。
   */
  private async withinDeadline<T>(
    pending: Promise<T>,
    stage: string,
    onLateValue?: (value: T) => Promise<void>,
  ): Promise<T> {
    if (this.closed) throw new Error('设备会话已关闭')
    let timer: ReturnType<typeof setTimeout> | undefined
    let onClose!: () => void
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new OpcUaOperationTimeoutError(`OPC UA ${stage}超时（${this.operationTimeoutMs}ms）`))
      }, this.operationTimeoutMs)
      if (typeof timer === 'object' && timer !== null) (timer as { unref?: () => void }).unref?.()
    })
    const closing = new Promise<never>((_resolve, reject) => {
      onClose = (): void => reject(new Error('设备会话已关闭'))
      this.closeSignal.signal.addEventListener('abort', onClose, { once: true })
    })
    try {
      return await Promise.race([pending, timeout, closing])
    } catch (error) {
      if (onLateValue !== undefined) {
        void pending.then(onLateValue, () => undefined).catch(() => undefined)
      }
      throw error
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      this.closeSignal.signal.removeEventListener('abort', onClose)
    }
  }

  private async closeOnce(): Promise<void> {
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
  private watchClient(client: OpcUaClientLike): void {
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

/** 生产默认客户端：只在这里碰 `OPCUAClient.create` 的泛型细节。 */
function defaultClientFactory(options: Readonly<Record<string, unknown>>): OpcUaClientLike {
  return OPCUAClient.create(options as never) as unknown as OpcUaClientLike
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

/** 停机等待上限：超时只释放调用方，迟到清理仍在后台完成。 */
function settleAtMost(pending: Promise<unknown>, millis: number): Promise<void> {
  if (!Number.isFinite(millis) || millis <= 0) return Promise.resolve()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, millis)
    if (typeof timer === 'object' && timer !== null) (timer as { unref?: () => void }).unref?.()
  })
  return Promise.race([pending.then(() => undefined, () => undefined), timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}
