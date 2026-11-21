# 智能体系统页面包

`@zjarlin/system-agent-ui` 有两部分职责：一是系统管理域的**模型/提示词配置页面**，二是仓库里唯一一份**可复用 AI 助手聊天组件**。接口来自 `@ui-kit/system-services`，通用组件来自 `@zjarlin/ui-kit`，两者都是 `peerDependencies`。

## 页面

[pages.ts](pages.ts) 注册 `./frontend/views/**/*.{vue,tsx}`；当前只有一棵树、一个页面：

| 页面 | 组件 | 路由 | `v-meta` 组件名 |
| --- | --- | --- | --- |
| 模型配置 | [llm/config/index.vue](frontend/views/system/lm/config/index.vue) | `/system/llm/config` | `SystemLlmConfig` |

单文件 576 行，页内两个标签页：

- **LLM 配置**：服务商/名称/状态检索，分页表格，新建-编辑-删除，`test` 连通性测试，以及 `revealApiKey` 显式取回明文 Key（默认不回显）。
- **提示词配置**：同一套检索 + 分页 + CRUD 骨架。

接口只来自 `@ui-kit/system-services/system/llm`（`LlmConfigApi`、`LlmPromptApi` 及 `LlmConfigVO` / `LlmPromptVO` 类型）。

## 可复用 AI 助手：`components/ai-agent-chat`

包导出 `@zjarlin/system-agent-ui/components/ai-agent-chat`，导出清单见 [index.ts](frontend/components/ai-agent-chat/index.ts)：

```ts
AiAgentChatLauncher   // 入口按钮（顶栏图标 / 深色胶囊 / 右下悬浮球）+ 面板
AiAgentChatPanel      // 只有面板，入口自己控制
useAiAgentChat        // 面板状态机
aiAgentApi            // 走宿主后台契约的请求层
responsesApi          // 浏览器直连 OpenAI Responses 的请求层
export type * from './types'
```

能力（细节、Props 表与完整契约见 [该目录 README](frontend/components/ai-agent-chat/README.md)，此处不复制）：

- 两种传输：默认 `transport="responses"`，**浏览器直连** `${baseUrl}/responses`（`stream:true`，Key 只存 `localStorage`，无后台中转）；`transport="backend"` 则走宿主 `/ai/agent` 契约。
- SSE 流式渲染、会话历史侧栏、`localStorage` 会话持久化、附件（文本/CSV/JSON/Markdown 内联为 `input_text`，图片内联为 data URL）、模型与思考强度选择、知识库引用（`payloadType: 'knowledge_context'`）、工具调用帧（`tool_started` / `tool_result` / `tool_error`）。
- **写操作确认**：`payloadType: 'write_operation_review'` 的结构化表格（列类型 `text/textarea/number/boolean/select`，`editable` / `required` 控制），用户确认后才 `POST /write-operations/execute`；业务专属表单不要塞进组件，宿主用通用表格或自己的确认界面。
- 取消：后台模式 `POST /chat-stream/cancel` 带 `runId`；直连模式靠 AbortController。
- 协议纯函数在 [protocol.mjs](frontend/components/ai-agent-chat/protocol.mjs) / [responses.mjs](frontend/components/ai-agent-chat/responses.mjs)，有独立 `node --test` 单测。

组件不读应用壳的 store / router / `@/` 路径，宿主差异全部走 props 与 `@ui-kit/host` 端口。

## 与 `@zjarlin/page-agent` 的区别

一句话：**`system-agent` 的是系统域的业务聊天面板**（模型配置、知识库、结构化写操作确认，面向系统管理场景）；[`@zjarlin/page-agent`](../../common/page-agent) 是**通用页面浮层助手**，跟着当前页面走、靠宿主注册白名单工具去读页面上下文，不含任何业务认知，也不知道「模型配置」「写操作」这些概念。两者互不复用代码。

## 依赖

`vue@^3.5`、`element-plus@^2.9`、`@microsoft/fetch-event-source@^2.0.1`（SSE）、`markdown-it@^14.1`（助手消息渲染）、`@ui-kit/system-services`、`@zjarlin/ui-kit`。直连模式不需要 `@ui-kit/http` / `@ui-kit/host`；后台模式需要宿主注入。

单测：

```sh
node --test studio/packages/system/system-agent/frontend/components/ai-agent-chat/protocol.test.mjs \
             studio/packages/system/system-agent/frontend/components/ai-agent-chat/responses.test.mjs
```
