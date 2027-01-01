/**
 * 设备客户端契约：采集模块的统一抽象（数据面）。
 *
 * 所有协议（MQTT / OPC UA / IEC104 这类带订阅通道的会话型协议，以及 plc4x-ts 的
 * 一问一答寄存器协议 Modbus / S7 / MC / FINS——由 `backend/plc-adapter.ts` 适配进
 * 同一个 `DeviceSession`）都实现这份契约。这里只定义调用方真正需要的能力：
 * 按连接建会话、按点位地址读/写、批量读、关闭；扩展能力（调用/事件/帧/写回执）
 * 做成独立的可选能力接口。
 *
 * `DeviceReading.quality` 与平台 `PropertySample` 用同一套字符串口径（OK /
 * NO_DATA / RETAINED / STALE / INVALID_VALUE / 具体错误码），但本包不认识
 * `PropertySample` 类型——样本适配由业务包完成。
 *
 * INVOKE / EVENTS / FRAMES 是**独立的可选能力**：只有支持的协议才实现
 * `DeviceInvokable` / `DeviceEventSource` / `DeviceFrameSource`，分别用
 * `supportsInvoke()` / `supportsEvents()` / `supportsFrames()` 类型守卫探测。
 * DeviceSession 本身保持最小集，不因为某一个协议多了能力就给所有协议加空方法。
 *
 * FRAMES 与 EVENTS 是两件事：EVENTS 是协议归一后的结构化事件（字段名由订阅声明
 * 决定，OPC UA 原生 EventNotification 走这条），FRAMES 是未解码的原始报文
 * （MQTT 的每条 PUBLISH、通道主题与字节载荷，编解码由入站服务决定）。把原始帧塞进
 * `DeviceEventSource` 会让事件绑定运行时误以为「这条连接支持结构化事件」。
 */
/** 点位的一次读取结果（所有协议共用）；`quality` 与平台 `PropertySample` 同口径。 */
export interface DeviceReading {
  readonly value: unknown
  readonly rawValue: unknown
  readonly quality: string
  readonly sourceTimeMillis?: number
  readonly error?: string
}

/** 一条现场连接对应的设备会话。 */
export interface DeviceSession {
  /** 建链；重复调用必须幂等。 */
  connect(): Promise<void>
  /** 订阅点位；失败要抛错，不让上层拿到永远 NO_DATA 的假成功。 */
  subscribe(addresses: readonly string[]): Promise<void>
  /** 按地址批量读；返回顺序与入参一致。 */
  read(addresses: readonly string[]): Promise<readonly DeviceReading[]>
  /** 按地址写；`value` 是已经过业务侧逆换算的值。 */
  write(address: string, value: unknown): Promise<void>
  /** 链路是否可用；false 时运行时会重建会话。 */
  isConnected(): boolean
  close(): Promise<void>
}

/** 能创建某类协议会话的客户端；按平台 driverId 匹配。 */
export interface DeviceClient {
  readonly driverIds: readonly string[]
  /** 该客户端创建的会话是否支持服务端方法调用；缺省 false。 */
  readonly supportsInvoke?: boolean
  /** 该客户端创建的会话是否支持结构化事件订阅；缺省 false。 */
  readonly supportsEvents?: boolean
  /** 该客户端创建的会话是否支持浏览协议原生事件类型；缺省 false。 */
  readonly supportsEventTypeBrowse?: boolean
  /** 该客户端创建的会话是否支持原始帧流；缺省 false。 */
  readonly supportsFrames?: boolean
  /** 该客户端创建的会话是否支持地址扫描；缺省 false。 */
  readonly supportsAddressScan?: boolean
  createSession(connection: DeviceConnectionLike, timeoutMs: number): DeviceSession
}

/** 创建会话所需的最小连接信息；不把业务装配契约拖进协议层。 */
export interface DeviceConnectionLike {
  readonly id?: string
  readonly name: string
  readonly driverId: string
  readonly protocolCode: string
  readonly connectionString: string
  readonly timeoutMillis: number
}

