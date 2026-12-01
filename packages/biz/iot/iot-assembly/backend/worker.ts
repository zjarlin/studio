/**
 * 纯 TS worker 的独立入口（不是 HTTP 端点的集合）。
 *
 * 与 `backend/index.ts` 分开是因为后者会进浏览器「不分离」产物，而 plc4x-ts
 * 的传输层要 `node:net` / 串口；从浏览器入口导出会把这些依赖拖进构建图。
 * 宿主 worker 进程从 `@zjarlin/iot-assembly-ui/backend/worker` 导入。
 */
// 装配视图服务是 worker 读取活跃装配/点位配置的入口，worker 入口必须自带它，
// 不能让宿主退回去 import `backend/index.ts`（那会把 plc4x-ts 拖进浏览器构建图）。
export { AssemblyViewService } from './service/assembly-view-service.ts'
export {
  PLC4X_PROTOCOLS,
  UnsupportedDriverError,
  byteOrderToFormat,
  connectionOptionsOf,
  resolvePlcDriver,
} from '@zjarlin/iot-driver-ui/backend/mapping'
export type { PlcProtocol, ResolvedDriver } from '@zjarlin/iot-driver-ui/backend/mapping'
export {
  AddressConversionError,
  convertPointAddress,
  pointToPlcTag,
} from './runtime/address-converter.ts'
export type { AddressDirection, ConvertedPoint } from './runtime/address-converter.ts'
export { PlcRuntime } from './runtime/plc-runtime.ts'
export { DeviceClientRuntime } from '@zjarlin/device-client-ts/backend'
export { supportsInvoke } from '@zjarlin/device-client-ts/backend'
export type {
  DeviceClient,
  DeviceConnectionLike,
  DeviceInvocation,
  DeviceInvocationResult,
  DeviceInvokable,
  DeviceReading,
  DeviceSession,
} from '@zjarlin/device-client-ts/shared'
export type { OpcUaCertificateStore } from '@zjarlin/opcua-ts/shared'
// 协议实现集中注册在这里：宿主 worker 只调工厂，不直接依赖 mqtt-ts / opcua-ts。
// 新增订阅型协议时只需在此追加一个 create*DeviceClient()。
import { createMqttDeviceClient } from '@zjarlin/mqtt-ts/backend'
import { createOpcUaDeviceClient } from '@zjarlin/opcua-ts/backend'
import { DeviceClientRuntime } from '@zjarlin/device-client-ts/backend'
import type { OpcUaCertificateStore } from '@zjarlin/opcua-ts/shared'

/** `certificateStore` 透传给 OPC UA 客户端，兑现 cert:// 信任证书/客户端证书引用。 */
export function createDeviceClientRuntime(certificateStore?: OpcUaCertificateStore): DeviceClientRuntime {
  return new DeviceClientRuntime([
    createMqttDeviceClient(),
    createOpcUaDeviceClient(certificateStore),
  ])
}
export { RuntimeTelemetryStore } from './runtime/telemetry-store.ts'
export type {
  ActiveAssembly,
  CollectionCheckpoint,
  ClaimedOperation,
  OperationDb,
} from './runtime/telemetry-store.ts'
export { CollectionWorker } from './runtime/collection-worker.ts'
export type { CollectionWorkerOptions } from './runtime/collection-worker.ts'
// 「立即读取设备」复用 worker 会话做同步试读；与 worker 实现同属 node-only 入口，
// 不进浏览器安全入口 backend/index.ts（plc4x-ts 依赖 node:net / 串口）。
export { DevicePreviewService } from './runtime/device-preview-service.ts'
export { sampleOf, scaled } from './runtime/sample-conversion.ts'
export { OperationWorker } from './runtime/operation-worker.ts'
export type { OperationWorkerOptions } from './runtime/operation-worker.ts'
// 选主循环：把 `Db.tryLock` 的「持锁跑完 block」翻译成「长期当选 + 退位重试」。
// 与采集/指令循环同属 worker 侧，故只在 node-only 入口导出。
export { LeaderLoop } from './runtime/leader.ts'
export type { LeaderDbPort, LeaderLoopOptions, LeaderTenure } from './runtime/leader.ts'
// 历史压缩（白皮书 §5.2.5）：纯计算，但只在 worker 侧被采集链路使用，
// 浏览器半边没有它的事。缓冲缺省值同出于 `whitepaper-defaults.ts`，
// 前端表单要引用缺省值时走 `./shared`，不要从 worker 入口 import。
export { compressHistory, isCompressionEnabled } from './runtime/history-compression.ts'
export { HistoryCompressionBuffer } from './runtime/history-compression-buffer.ts'
export type { HistoryCompressionBufferOptions } from './runtime/history-compression-buffer.ts'
export {
  DEFAULT_HISTORY_PRECISION_PERCENT,
  HISTORY_MAX_PENDING,
  HISTORY_MAX_SILENCE_MILLIS,
} from './runtime/whitepaper-defaults.ts'
// 保留期清理与采集/指令循环同属 worker 侧（都要 node 侧连接），
// 但与它们**没有**调用关系：Kotlin 侧它也是独立 Starter，只是挂在同一生命周期上。
export {
  DEFAULT_RETENTION_DAYS,
  DEFAULT_RETENTION_SWEEP_INTERVAL_MILLIS,
  pruneAggregates,
  startRetention,
} from './runtime/retention.ts'
export type {
  RetentionDb,
  RetentionHandle,
  RetentionOptions,
  RetentionRun,
} from './runtime/retention.ts'
