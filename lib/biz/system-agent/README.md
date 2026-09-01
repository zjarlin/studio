# System Agent

`system-agent` 是可独立装配的内置 Library，统一拥有 Agent 的协议、执行、持久化、工具和 HTTP 安装能力。

- 对外聊天协议只有 `/v1/responses`、`/v1/responses/{id}`、取消和 Conversation API。
- 会话、响应、上下文、定义、供应商和工具是六个 Library feature。
- 实体、DTO、CRUD 与 HTTP Service/Controller 由低代码元数据生成。
- 手写代码只实现模型调用、工具执行、授权确认、加密和持久化编排。
- 宿主只依赖 `//lib/biz/system-agent`，不存在 platform/starter 兼容模块。
