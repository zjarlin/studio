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
