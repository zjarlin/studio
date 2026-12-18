# 平台 AI 能力包

`@zjarlin/system-agent-ui` 是**平台里 AI 能力的唯一归属**：两套助手 UI + 两套 OpenAI 协议实现 +
JVM `/agent/*` 的兼容后端。它**没有页面** —— 模型配置页已独立成
[`@zjarlin/system-llm-ui`](../system-llm/README.md)。

后端半边（`backend/controller/agent-controller.ts`）提供
`GET/PUT /agent/settings`、`GET /agent/models`、`GET/PUT /agent/definitions/{agentCode}`、
`POST /agent/structured-output`，以及页面助手的 `POST /agent/pi/chat`（SSE）、
`POST /agent/pi/tool-result` 与页面提示词 `GET/PUT /agent/page-prompt`。它直接读写 JVM 迁移留下的
`platform_agent_provider_settings` / `platform_agent_definition`，凭据密文与 Kotlin
`SecretTextCipher`（JWE PBES2-HS512+A256KW / A256GCM）互通；`ai-agent-chat` 的聊天流式仍走浏览器直连或
宿主 `/ai/agent` 契约，不在本包中转。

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
布局扩展契约（`common` 的 `@zjarlin/layout`）只声明一个顶栏槽位抽象类 `LayoutHeaderAgentContribution`，
本包的 `./layout-plugin` 往里 `contribute()` 组件与图标 —— **壳不认识本包**，卸载本包只少一个图标。

```ts
// frontend/layout/page-agent-contribution.ts（本包提供，宿主不用照抄）
const registry = createPageAgentRegistry()
ctx.di.bindInstance(PAGE_AGENT_REGISTRY, registry)
ctx.di.contribute(LayoutHeaderAgentContribution, new PageAgentHeaderContribution())
ctx.provide('std:page-agent', createPageAgentService(registry))
```

`std:page-agent` 是给二进制/跨进程插件的 Cordis 服务入口：插件 `inject: ['std:page-agent']` 后调用
`registerPageAgent(ctx, { id, prompt, getContext, tools })`，注册的工具与页面提示词进入同一份注册表。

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
`@microsoft/fetch-event-source@^2.0.1`（SSE）、`markdown-it@^14.1`（助手消息渲染）、`@zjarlin/layout`（顶栏槽位契约，壳实现归 `std-studio` 底座）、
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

## Pi Agent 运行期（垂直领域页面助手）

这里的 Pi Agent 指开源项目 **Pi**（GitHub `earendil-works/pi`，npm `@earendil-works/pi-coding-agent`，MIT）。本包使用它的官方 TypeScript SDK（`createAgentSession` / `ModelRuntime` / `DefaultResourceLoader` / `SessionManager`），不自造一套 agent loop。

本包的 `backend/service/pi-agent-runtime.ts` 提供 `PiAgentRuntime`（Cordis `@Single()`）：

```ts
const runtime = ctx.get(PiAgentRuntime)
const session = await runtime.open({
  agentCode: 'page:notice',
  prompt: '你是公告管理页面助手。',
  context: { page: 'notice' },
  tools: [{
    name: 'read_notice',
    description: '读取当前公告',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    execute: () => ({ ok: true }),
  }],
})
try {
  const text = await session.prompt('查看今天的公告', { onText: chunk => process.stdout.write(chunk) })
} finally {
  await session.dispose()
}
```

- `PiAgentRuntime.open()` 每次动态读取配置中心的 `PI_BASE_URL` / `PI_API_KEY` / `PI_MODEL`
  （入口：设置中心 → 配置中心 → 智能体 / Pi；本包 `backend/environment.ts` 自注册这三个可选运行期键，
  保存后立即生效，不需要写进 `.env`）。用 Pi 的 `ModelRuntime` 建立内存会话；模型优先级为
  请求的 `model` > `PI_MODEL` > `agentCode` 定义的 `modelCode`。
- 配置中心未配置 Base URL / API Key 时回退旧表 `platform_agent_provider_settings` 以兼容旧部署；
  配置中心已有 `PI_API_KEY` 时不再解密旧表密钥。`PI_API_KEY` 在配置中心不回显旧值，编辑时留空表示保留旧值。
- 页面提示词、上下文与白名单工具由调用方传入。Pi 内置的 `read/bash/edit/write` **始终关闭**
  （`noTools: 'builtin'`），Pi 只能调用显式声明的工具。
- 每轮 Pi 运行默认带硬边界：总时限 180 秒、白名单工具最多 24 次；任一超限立即中止底层会话并返回明确错误。单次浏览器工具仍受引擎工具超时约束，模型不能靠重复调用绕过总预算。
- 依赖 `@earendil-works/pi-coding-agent` 是 optional peer；未安装时只在真正打开 Pi 会话时报明确错误。
- 页面侧通过 `@zjarlin/plugin-sdk/frontend` 的 `std:page-agent` 服务注册能力：
  `registerPageAgent(ctx, { id, prompt, getContext, tools })`；宿主把注册表与 `PiAgentRuntime` 接到一起。
- 服务端领域工具走 `backend/service/agent-tool-registry-service.ts` 的 `AgentToolRegistry`（`@Single()`，
  `static provide = 'std:agent-tools'`）：插件后端用 `registerAgentTool(ctx, tool)` 注册，工具在宿主后端执行并拿到当前主体
  `{ userId, tenantId, roles }`；`PiAgentChatService` 会把它们与浏览器页面工具合并（服务端同名优先）交给 Pi。
- 页面级提示词存 `platform_agent_definition`（`agent_code = page:<pageKey>`，不新增表/迁移）；
  `PageAgent.vue` 在 Pi 模式下打开面板时读取当前页面的提示词，设置区可编辑并「保存页面提示词」，
  发送时叠加在本次会话的页面提示词上。
- `PageAgent.vue` 的协议选择里新增 `Pi Agent（底座）`：前端 POST `/agent/pi/chat`（SSE），
  收到 `tool_call` 后在浏览器执行页面注册的白名单工具，再把结果 POST 到 `/agent/pi/tool-result`。
  浏览器不接触模型密钥，提示词与上下文由当前页面提供，模型走配置中心的 `PI_*` 配置（旧表兼容回退）。
  端点挂在 `@zjarlin/system-agent-ui/controllers` 的 `/agent` 路由下，需登录主体。

不依赖 Inversify 和 Studio 表的 Cordis 宿主可直接用 `./backend/pi-agent-core`：它导出
`PiAgentChatEngine`、`parsePiChatRequest`、`piChatSseResponse`、`createPiAgentSession`、`loadPiAgentSdk`
与 `AgentToolStore`。宿主只需提供实现 `PiChatRuntime.open()` 的模型来源和按主体读写页面提示词的存储；
`PiAgentChatEngine` 的页面提示词回调会收到当前 `tenantId` / `userId` / `roles`，因此多租户宿主不需要复制会话协议。
前端同一套 `PageAgent` 可用 `apiBase`、`requestHeaders`、`defaultProtocol="pi"` 接自定义宿主；模型由宿主后端
统一兜底时设置 `modelOptional`。
