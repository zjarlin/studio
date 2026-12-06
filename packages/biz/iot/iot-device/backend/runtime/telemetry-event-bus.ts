/**
 * 遥测采集事件总线（进程内）：`RuntimeTelemetryStore.append()` 成功落库后发一批点位，
 * 规则引擎据此实现 `EVENT` 触发模式。
 *
 * 只用 Set + 同步回调，不带定时器也不持有 Db：采集 worker 在独立进程里运行时，
 * 事件只在**本进程**可见；多实例部署由各实例各自消费自己的采集事件，规则执行
 * 的幂等键（rule_code + device + ACTIVE 告警）负责兜底重复。
 *
 * 与 `iot-alert` 的 `socket-event-bus.ts` 同一取舍：emit 端没有订阅者时是 no-op，
 * 单个监听器抛错不能回滚已经写进 latest / history 的采样。
 */
export interface TelemetrySampleEvent {
  /** `iot_node.id`；规则执行按图节点定位设备，与 `scope.targets[].deviceIds` 同口径。 */
  readonly nodeId: string
  readonly deviceId: string
  /** 节点租户的十进制文本；19 位编号不能经过 JS number。 */
  readonly tenantId: string | null
  /** 本批实际写入 latest 的点位标识；对应事实码 `device.telemetry.<identifier>`。 */
  readonly identifiers: readonly string[]
  readonly atMillis: number
}

type Listener = (event: TelemetrySampleEvent) => void

const listeners = new Set<Listener>()

/** 采集落库成功后调用；无订阅者时不做任何事。 */
export function emitTelemetrySampleEvent(event: TelemetrySampleEvent): void {
  if (listeners.size === 0) return
  for (const listener of listeners) {
    try {
      listener(event)
    } catch {
      // 下游规则执行失败不能影响采集循环；由订阅方自己记录日志。
    }
  }
}

export function subscribeTelemetrySampleEvents(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** 仅供测试夹具清理订阅表，生产代码不调用。 */
export function clearTelemetrySampleListeners(): void {
  listeners.clear()
}