/** 一次服务端方法调用（OPC UA Call Service）的请求。 */
export interface DeviceInvocation {
  readonly objectAddress: string
  readonly methodAddress: string
  readonly arguments: readonly unknown[]
}

/** 一次方法调用的结果；`outputs` 是服务端 outputArguments 归一后的值。 */
export interface DeviceInvocationResult {
  readonly quality: string
  readonly outputs: readonly unknown[]
}

/** 可选能力：服务端方法调用。与 DeviceSession 分开声明，让不支持的协议根本不出现 invoke 方法。 */
export interface DeviceInvokable {
  invoke(request: DeviceInvocation): Promise<DeviceInvocationResult>
}

/** 类型守卫：会话是否实现了方法调用能力。 */
export function supportsInvoke(session: DeviceSession): session is DeviceSession & DeviceInvokable {
  return typeof (session as DeviceSession & Partial<DeviceInvokable>).invoke === 'function'
}

/** 带设备回执的写入结果；发布失败仍以异常抛出，不伪装成 OK。 */
export interface DeviceWriteResult {
  readonly quality: 'OK' | 'TIMED_OUT'
  readonly error?: string
}

/** 写入回执选项：`ackAddress` 是设备应答主题；超时缺省由协议连接参数决定。 */
export interface DeviceWriteAckOptions {
  readonly ackAddress: string
  readonly timeoutMs?: number
}

/** 可选能力：写入后等待设备回执。`write()` 本身不因此改变语义。 */
export interface DeviceWriteAcknowledged {
  writeAndWait(address: string, value: unknown, options: DeviceWriteAckOptions): Promise<DeviceWriteResult>
}

/** 类型守卫：会话是否支持写入回执。 */
export function supportsWriteAck(
  session: DeviceSession,
): session is DeviceSession & DeviceWriteAcknowledged {
  return typeof (session as DeviceSession & Partial<DeviceWriteAcknowledged>).writeAndWait === 'function'
}

/**
 * 事件订阅的声明：事件源节点地址 + 按声明顺序映射的字段名（空则用协议缺省集）。
 *
 * `onDiscard` 是可选的单帧诊断旁路：协议把某一帧判定为不能产生事件时报告原因。
 * 它不参与订阅身份，也不改变交付语义；不支持的协议可以忽略。协议实现必须吞掉
 * 该回调抛出的错误，不能因为诊断写入失败而中断后续事件。
 */
export interface DeviceEventSubscription {
  readonly address: string
  readonly fields: readonly string[]
  /**
   * 协议原生事件类型筛选；缺省或空数组表示不限制。
   *
   * OPC UA 把它解释成 EventType NodeId 列表，用 EventFilter 的 OfType 子句过滤。
   * 没有类型维度的协议必须拒绝非空值，不能忽略后继续交付全部事件。
   */
  readonly eventTypes?: readonly string[]
  readonly onDiscard?: (reason: string) => void
}

/** 一次结构化事件；`data` 的键对应订阅时声明的字段名。 */
export interface DeviceEvent {
  readonly data: Record<string, unknown>
  /** 协议提供的事件时间；缺失时落库侧保持 `source_time` 为 NULL，不用接收时间顶替。 */
  readonly sourceTimeMillis?: number
  /**
   * 产生该事件的实际协议主题或通道名。
   *
   * MQTT 通配订阅必须保留实际命中的主题；OPC UA 等没有主题概念的协议可省略。
   */
  readonly channel?: string
}

/**
 * 一次事件订阅的句柄。
 *
 * `closed` 表示这条订阅在协议侧已经不能再交付事件。它与连接级健康状态不是
 * 一回事：同一条连接上的点位轮询先重建了失效会话时，连接会重新变成健康，
 * 但旧订阅仍绑在旧会话上。采集任务必须看这里，不能只看 `isConnected()`。
 */
