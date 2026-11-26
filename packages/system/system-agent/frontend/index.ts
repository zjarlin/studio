/**
 * `@zjarlin/system-agent-ui` 包根入口。
 *
 * 本包是仓库里**平台 AI 能力**的唯一归属（合并自 `common/components/page-agent`）：
 * - `./components/page-agent`：通用页面助手（跟页面走、宿主注册白名单工具、两种 OpenAI 协议）；
 * - `./components/ai-agent-chat`：系统域业务聊天面板（模型配置、知识库、结构化写操作确认）。
 *
 * 两个组件各自有具名入口；包根只做聚合，方便「拿一份 AI 能力」的宿主一次 import。
 * 模型/提示词配置**页面**不在这里：它单独成 `@zjarlin/system-llm-ui`，因为它依赖
 * `/system/llm-config*` 端点（TS 后端尚未迁移），装不装页面与装不装助手是两个决定。
 */
export * from './components/page-agent/index.ts'
export {
  AiAgentChatLauncher,
  AiAgentChatPanel,
  aiAgentApi,
  responsesApi,
  useAiAgentChat
} from './components/ai-agent-chat/index.ts'
export type * from './components/ai-agent-chat/types.ts'
