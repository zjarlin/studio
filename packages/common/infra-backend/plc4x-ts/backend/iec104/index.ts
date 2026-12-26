/**
 * IEC 104 会话与客户端（依赖 `node:net`，只能由 Node/Bun 进程导入）。
 *
 * 从通用包重导出的 `DeviceClientRuntime` 与契约符号，消费方的 import 路径保持不变。
 */
import './plc-client.ts'

export { createIec104DeviceClient } from './client.ts'
export { Iec104Session } from './session.ts'

export { DeviceClientRuntime } from '../device/index.ts'
export type {
  DeviceConnectionLike,
  DeviceReading,
  DeviceSession,
} from '../../shared/device/index.ts'
