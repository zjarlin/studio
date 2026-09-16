# Ktor Web 基础设施

接入与维护见 [AGENTS.md](AGENTS.md)。

Maven 坐标：`site.addzero:web`。

提供 Jackson、统一响应、错误响应、JWT、权限、租户上下文、CORS、监控、SSE 和 WebSocket 配置。

`PublicApiUrlResolver` 根据宿主的 `app.publicBaseUrl` 和 `app.web.apiPrefix` 计算公开 API 地址。
它只用于响应展示边界，不参与持久化，也不使用 MinIO 等对象存储 endpoint。

`configurePlatformWeb()` 默认安装以下 HTTP 响应能力：

- `PartialContent`：处理 `Range` 请求并返回 `206 Partial Content`，用于断点续传和媒体分段读取。
- `AutoHeadResponse`：为已有 GET 路由自动提供 HEAD，只返回状态和响应头。
- `ConditionalHeaders`：根据响应的 ETag 或 Last-Modified 校验客户端缓存；资源未变化时返回 `304 Not Modified`，不发送正文。它不负责在服务端缓存正文。

`configurePlatformWeb()` 会把 `call.respond(data)` 的普通对象自动包装为
`CommonResult.success(data)`。已经包装的 `CommonResult` 以及文本、文件、流、重定向等
Ktor 原生响应保持不变。明确需要返回裸对象协议时使用 `call.respondRaw(data)`。
需要让 POST 处理块的最后表达式直接成为响应体时，使用 `postReturning(path) { ... }`。

`configureTenantContextValidation()` 统一校验 `tenant-id` 和 `visit-tenant-id` 请求头格式；
`starter-security` 会统一安装该校验。

`apiSecurityBoundary` 内的接口默认由统一请求拦截器完成 JWT 身份认证和 REST operation
权限判断。只有明确公开的接口使用 `allowAnonymous`，业务路由和生成代码不重复安装认证插件。
身份认证始终从 Bearer token 建立真实主体；`restPermissionValidationEnabled=false` 只跳过
REST operation 权限判断，不允许匿名访问，也不会注入开发管理员。
权限路径支持精确匹配、末尾 `/**` 资源子树，以及仅匹配一个路径段的 `*`。

未处理异常始终以完整堆栈写入服务日志，并在响应头 `X-Request-ID` 和错误消息中返回同一请求标识。默认错误消息包含完整堆栈，避免异常被通用文案掩盖；确需隐藏内部实现的宿主可以显式配置 `app.web.exceptionDetailsEnabled=false`。

受 JSON Schema 约束的响应可在路由插件的 `onCall` 中调用 `call.useResponseMapper(mapper)`，在统一包络和 HTTP 序列化之前应用专用 mapper。默认资产 ID 序列化不变；专用契约应显式将 ID 声明为字符串，保留数据中的 Int64 数值。参数 `require` 校验返回业务码 400，意外状态异常仍返回请求标识。
