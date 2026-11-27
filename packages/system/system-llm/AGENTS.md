# 系统 LLM 配置页面包 · 维护约束

## 适用场景与职责边界

模型服务商与提示词的配置页面（`/system/llm/config`，`v-meta` 组件名 `SystemLlmConfig`）。
对应 Kotlin `studio/lib/system/agent`（`LlmConfigController` 等）。

**不含**：AI 助手 UI 与协议（在 [`@zjarlin/system-agent-ui`](../system-agent)）、LLM 服务端实现、
密钥的真实存储（后端职责；页面只做 `revealApiKey` 显式取回）。

## 这个包为什么没装进宿主

`/system/llm-config*` 端点在 TS 后端**不存在**（`system/agent` 在迁移台账里是「未开始」）。
装了它 = 侧栏立刻多一个点进去就报网络错误的菜单。**保持不装**，直到端点迁移完成。

三条不许：

1. **不许为了「先能显示」接假数据 / mock / 可选端点兜底。** 那会让「未迁移」失去可见性，
   下一个人会以为后端已经有了。页面报错是**正确的信号**。
2. **不许为了让菜单消失去改 `hidden` / `disabled`。** 未安装 = 菜单不存在，这已经是干净的界外状态；
   给一个装了的包挂 `hidden` 会留下「为什么这页永远看不见」的谜。
3. **不许把它并回 `system-agent`。** 装 AI 能力与装配置页面是两个独立决定，合并会让
   「装了助手就多一个坏菜单」重新成立。

迁移完成后的安装步骤见 [README](README.md)。

## 真实入口与依赖

未发布，仓库路径 `packages/system/system-llm`；唯一出口是 `./pages`（`pages.ts`）与 `./frontend/*`。

页面接口只从 `@ui-kit/system-services/system/llm` 取（`LlmConfigApi` / `LlmPromptApi` /
`LlmConfigVO` / `LlmPromptVO`）。**不要在页面里直连传输层** —— `frontend-architecture-check` 会拦。
表单与表格用 `@zjarlin/ui-kit` 的通用件，字典用 `@zjarlin/system-dict-ui`，不复制一份下拉框。

`vue` / `element-plus` / `@zjarlin/ui-kit` / `@zjarlin/system-dict-ui` 都是 peer：
宿主必须共用同一份实例与字典能力。

## 测试

本包只有模板，没有单测（没有可测的纯函数）。行为契约在 `@ui-kit/system-services/system/llm`；
验收靠宿主浏览器脚本与后端契约测试。`revealApiKey` 默认不回显明文 Key —— 改这个行为要有明确需求，
并在 README 里写清楚。
