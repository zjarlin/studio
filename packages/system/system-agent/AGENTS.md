# 平台 AI 能力包 · 维护约束

## 适用场景与职责边界

仓库里**所有 AI 助手能力**都归这里，没有第二处：

- `frontend/components/page-agent/` —— 通用页面助手（跟页面走、页面注册白名单工具、两种 OpenAI 协议）；
- `frontend/components/ai-agent-chat/` —— 系统域业务聊天面板（模型配置、知识库、写操作确认）；
- `frontend/layout/page-agent-contribution.ts` —— 往宿主容器里装注册表 + 顶栏入口。

**不含**：模型/提示词配置**页面**（在 [`@zjarlin/system-llm-ui`](../system-llm)，它与助手是装不装两个独立决定）、
LLM 服务端实现（Kotlin `lib/system/agent`，TS 侧未开始）、任何后端代理（本包**不提供**，浏览器直连或走宿主契约）。

## 三个不许

1. **不许合并两套协议实现。** `page-agent/runtime.mjs` 与 `ai-agent-chat/{protocol,responses}.mjs`
   是两份独立的 OpenAI 协议实现，各自的坑都写在各自 README 里（页面的六条布局/流约束、面板的帧协议）。
   合并是**行为改动**，要单独提案、单独验收；不要在做别的事时「顺手统一」。
2. **不许搬回 `common`。** 壳（`common` 的 `@zjarlin/layout`）只声明顶栏槽位抽象类
   `LayoutHeaderAgentContribution`，由本包 `./layout-plugin` 贡献实现。壳 import 本包，
   或者本包搬回 `common`，二者都会把 `common → system` 的反向依赖重新引回来。
3. **不许把注册表退回「祖先 provider」。** `PAGE_AGENT_REGISTRY` 由布局插件 `ctx.di.bindInstance`
   绑进唯一容器，页面深处的 `usePageAgent` 才能注册工具。宿主 layout 里再调 `providePageAgent()`
   会造出第二个注册表：顶层页面注册的工具在面板里看不见，且两种写法都不报错 —— 只表现为「工具不见了」。
   `providePageAgent()` 只给无 Cordis 的夹具/探针用。

## 真实入口与依赖

本包未发布，以仓库路径 `packages/system/system-agent` 使用；宿主按
`@zjarlin/system-agent-ui/components/{page-agent,ai-agent-chat}` 引用子入口，包根 `.` 是聚合。

- `frontend/index.ts`：包根聚合（两套组件 + `ai-agent-chat` 类型）。新增子入口要同时加 `package.json` 的 `exports`。
- `frontend/layout/page-agent-contribution.ts`：Cordis 对象插件，`inject: ['di']`。用
  `ctx.di.bindInstance` / `ctx.di.contribute` 而不是 `@Single` —— 这是可装卸的市场条目，
  注册表与贡献都必须随 Fiber 回收；卸载后顶栏不该留一个点了没反应的图标。
- `package.json` 的 `exports['./layout-plugin']` 是宿主的发现契约
  （`@zjarlin/permission-meta/layout-plugins` 只扫宿主**直接依赖**里导出它的包）。改名要同步 `ui/package.json`。

`vue` / `element-plus` / `deep-chat` / `@element-plus/icons-vue` / `@zjarlin/layout` 都是 peer：
宿主必须与页面共用同一份实例，本包再装一份会造出两套组件注册与两份 CSS。

## 测试

在仓库根目录：

```sh
node --test studio/packages/system/system-agent/tests/*.test.mjs
```

三个文件：`protocol` / `responses`（`ai-agent-chat`）、`page-agent-runtime`（页面助手，17 条）。
`node --test` 对单文件的汇总行显示 `# tests 1`（整个文件算一个子测试）—— 别把 `1` 当成「只剩一条测试」；
要看逐条结果就直接 `node <file>`。

改 `runtime.mjs` / `protocol.mjs` / `responses.mjs` 必须同步 `.d.mts`。协议纯函数才有单测；
浏览器行为（两协议真实工具交互、取消、切页/KeepAlive、用户租户隔离）要宿主
`ui/scripts/verify-web.mjs` 验收，**纯协议测试不能替代真实浏览器证据**。
