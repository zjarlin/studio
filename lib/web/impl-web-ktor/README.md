# starter-web

Ktor Web 基础 starter，统一安装序列化、异常处理、跨域、WebSocket、SSE、指标插件与应用根路由。

宿主可通过 `app.web.apiPrefix` 或生成应用的 `API_PREFIX` 环境变量统一挂载 HTTP API。`/` 表示根路径；认证、业务路由和 OpenAPI 使用同一前缀，健康检查、应用根路由和基础 WebSocket 保持固定运维地址。

Maven 坐标：`site.addzero:starter-web`
