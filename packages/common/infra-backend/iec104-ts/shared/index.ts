/**
 * `@zjarlin/iec104-ts/shared`：纯函数与类型，浏览器也能 import。
 *
 * 会话与客户端（`node:net`）在 `../backend`。
 */
export {
  APCI_START,
  APDU_LENGTH_MAX,
  ASDU_MAX,
  SEQ_MODULO,
  U_FUNCTION,
  ApciError,
  decodeApdu,
  encodeIFrame,
  encodeSFrame,
  encodeUFrame,
  takeApdu,
} from './apci.ts'
export type { Apdu, UFunction as Iec104UFunction } from './apci.ts'

export {
  CAUSE,
  CONTROL_TYPE_IDS,
  QUALITY_BIT,
  QOI_STATION,
  TYPE_ID,
  AsduError,
  buildClockSyncAsdu,
  buildControlAsdu,
  buildInterrogationAsdu,
  decodeCp56Time2a,
  encodeCp56Time2a,
  parseAsdu,
} from './asdu.ts'
export type { ControlCommand, Iec104Asdu, Iec104Object, Iec104Quality } from './asdu.ts'

export {
  COMMAND_TYPE_IDS,
  IOA_MAX,
  TYPE_ID_MAX,
  Iec104AddressError,
  parseCommandAddress,
  parseIoa,
} from './address.ts'
export type { CommandPhase, Iec104CommandAddress } from './address.ts'

export { IEC104_CONNECTION_PARAMETERS, Iec104SettingsError, parseIec104Connection } from './settings.ts'
export type { Iec104ParameterSpec, Iec104Settings } from './settings.ts'
