# Web 运行时接入

依赖仓库模块 `//studio/lib/common/web/web-runtime`。宿主安装 `configurePlatformWeb()`，负责启用 JWT、权限与租户上下文；业务 Controller 不重复实现这些拦截器。

- 普通对象用独立的 `call.respond(response)`，由 `CommonResultResponse` 包装。先准备响应值，再发送。
- 标准协议裸对象用 `call.respondRaw(response)`；文本与流可先 `markRawResponse()`。文件、流、状态和重定向不作为 JSON 对象处理。
- 默认 mapper 把 Long 转成字符串保护资产 ID。受 JSON Schema 约束的数值不能使用这项策略；在路由插件的 `onCall` 调用 `call.useResponseMapper(mapper)`，为整个功能选择 JSON 策略。该契约的 ID 应显式使用 String。此选项同时适用于普通包络和裸 JSON，不替换错误处理或认证。
- 使用 Ktor 类型化参数委托，例如 `val id: Long by call.queryParameters`，并导入 `io.ktor.server.util.getValue`。
- `require` 参数错误对应业务码 400；平台异常保留业务码；其他异常包含请求标识。HTTP 200 不等于业务成功。

在含 `studio/` 的宿主根目录执行 `./studio/kotlin test -m web-runtime`。修改响应拦截顺序必须验证 CommonResult、裸 JSON、数字、错误、文件和鉴权；不要只凭编译确认协议成立。IoT 的 `AssemblyStoreIntegrationTest` 包含功能级 JSON 策略的真实路由验证。
