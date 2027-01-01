/**
 * 消防远控网关协议。编解码是纯函数，放在 shared；这里只给 Node 侧一个稳定入口。
 */
export {
  GATEWAY_ADAPTERS,
  HxFrameDecoder,
  decodeHxFrame,
  encodeHxControl,
  encodeHxClock,
  encodeSecondaryCode,
  CtrlMonFrameDecoder,
  decodeCtrlMonFrame,
  encodeCtrlMonAck,
  encodeCtrlMonClock,
  encodeCtrlMonControl,
  CTRL_MON_FRAME_LENGTH,
  pointStatusOf,
  hexOf,
  bytesOfHex,
} from '../../shared/gateway/index.ts'
export type {
  GatewayAdapter,
  GatewayControlAction,
  GatewayControlInput,
  GatewayProtocolKey,
  GatewaySignal,
  GatewayDecodeResult,
  FireEventType,
  EventPhase,
  HxControlInput,
  CtrlMonControlInput,
} from '../../shared/gateway/index.ts'
