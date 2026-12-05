/**
 * 订阅型设备客户端契约：MQTT / OPC UA 这类非寄存器、带订阅通道的协议。
 *
 * plc4x-ts 的 `PlcSession` 是严格一问一答（`transact(frame, parser)`），没有订阅
 * 通道，所以这两种协议不塞进那个驱动模型。这里只定义调用方真正需要的能力：
 * 按连接建会话、按点位地址读/写、批量读、关闭。
 *
 * `DeviceReading.quality` 与平台 `PropertySample` 用同一套字符串口径（OK /
 * NO_DATA / RETAINED / STALE / INVALID_VALUE / 具体错误码），但本包不认识
 * `PropertySample` 类型——样本适配由业务包完成。
 *
 * INVOKE / EVENTS 是**独立的可选能力**：只有支持的协议（OPC UA）才实现
 * `DeviceInvokable` / `DeviceEventSource`，分别用 `supportsInvoke()` / `supportsEvents()`
 * 类型守卫探测。DeviceSession 本身保持最小集，不因为某一个协议多了能力就给所有协议
 * 加空方法。
 */
/** 订阅型点位的一次读取结果；`quality` 与平台 `PropertySample` 同口径。 */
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

/** 事件订阅的声明：事件源节点地址 + 按声明顺序映射的字段名（空则用协议缺省集）。 */
export interface DeviceEventSubscription {
  readonly address: string
  readonly fields: readonly string[]
}

/** 一次结构化事件；`data` 的键对应订阅时声明的字段名。 */
export interface DeviceEvent {
  readonly data: Record<string, unknown>
  /** 协议提供的事件时间；缺失时落库侧保持 `source_time` 为 NULL，不用接收时间顶替。 */
  readonly sourceTimeMillis?: number
}

/** 可选能力：结构化事件订阅。协议包应返回可重复调用的取消函数。 */
export interface DeviceEventSource {
  subscribeEvents(
    subscription: DeviceEventSubscription,
    onEvent: (event: DeviceEvent) => void | Promise<void>,
  ): Promise<() => Promise<void>>
}

/** 类型守卫：会话是否支持结构化事件订阅。 */
export function supportsEvents(session: DeviceSession): session is DeviceSession & DeviceEventSource {
  return typeof (session as DeviceSession & Partial<DeviceEventSource>).subscribeEvents === 'function'
}
