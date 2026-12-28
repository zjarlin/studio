/**
 * 入站 TCP 运行时。只能由 Bun/Node 进程导入。
 */
export { InboundTcpServer, type InboundConnection, type InboundListenOptions } from './server.ts'
export type { InboundFrameDecoder } from '../../shared/inbound/index.ts'
