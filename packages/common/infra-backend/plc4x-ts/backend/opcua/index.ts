/**
 * OPC UA 协议层 Node 半边入口：会话与客户端。
 *
 * 只依赖细粒度 node-opcua-* 包，不 import umbrella `node-opcua`（bun build --compile
 * 后其顶层 findPackageRoot 会崩）。通用契约在 `shared/device`。
 *
 * 支持 READ / WRITE / INVOKE，以及 OBSERVE（Value 监控 + 读缓存）与
 * EVENTS（EventNotifier + EventFilter）。事件订阅通过可选 DeviceEventSource 暴露，
 * 不进入通用 DeviceSession 最小集。
 */
import './plc-client.ts'

export { OpcUaSession } from './opcua-session.ts'
export { createOpcUaDeviceClient } from './opcua-client.ts'
export { browseOpcUaEventTypes } from './opcua-event-type-browser.ts'
export { browseOpcUaChildren, type OpcUaBrowseNode } from './opcua-node-browser.ts'
export { preparePki, parsePemBlocks } from './opcua-certificates.ts'
export { parseNodeId } from './node-id.ts'
