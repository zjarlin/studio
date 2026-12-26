/**
 * 104 设备客户端：按平台 `driverId` 匹配，一个连接建一个会话。
 *
 * `driverIds` 同时收几种写法：平台目录里是 `iec-60870-5-104`，能力键是
 * `IEC_60870_5_104`，现场手写常写 `iec104`。运行时会按 driverId / protocolCode
 * 逐个小写比对，漏一个的症状是「连接存在、采集一直 CONNECTION_ERROR」。
 */
import type { DeviceClient, DeviceConnectionLike, DeviceSession } from '../../shared/device/index.ts'

import { parseIec104Connection } from '../../shared/iec104/settings.ts'
import { Iec104Session } from './session.ts'

export function createIec104DeviceClient(): DeviceClient {
  return {
    driverIds: ['iec-60870-5-104', 'plc4x:iec-60870-5-104', 'iec104', 'iec_60870_5_104', 'iec-104'],
    // 104 的子站主动上送不构成「结构化事件」：事件绑定仍按点位的上升沿判定，
    // 否则同一次遥信变位会被记成事件 + 轮询两条。
    createSession(connection: DeviceConnectionLike, timeoutMs: number): DeviceSession {
      const settings = parseIec104Connection(connection.connectionString, timeoutMs)
      return new Iec104Session(settings)
    },
  }
}
