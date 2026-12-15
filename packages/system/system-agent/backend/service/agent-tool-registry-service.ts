/** `std:agent-tools` 的 Cordis 服务实现：经 cordis-ext 桥接发布，供插件与 Pi 会话共用。 */
import { Single } from '@zjarlin/cordis-ext/backend'
import { AgentToolStore } from './agent-tool-registry.ts'

@Single()
export class AgentToolRegistry extends AgentToolStore {
  static provide = 'std:agent-tools'
}

export { AgentToolStore } from './agent-tool-registry.ts'
export type { AgentTool, AgentToolContext, AgentToolRegistryContract } from './agent-tool-registry.ts'
