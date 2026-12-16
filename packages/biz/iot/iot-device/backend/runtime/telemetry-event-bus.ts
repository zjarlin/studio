/**
 * 遥测采集事件总线（进程内）：`RuntimeTelemetryStore.append()` 与
 * `appendObservedEvent()` 成功落库后各发一条事件，规则引擎据此实现 `EVENT` 触发模式。
 *
 * 只用 Set + 同步回调，不带定时器也不持有 Db：采集 worker 在独立进程里运行时，
 * 事件只在**本进程**可见；多实例部署由各实例各自消费自己的采集事件，规则执行
 * 的幂等键（rule_code + device + ACTIVE 告警）负责兜底重复。
 *
 * 与 `iot-alert` 的 `socket-event-bus.ts` 同一取舍：emit 端没有订阅者时是 no-op，
 * 单个监听器抛错不能回滚已经写进 latest / history / observed_event 的样本。
 */
export interface TelemetrySampleEvent {
  /**
   * 持久派发头 `iot_rule_telemetry_dispatch.id` 的十进制原文。
   *
   * 写库事务内生成并随提交返回；实时总线与补扫携带同一个编号，规则侧据此
   * 对「派发批次 × 规则版本」做持久 claim。缺省只用于不经过采集写库的旧调用。
   */
  readonly dispatchId?: string
  /** `iot_node.id`；规则执行按图节点定位设备，与 `scope.targets[].deviceIds` 同口径。 */
  readonly nodeId: string
  readonly deviceId: string
  /** 节点租户的十进制文本；19 位编号不能经过 JS number。 */
  readonly tenantId: string | null
  /** 本批实际写入 latest 的点位标识；对应事实码 `device.telemetry.<identifier>`。 */
  readonly identifiers: readonly string[]
  /**
   * 本批已提交的样本快照。旧协议推送接入写的是 `iot_telemetry_latest`，规则引擎的
   * 当前值查询只读聚合 latest；携带快照后，本次 `EVENT` 执行使用这份值，不会
   * 触发规则却读回空事实或另一条管道的旧值。
   *
   * 轮询采集写完聚合 latest 后不填此字段，派发器仍按既有当前值查询读取。
   */
  readonly samples?: readonly TelemetrySampleValue[] | undefined
  readonly atMillis: number
}

/** 一个已提交点位的最新样本，形状与规则求值器的 JSON 值口径一致。 */
export interface TelemetrySampleValue {
  readonly identifier: string
  readonly value: unknown
  readonly quality: string
  readonly sourceTimeMillis?: number | null | undefined
  readonly error?: string | null | undefined
}

/**
 * 一条已提交的采集事件。
 *
 * 只在 `appendObservedEvent()` 的事务提交且守卫通过后发出；schema 校验失败、
 * 装配改版/停用/归档、取消均不产生该事件。字段全部取自同一事务的写入结果，
 * 调用方不能拿采集视图里的旧副本替代。
 */
export interface ObservedEventCommitted {
  /** `iot_observed_event.id` 的十进制文本；19 位编号不经过 JS number。 */
  readonly eventId: string
  /** `iot_node.id`；规则执行按图节点定位设备。 */
  readonly nodeId: string
  readonly deviceId: string
  /** `iot_node.tenant_id` 的十进制文本；19 位编号保持字符串。 */
  readonly tenantId: string | null
  readonly key: string
  readonly source: string
  /** MQTT 实际命中的主题；没有主题概念的协议与旧事件省略该键。 */
  readonly sourceChannel?: string
  /** 协议事件源时间；缺失时为 `null`，与接收时间不是同一个概念。 */
  readonly sourceTimeMillis: number | null
  /** 数据库写入行的接收时间，取自 `INSERT ... RETURNING received_at`。 */
  readonly receivedAtMillis: number
  readonly data: unknown
}

/**
 * 设备连接状态跃迁事件。与遥测批次、原生事件分开：状态是设备级实体属性，
 * 不绑定具体点位；只有旧状态与新状态不同（上线/离线/心跳丢失切换）时才发出。
 */
export interface DeviceStatusChangeEvent {
  /** `iot_node.id`；规则执行按图节点定位设备。 */
  readonly nodeId: string
  readonly deviceId: string
  /** 节点租户的十进制文本；19 位编号不经过 JS number。 */
  readonly tenantId: string | null
  /** 跃迁前的连接状态（ONLINE/OFFLINE/HEARTBEAT_LOST/DATA_ABNORMAL/UNKNOWN）。 */
  readonly oldStatus: string
  /** 跃迁后的连接状态。 */
  readonly newStatus: string
  readonly atMillis: number
}

type TelemetryListener = (event: TelemetrySampleEvent) => void
type ObservedListener = (event: ObservedEventCommitted) => void
type StatusChangeListener = (event: DeviceStatusChangeEvent) => void

const telemetryListeners = new Set<TelemetryListener>()
const observedListeners = new Set<ObservedListener>()
const statusChangeListeners = new Set<StatusChangeListener>()

/** 采集落库成功后调用；无订阅者时不做任何事。 */
export function emitTelemetrySampleEvent(event: TelemetrySampleEvent): void {
  for (const listener of [...telemetryListeners]) {
    try {
      listener(event)
    } catch {
      // 下游规则执行失败不能影响采集循环；由订阅方自己记录日志。
    }
  }
}

export function subscribeTelemetrySampleEvents(listener: TelemetryListener): () => void {
  telemetryListeners.add(listener)
  return () => telemetryListeners.delete(listener)
}

/** 事件落库提交后调用；无订阅者时不做任何事。 */
export function emitObservedEventCommitted(event: ObservedEventCommitted): void {
  for (const listener of [...observedListeners]) {
    try {
      listener(event)
    } catch {
      // 下游规则执行失败不能让已经提交的事件被误认为未发生；由订阅方记录日志。
    }
  }
}

export function subscribeObservedEventCommitted(listener: ObservedListener): () => void {
  observedListeners.add(listener)
  return () => observedListeners.delete(listener)
}

/** 仅供测试夹具清理订阅表，生产代码不调用。 */
export function clearTelemetrySampleListeners(): void {
  telemetryListeners.clear()
}

/** 设备状态跃迁后调用；无订阅者时不做任何事。 */
export function emitDeviceStatusChangeEvent(event: DeviceStatusChangeEvent): void {
  for (const listener of [...statusChangeListeners]) {
    try {
      listener(event)
    } catch {
      // 下游规则执行失败不能影响采集循环；由订阅方自己记录日志。
    }
  }
}

export function subscribeDeviceStatusChangeEvents(listener: StatusChangeListener): () => void {
  statusChangeListeners.add(listener)
  return () => statusChangeListeners.delete(listener)
}

/** 仅供测试夹具清理订阅表，生产代码不调用。 */
export function clearDeviceStatusChangeListeners(): void {
  statusChangeListeners.clear()
}

/** 仅供测试夹具清理订阅表，生产代码不调用。 */
export function clearObservedEventListeners(): void {
  observedListeners.clear()
}
