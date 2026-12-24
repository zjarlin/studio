/** 带 Cordis DI 的 Pi 页面助手聊天服务；纯逻辑在 `pi-agent-chat-engine.ts`，可脱离装饰器单测。 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { PiAgentChatEngine } from './pi-agent-chat-engine.ts'
import { AgentToolRegistry } from './agent-tool-registry-service.ts'
import { AgentStore } from './agent-store.ts'
import { PiAgentRuntime } from './pi-agent-runtime.ts'

@Single()
export class PiAgentChatService extends PiAgentChatEngine {
  constructor(
    @inject(PiAgentRuntime) runtime: PiAgentRuntime,
    @inject(AgentToolRegistry) tools: AgentToolRegistry,
    @inject(AgentStore) store: AgentStore,
  ) {
    super(runtime, () => tools.list(), async (pageKey) => {
      const saved = await store.pagePrompt(pageKey)
      return saved === null ? null : { prompt: saved.prompt, modelCode: saved.modelCode }
    })
  }
}

export {
  parsePiChatRequest,
  type PiChatMessage,
  type PiChatRequest,
  type PiChatSink,
  type PiChatToolActivity,
  type PiChatToolCall,
  type PiChatToolDescriptor,
} from './pi-agent-chat-engine.ts'
