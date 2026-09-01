# Agent Response

负责 Responses 请求、响应、校验、流事件与后台任务。

`metadata.agent_trace=true` 是 Studio 显式启用的扩展，会在标准 `response.*` 事件之间发送 `agent.run` 执行轨迹。未启用时流中只包含标准 Responses 事件。
