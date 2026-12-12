# 平台 AI 能力包

`@zjarlin/system-agent-ui` 是**平台里 AI 能力的唯一归属**：两套助手 UI + 两套 OpenAI 协议实现 +
JVM `/agent/*` 的兼容后端。它**没有页面** —— 模型配置页已独立成
[`@zjarlin/system-llm-ui`](../system-llm/README.md)。

后端半边（`backend/controller/agent-controller.ts`）提供
`GET/PUT /agent/settings`、`GET /agent/models`、`GET/PUT /agent/definitions/{agentCode}`、
`POST /agent/structured-output`。它直接读写 JVM 迁移留下的
`platform_agent_provider_settings` / `platform_agent_definition`，凭据密文与 Kotlin
`SecretTextCipher`（JWE PBES2-HS512+A256KW / A256GCM）互通；聊天流式仍走浏览器直连或
宿主 `/ai/agent` 契约，不在本包代理。

| 出口 | 是什么 | 落位 |
| --- | --- | --- |
| `./components/page-agent` | **通用页面助手**：跟当前页面走、由页面注册白名单工具、两种 OpenAI 协议（Chat Completions / Responses） | 底部胶囊或顶栏图标按钮 |
| `./components/ai-agent-chat` | **系统域业务聊天面板**：模型配置、知识库引用、结构化写操作确认 | 入口按钮 + 面板，由宿主自己摆 |
| `./layout-plugin` | 把上两者装进宿主：绑注册表 + 贡献顶栏入口 | Cordis 对象插件 |
| `.` | 包根聚合，方便「拿一份 AI 能力」的宿主一次 import | — |

## 两个助手为什么不合并

`page-agent` 原先是独立包 `@zjarlin/page-agent`（住在 `common`），现在并进本包，**但两套 `.mjs` 协议实现没有融合**：

| | `page-agent` | `ai-agent-chat` |
| --- | --- | --- |
| 认知 | 零业务认知，只认「当前页面」 | 认系统域概念（模型配置、知识库、写操作） |
| 工具 | 由页面用 `usePageAgent` 注册 | 由面板协议自带的帧（`tool_started` 等）驱动 |
| 会话 | 只在内存，**不落存储** | `localStorage` 持久化会话与设置 |
| 入口 | 容器贡献的顶栏槽位 | 宿主自己摆的按钮/胶囊/悬浮球 |

合并只是搬家：把「平台里的 AI 能力」收成一处维护入口。融合协议是**行为改动**，必须单独评估、单独验收，
不要在改一边的时候顺手改另一边。

## 为什么它属于 `system` 而不是 `common`

它是平台内置的 AI 能力，认识「模型/服务商/写操作」这些平台概念，不是与领域无关的技术件。

此前 `page-agent` 住在 `common`，唯一理由是躲开 `common → system` 的反向依赖。搬到 `system` 后这份别扭消失：
管理后台壳（`common` 的 `@zjarlin/layout`）只声明一个顶栏槽位抽象类 `LayoutHeaderAgentContribution`，
本包的 `./layout-plugin` 往里 `contribute()` 组件与图标 —— **壳不认识本包**，卸载本包只少一个图标。

```ts
// frontend/layout/page-agent-contribution.ts（本包提供，宿主不用照抄）
ctx.di.bindInstance(PAGE_AGENT_REGISTRY, createPageAgentRegistry())
ctx.di.contribute(LayoutHeaderAgentContribution, new PageAgentHeaderContribution())
```

注册表绑进**唯一容器**（不是壳组件的作用域），所以页面深处的 `usePageAgent` 也能注册工具；
只装包不装插件时，`injectPageAgent()` 兜底返回空注册表 —— 面板退化成「能聊但没有页面工具」，不白屏。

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

## 通用页面助手：`components/page-agent`

导出 `PageAgent`、`providePageAgent()`、`usePageAgent(options)` 与三个类型。props、工具白名单、两协议上限、
面板布局与运行期硬约束**全部在[该目录 README](frontend/components/page-agent/README.md)**，此处不复制 ——
那份文档里的六条「踩过坑」不要绕过。

本包已装进宿主时，顶栏入口自动出现（`./layout-plugin`）；页面注册工具只需要：

```ts
import { usePageAgent } from '@zjarlin/system-agent-ui/components/page-agent'
usePageAgent({ id: () => entityId.value, prompt: () => '…', getContext: () => ({}), tools: [] })
```

## 依赖

`vue@^3.5`、`element-plus@^2.9`、`@element-plus/icons-vue@^2.3.1`（顶栏图标）、`deep-chat@2.5.1`（页面助手面板）、
`@microsoft/fetch-event-source@^2.0.1`（SSE）、`markdown-it@^14.1`（助手消息渲染）、`@zjarlin/layout`（顶栏槽位抽象类）、
`@zjarlin/cordis-ext`、`@zjarlin/ui-kit`。两个组件的传输层互不依赖：`page-agent` 不需要 `@zjarlin/http`，
`ai-agent-chat` 直连模式也不需要，后台模式才要宿主注入。

单测（在仓库根目录）：

```sh
node --test studio/packages/system/system-agent/tests/protocol.test.mjs \
             studio/packages/system/system-agent/tests/responses.test.mjs \
             studio/packages/system/system-agent/tests/page-agent-runtime.test.mjs
```

注意：`node --test` 对单文件的汇总行显示 `# tests 1`（整个文件算一个子测试）；直接 `node <file>` 才逐条列出
（`page-agent-runtime` 是 17 条）。别把 `1` 当成「只剩一条测试」。
