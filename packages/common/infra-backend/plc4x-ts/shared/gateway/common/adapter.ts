import type { InboundFrameDecoder } from '../../inbound/index.ts'
import type { GatewayDecodeResult, GatewayProtocolKey } from './signal.ts'

/**
 * 一个消防网关厂家协议策略：分帧器 + 帧解码 + 控制/校时编码。
 * 入站监听只认这个接口，新增厂家实现后注册进适配器表即可，不改进站逻辑。
 */
export interface GatewayAdapter {
  readonly protocolKey: GatewayProtocolKey
  /** 每条入站连接新建一个，保证粘包/拆包状态互不串。 */
  createFrameDecoder(): InboundFrameDecoder
  /** 平台收到的整帧 → 归一信号 + 需要回写的字节。 */
  decode(frame: Uint8Array, receivedAt?: Date): GatewayDecodeResult
  /** 反控帧。语义字段由业务层填，字节布局由厂家实现决定。 */
  encodeControl(input: GatewayControlInput): Uint8Array
  /** 平台定时下发的校时帧；九盛没有独立校时帧（decode 在设备信息后回写 encodeCtrlMonClock）。 */
  encodeClock?(date: Date): Uint8Array
}

/** 业务层 → 厂家的反控语义。字段缺失由厂家实现按自身规约取默认值。 */
export interface GatewayControlInput {
  /** 统一动作。厂家各自映射到自己的命令码。 */
  readonly action: GatewayControlAction
  /** 点位二次码（仅设备级动作需要）。 */
  readonly secondaryCode?: string
  /** 设备类型原码。HX 的反控帧必填，九盛不用。 */
  readonly vendorType?: number
  readonly hostNo?: number
  readonly loopNo?: number
  readonly addrNo?: number
  /** 总线盘/多线盘盘号，从 1 开始。 */
  readonly panelNo?: number
  /** 总线盘按键号 / 多线盘线号。 */
  readonly keyNo?: number
  /** 控制盘类型（仅 HX 有区分）。 */
  readonly panelKind?: 'loop' | 'bus_panel' | 'multi_panel'
  /** 多线盘控制：九盛命令 10/11 直接取盘号/线号，不经过面板类型。 */
  readonly diskNo?: number
  readonly lineNo?: number
  /** 九盛设备号；HX 没有设备号概念，忽略。 */
  readonly deviceNo?: number
  /** 手动/自动切换模式。 */
  readonly mode?: number
}

export type GatewayControlAction =
  | 'silence'
  | 'reset'
  | 'start'
  | 'stop'
  | 'auto_allow'
  | 'auto_forbid'
  | 'shield'
  | 'unshield'
  | 'set_mode'
