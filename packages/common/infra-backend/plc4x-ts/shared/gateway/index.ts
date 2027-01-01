/**
 * 消防网关厂家协议策略：
 * - 每个厂家一个目录（hx/、ctrl-mon/），目录内是该校验/码表/帧布局的私有代码
 * - common/ 是与厂家无关的帧字节工具、归一信号形状、策略接口
 * - 新增厂家只需加一个实现并在 GATEWAY_ADAPTERS 注册，入站监听与业务插件不动
 */

export type { GatewayAdapter, GatewayControlAction, GatewayControlInput } from './common/adapter.ts'
export type {
  EventMapping, EventPhase, FireEventType, GatewayDecodeResult, GatewayProtocolKey, GatewaySignal, PointStatus,
} from './common/signal.ts'
export { pointStatusOf } from './common/signal.ts'
export { ByteQueue } from './common/byte-queue.ts'
export {
  checksum8, hexOf, bytesOfHex, asciiUntilZero, decodeText, decodeBinaryTime, encodeBinaryTime, readU16Le, writeU16Le,
} from './common/bytes.ts'

export {
  HX_PANEL_KIND_BYTE, HxFrameDecoder, decodeHxFrame, encodeHxControl, encodeHxClock, encodeSecondaryCode,
  type HxControlInput, type HxPanelKind,
} from './hx/frame.ts'
export { mapHxInfo, mapHxType } from './hx/maps.ts'

export {
  CTRL_MON_FRAME_LENGTH, CtrlMonFrameDecoder, decodeCtrlMonFrame, encodeCtrlMonAck, encodeCtrlMonClock,
  encodeCtrlMonControl, ctrlMonGatewayAdapter,
  type CtrlMonControlInput,
} from './ctrl-mon/frame.ts'
export { mapCtrlEvent, mapCtrlType, ctrlHostAttributes } from './ctrl-mon/maps.ts'

import type { GatewayAdapter } from './common/adapter.ts'
import type { GatewayProtocolKey } from './common/signal.ts'
import { hxGatewayAdapter } from './hx/frame.ts'
import { ctrlMonGatewayAdapter } from './ctrl-mon/frame.ts'

/** 厂家协议注册表：业务层按 protocolKey 取策略。 */
export const GATEWAY_ADAPTERS: Readonly<Record<GatewayProtocolKey, GatewayAdapter>> = {
  HX: hxGatewayAdapter,
  CTRL_MON: ctrlMonGatewayAdapter,
}
