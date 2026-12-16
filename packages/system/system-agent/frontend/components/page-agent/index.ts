/**
 * 页面助手（Page Agent）：跟着当前页面走的通用浮层对话 UI。
 *
 * 与同包的 `ai-agent-chat` 是**两种不同的助手**，不共享协议实现：
 * - 这里（`page-agent`）是**通用**页面助手：不含任何业务认知，靠宿主用
 *   `usePageAgent` 注册白名单工具去读页面上下文、执行页面动作；两种 OpenAI 协议
 *   （Chat Completions / Responses）都在这里实现。
 * - `ai-agent-chat` 是系统域的业务聊天面板（模型配置、知识库、结构化写操作确认）。
 *
 * 二者以前分居 `common/page-agent` 与 `system/system-agent`，合并进同一个包是为了让
 * 「平台里的 AI 能力」只有一处维护入口：模型配置页、两种助手 UI、两套 OpenAI 协议
 * 都归 `system-agent`。合并时**没有**融合它们的协议实现 —— 那是行为改动，不在本次范围。
 *
 * 公开面与旧 `@zjarlin/page-agent` 的 `index.ts` 逐字一致，宿主只改 import 路径：
 * `PageAgent`、`providePageAgent()`、`usePageAgent(options)` 与三个类型。
 * `injectPageAgent()` 是包内部实现（`PageAgent.vue` 靠它拿注册表），**不从本入口导出**。
 */
export { default as PageAgent } from './PageAgent.vue'
export { createPageAgentService, providePageAgent, usePageAgent } from './registry.ts'
export type { PageAgentService } from './registry.ts'
export type { JSONSchema, PageAgentOptions, PageAgentTool } from './registry.ts'
