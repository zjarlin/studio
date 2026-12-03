# 系统 LLM 配置页面包

`@zjarlin/system-llm-ui` 只装一个页面：**模型服务商与提示词的配置**（`/system/llm/config`）。

## 为什么它是一个单独的包

它曾经在 `system-agent` 里。拆出来是因为**装页面和装 AI 能力是两个独立的决定**：

- `system-agent` 是平台 AI 能力包（页面助手 + 聊天面板 + 两套协议），装了它就有顶栏助手，
  这与「后台能不能配模型」无关；
- 这个页面依赖 `/system/llm-config*` 端点，而该端点的 TS 后端**还没迁移**
  （`docs/features/ts-backend-migration/migration-ledger.md` 里 `system/agent` 仍是「未开始」）。

所以：`system-agent` 装了就能用；这个包**目前故意没有装进宿主**（不在 `ui/package.json` 的依赖里，
也不在 `backend-ts/package.json` 的依赖里）。装了它，侧栏会立刻多一个「模型配置」入口，
点进去是网络错误 —— 一个装了就坏的菜单，比没有菜单更糟。

迁移完成后再装：只改两处依赖即可 —— `ui/package.json` 加一条
`"@zjarlin/system-llm-ui": "workspace:*"`（页面半边），`backend-ts/package.json` 的 `dependencies`
也加一条（后端半边）。`workspaces` 是通配模式（`../studio/packages/*/*`），新包自动是工作区成员，
**不用**再往里加条目；改完跑 `bun install` + `bun run bundle:controllers`，菜单自动出现。
**不要**为了让页面「先能显示」而给它接假数据或把端点写成可选 —— 那会让「未迁移」这件事不再可见。

## 页面

[pages.ts](pages.ts) 一行 `import.meta.glob('./frontend/views/**/*.{vue,tsx}')`；当前一棵树、一个页面：

| 页面 | 组件 | 路由 | `v-meta` 组件名 |
| --- | --- | --- | --- |
| 模型配置 | [llm/config/index.vue](frontend/views/system/llm/config/index.vue) | `/system/llm/config` | `SystemLlmConfig` |

单文件 581 行，页内两个标签页：

- **LLM 配置**：服务商/名称/状态检索，分页表格，新建-编辑-删除，`test` 连通性测试，
  以及 `revealApiKey` 显式取回明文 Key（**默认不回显**）。
- **提示词配置**：同一套检索 + 分页 + CRUD 骨架。

接口只来自 `@ui-kit/system-services/system/llm`（`LlmConfigApi`、`LlmPromptApi` 及
`LlmConfigVO` / `LlmPromptVO` 类型）。

## 依赖

`vue`、`element-plus`、`@zjarlin/ui-kit`、`@zjarlin/system-dict-ui` 是 peer（`@zjarlin/ui-foundation` 可选）：
页面与宿主必须共用同一份组件实例与字典能力。没有单测 —— 这个包只有模板，行为契约在
`@ui-kit/system-services/system/llm`；验收靠宿主浏览器（`ui/scripts/verify-web.mjs`）与后端契约测试。