export interface DeviceEventSubscriptionHandle {
  /** 停止订阅并等待协议侧清算；幂等。 */
  cancel(): Promise<void>
  /** 订阅终止时落定；正常取消也视为终止，不再重抛。 */
  readonly closed: Promise<void>
}

/**
 * 当前装配下无法通过重试修复的事件配置错误。
 *
 * 典型来源是 NodeId 指向不存在节点、EventNotifier 不可读或事件过滤子句被服务端
 * 拒绝。采集 worker 收到该错误后应停止这条绑定，等装配改版后再重新建订。
 */
export class DeviceEventConfigurationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'DeviceEventConfigurationError'
  }
}

/** 跨协议统一判断事件配置错误；普通网络与超时错误仍走退避重试。 */
export function isDeviceEventConfigurationError(error: unknown): error is DeviceEventConfigurationError {
  return error instanceof DeviceEventConfigurationError
}

/** 可选能力：结构化事件订阅。 */
export interface DeviceEventSource {
  /**
   * `signal` 是调用方的生命周期信号。协议在**建订阶段**收到取消时必须立刻结束
   * 并按取消返回，而不是等 Broker / 服务端超时；建订完成后再取消仍以返回的
   * 句柄为准。
   *
   * 取消必须让 `closed` 落定。正常取消、协议侧流结束与远端终止都只走一次清理，
   * 调用方可以安全地重复调用 `cancel()`。
   */
  subscribeEvents(
    subscription: DeviceEventSubscription,
    onEvent: (event: DeviceEvent) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<DeviceEventSubscriptionHandle>
}

/** 类型守卫：会话是否支持结构化事件订阅。 */
export function supportsEvents(session: DeviceSession): session is DeviceSession & DeviceEventSource {
  return typeof (session as DeviceSession & Partial<DeviceEventSource>).subscribeEvents === 'function'
}

/** 一次事件类型浏览的可选范围；缺省由协议给出安全上限。 */
export interface DeviceEventTypeBrowseOptions {
  /**
   * 类型树根节点。OPC UA 缺省为 `i=2041`（BaseEventType）。
   *
   * 允许指定厂商类型根，仍只会沿协议的类型继承关系向下浏览。
   */
  readonly rootAddress?: string
  readonly maxDepth?: number
  readonly maxNodes?: number
}

/** 协议原生事件类型树节点；`children` 按协议层级展开。 */
export interface DeviceEventTypeNode {
  readonly nodeId: string
  readonly browseName: string
  readonly displayName: string
  readonly children: readonly DeviceEventTypeNode[]
  /** 根节点可能因深度或节点数上限未展开完整时为 true。 */
  readonly truncated?: boolean
}

/** 可选能力：浏览协议原生事件类型。与事件订阅分开，避免不支持浏览的协议出现空方法。 */
export interface DeviceEventTypeSource {
  browseEventTypes(options?: DeviceEventTypeBrowseOptions): Promise<DeviceEventTypeNode>
}

/** 类型守卫：会话是否支持浏览原生事件类型。 */
export function supportsEventTypeBrowse(
  session: DeviceSession,
): session is DeviceSession & DeviceEventTypeSource {
  return typeof (session as DeviceSession & Partial<DeviceEventTypeSource>).browseEventTypes === 'function'
}

/**
 * 一帧未解码的原始报文。
 *
 * `channel` 是协议侧的主题/通道名（MQTT 为实际命中的主题），`attributes` 保留协议
 * 元数据（MQTT 是 `receivedAt` 与 `retained`，均为字符串，与旧 JVM 帧流同形）。
 */
export interface DeviceFrame {
  readonly channel: string
  readonly payload: Uint8Array
  readonly attributes: Record<string, string>
}

/**
 * 可选能力：原始帧流。
 *
 * `frames()` 每调用一次就是一个独立消费者：只收到调用之后到达的帧，消费者之间
 * 互不覆盖。返回的可迭代对象在被 `return()`/`throw()` 取消时必须释放自己的队列，
 * 并且**不能**顺手退订主题——同一条连接上通常还有点位采集在等这些主题的最新帧。
 */
export interface DeviceFrameSource {
  frames(topics: readonly string[], signal?: AbortSignal): AsyncIterable<DeviceFrame>
}

/** 一次原始帧订阅的句柄：`closed` 在协议侧流结束时落定。 */
export interface DeviceFrameSubscription {
  /** 停止消费并等待消费循环退出；幂等。 */
  cancel(): Promise<void>
  /**
   * 消费循环的终局。`failed=false` 表示协议侧流正常结束（断线/关闭），
   * `failed=true` 携带导致结束的异常（包括单帧回调抛出）。
   */
  readonly closed: Promise<{ readonly failed: false } | { readonly failed: true; readonly error: unknown }>
}

/** 类型守卫：会话是否支持原始帧流。 */
export function supportsFrames(session: DeviceSession): session is DeviceSession & DeviceFrameSource {
  return typeof (session as DeviceSession & Partial<DeviceFrameSource>).frames === 'function'
}

/** 地址扫描的可选范围；缺省由协议给出安全上限。 */
export interface DeviceAddressScanOptions {
  /** 只扫描这些地址（例如 `holding:0`、`DB1.DBW0`）；缺省由适配器按协议能力生成。 */
  readonly addresses?: readonly string[]
  /** 命中时可接受的读数类型；缺省由适配器按协议决定。 */
  readonly dataType?: string
  /** 最多探测多少个候选地址。 */
  readonly maxCandidates?: number
  /** 整次扫描最多发多少条设备请求。 */
  readonly maxRequests?: number
  /** 连续多少个候选被明确判为不存在后提前停止。 */
  readonly stopAfterMisses?: number
  /** 取消信号；触发后应尽快返回已确认的结果。 */
  readonly signal?: AbortSignal
}

/** 一次探测的状态。 */
export type DeviceAddressScanStatus = "found" | "not-found" | "unknown" | "error" | "skipped"

/** 一个地址的探测结果。 */
export interface DeviceAddressScanEntry {
  /** 驱动/协议认的地址原文。 */
  readonly address: string
  /** 给界面使用的地址文本（Modbus 类可给 `40001` 形式）。 */
  readonly label?: string
  readonly status: DeviceAddressScanStatus
  /** 命中时的读数；未命中或不确定时缺省。 */
  readonly value?: unknown
  /** 错误码或判定依据（如 `Modbus 异常 2`、`TIMEOUT`）。 */
  readonly reason?: string
}

/** 地址扫描结果。`complete=false` 表示达到预算或取消，只确认了部分候选。 */
export interface DeviceAddressScanResult {
  readonly protocol: string
  /** 取值域是否有限且已完整遍历。字符串型地址（tag 名、MQTT 主题）永远不是 true。 */
  readonly enumerable: boolean
  /** 是否扫描到了全部候选。 */
  readonly complete: boolean
  /** 这一协议能否通过“挨个试”确认地址不存在。 */
  readonly exhaustive: boolean
  readonly entries: readonly DeviceAddressScanEntry[]
  readonly found: number
  readonly tested: number
  readonly stoppedBy?: "budget" | "misses" | "aborted" | "end"
  readonly message?: string
}

/** 可选能力：地址扫描。与读/写分开，避免不支持扫描的协议出现空方法。 */
export interface DeviceAddressScanner {
  scanAddresses(options?: DeviceAddressScanOptions): Promise<DeviceAddressScanResult>
}

/** 类型守卫：会话是否支持地址扫描。 */
export function supportsAddressScan(
  session: DeviceSession,
): session is DeviceSession & DeviceAddressScanner {
  return typeof (session as DeviceSession & Partial<DeviceAddressScanner>).scanAddresses === 'function'
}
