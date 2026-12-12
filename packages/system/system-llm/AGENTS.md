# 系统 LLM 共享契约包 · 维护约束

## 适用场景与职责边界

只保留 `LlmService` / `LlmConfigApi` / `LlmPromptApi` 的共享 TypeScript 契约与默认 HTTP 实现。
对应 Kotlin `studio/lib/system/agent` 的端点；TS 后端实现尚未迁移。

**不含**：页面、AI 助手 UI、前端路由、菜单入口。原 `/system/llm/config` 页面已删除。

## 为什么不恢复页面

`/system/llm-config*` 在 TS 后端不存在；宿主 `ui` 也没有安装本包。恢复页面会立刻产生
「装了包就多一个点进去网络错误的菜单」。等后端端点迁移完成、并明确安装本包后，再另立规格恢复。

## 当前出口

`./shared` 与 `./di`。不要再加 `./pages` / `./frontend/*`，也不要把本包并回 `system-agent`。

## 测试

无页面与纯函数测试；行为契约由 `backend-ts/tests/contracts/fullstack.test.ts` 的进程内探针覆盖。
