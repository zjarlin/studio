/**
 * 页面助手的可移植 Pi 核心：不依赖 Inversify、数据库或宿主路由。
 *
 * 其他 Cordis 宿主可以复用会话适配、双向工具协议与 SSE 编码，只需要提供自己的模型配置、
 * 页面提示词存储和领域工具来源。Studio 的带 DI 包装仍由 `pi-agent-chat.ts` 提供。
 */
export {
  PiAgentChatEngine,
  parsePiChatRequest,
  type PiChatMessage,
  type PiChatRequest,
  type PiChatRuntime,
  type PiChatSink,
  type PiChatToolCall,
  type PiChatToolDescriptor,
} from './pi-agent-chat-engine.ts'
export { piChatSseResponse, type PiChatStarter } from './pi-agent-sse.ts'
export {
  createPiAgentSession,
  loadPiAgentSdk,
  type PiAgentRunOptions,
  type PiAgentSdk,
  type PiAgentSessionConfig,
  type PiAgentSessionHandle,
  type PiAgentTool,
} from './pi-agent-session.ts'
export {
  AgentToolStore,
  type AgentTool,
  type AgentToolContext,
  type AgentToolRegistryContract,
} from './agent-tool-registry.ts'
