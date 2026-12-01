/**
 * Modbus 站号区间在**界面侧**的唯一入口。
 *
 * 事实来源在 `@zjarlin/plc4x-ts/shared` 的 `modbusStationRange()`（协议名 → 帧格式 → 区间）。
 * 这里只做两件事：
 *
 * 1. 把目录 `driverId`（`plc4x:modbus-tcp`）与 `protocolCode`（`modbus-tcp`）归一成协议名；
 * 2. 查不到时给一个明确的回落（整字节 0..255）并**说明理由**。
 *
 * ## 为什么回落是整字节而不是「不给区间」
 *
 * `min` / `max` 传 `undefined` 会让控件允许任意输入（含负数），而 `unit-id` 是整字节，
 * 负数必然在建链时被拒。回落成 0..255 至少不会放过语法层就不成立的写法；
 * 真正的权威校验仍在后端 `parsePlcUri()`：界面的角色是拦住现场的明显笔误。
 */
import {
  MODBUS_MBAP_STATION_RANGE,
  isModbusProtocol,
  modbusStationRange,
  type ModbusStationRange
} from '@zjarlin/plc4x-ts/shared'

/**
 * `driverId` 可能是 `plc4x:modbus-rtu`，`protocolCode` 是 `modbus-rtu`；两者都接受。
 *
 * 只剥最后一个冒号前的段，且**只有剥完是已知 Modbus 协议**才采用：这样
 * `plc4x:s7` 不会被误当成协议名 `s7`，`custom-tcp` 也不会因为含 `tcp` 就命中。
 */
export function modbusProtocolNameOf(idOrCode: string | undefined): string {
  const text = (idOrCode ?? '').trim()
  if (text === '') return ''
  if (isModbusProtocol(text)) return text
  const colon = text.lastIndexOf(':')
  const tail = colon < 0 ? text : text.slice(colon + 1)
  return isModbusProtocol(tail) ? tail : text
}

/** 协议 → 站号区间。查不到时回落 MBAP 的 0..255（见文件头）。 */
export function stationRangeFor(idOrCode: string | undefined): ModbusStationRange {
  return modbusStationRange(modbusProtocolNameOf(idOrCode)) ?? MODBUS_MBAP_STATION_RANGE
}
