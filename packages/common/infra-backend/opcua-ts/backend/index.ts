/**
 * OPC UA 协议层 Node 半边入口：会话与客户端。
 *
 * 只依赖细粒度 node-opcua-* 包，不 import umbrella `node-opcua`（bun build --compile
 * 后其顶层 findPackageRoot 会崩）。通用契约与运行时在 @zjarlin/device-client-ts。
 *
 * 阶段 1 为 READ / WRITE；阶段 2 增加 INVOKE（OPC UA Call Service）。
 * EVENTS / OBSERVE 仍留待后续阶段扩展。
 */
export { OpcUaSession } from './opcua-session.ts'
export { createOpcUaDeviceClient } from './opcua-client.ts'
export { preparePki, parsePemBlocks } from './opcua-certificates.ts'
