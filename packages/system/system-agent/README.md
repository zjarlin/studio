# 智能体系统页面

提供模型配置等智能体管理页面。页面通过 [pages.ts](pages.ts) 注册，由应用壳和后端菜单装配；公共约束见 [系统 UI 指南](../../AGENTS.md)。

## 可复用 AI 助手

聊天面板、入口按钮、SSE 协议与写操作确认在 [src/components/ai-agent-chat](src/components/ai-agent-chat/README.md)，通过 `@zjarlin/system-agent-ui/components/ai-agent-chat` 消费；协议纯函数有独立单测。
