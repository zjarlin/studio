/**
 * 消防网关各厂家协议共用的归一信号形状。业务插件只消费这份数据，不解析原始帧。
 * 厂家差异只在 protocolKey 与映射码表里，信号字段是同一套。
 */

export type GatewayProtocolKey = 'HX' | 'CTRL_MON'

export type FireEventType =
  | 'FIRE'
  | 'SUPERVISE'
  | 'START'
  | 'FEEDBACK'
  | 'STOP'
  | 'SHIELD'
  | 'UNSHIELD'
  | 'FAULT'
  | 'SYSTEM_FAULT'
  | 'WARN'
  | 'OFFLINE'
  | 'TEST'
  | 'DIRTY'
  | 'SELF_CHECK'
  | 'HOST_STATUS'
  | 'CONTROLLER_FAULT'
  | 'DEVICE_INFO'
  | 'HEARTBEAT'
  | 'ACK'
  | 'EVENT'

export type EventPhase = 'OCCUR' | 'RECOVER' | 'STATUS'

/** 厂家码表映射到统一事件的最小结果。 */
export interface EventMapping {
  readonly event: FireEventType
  readonly phase: EventPhase
  readonly alarm: boolean
}

export interface GatewaySignal {
  readonly protocolKey: GatewayProtocolKey
  readonly gatewayKey: string
  readonly hostNo?: number
  readonly loopNo?: number
  readonly addrNo?: number
  readonly pointKey?: string
  readonly vendorTypeCode?: number
  readonly stdTypeCode?: number
  readonly event: FireEventType
  readonly phase: EventPhase
  readonly eventTime?: string
  readonly analogValue?: number
  readonly position?: string
  readonly rawHex: string
  readonly alarm: boolean
  readonly hostAttributes?: Readonly<Record<string, number>>
  readonly deviceNo?: number
  readonly detail?: Readonly<Record<string, string | number>>
}

export interface GatewayDecodeResult {
  readonly signals: readonly GatewaySignal[]
  readonly replies: readonly Uint8Array[]
}

export type PointStatus = 'idle' | 'fire' | 'start' | 'feedback' | 'fault' | 'shield' | 'offline'

export function pointStatusOf(event: FireEventType, phase: EventPhase): PointStatus | undefined {
  if (phase === 'RECOVER') return 'idle'
  switch (event) {
    case 'FIRE':
      return 'fire'
    case 'START':
      return 'start'
    case 'FEEDBACK':
      return 'feedback'
    case 'FAULT':
    case 'SYSTEM_FAULT':
    case 'CONTROLLER_FAULT':
      return 'fault'
    case 'SHIELD':
      return 'shield'
    case 'OFFLINE':
      return 'offline'
    case 'UNSHIELD':
    case 'STOP':
      return 'idle'
    default:
      return undefined
  }
}
