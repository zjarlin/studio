# Controller 归属与响应构造约束

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 是独立 git 子仓，它的 `AGENTS.md`
> 与包级 `AGENTS.md` 共用同一份 32768 字节项目指令预算，超出的尾部会被静默丢弃；
> 本文件不计入预算，按需打开。

## Controller 归属

- 业务 HTTP 传输统一归为 `Controller` 概念。任何 `routeApp`、`*Routes` 函数、`*RouteApp` 工厂或同类入口，本质都是 Controller，不得作为平行概念保留。
- **功能包内不写 `new Elysia()`。** Elysia 实例只有一个创建点：`@zjarlin/platform-http` 的 `defineRouteApp(...)`。Controller 声明 `routeKey` 与 `routeApp`，由平台的协议适配器装到宿主那一个 Elysia 上；功能包自己 `new Elysia()` 会让「一个应用」变成「每个包一个应用」，鉴权、错误翻译、OpenAPI 采集全部失效，且 `getAll(ApiController)` 收集不到它。
- 同一路由前缀下的自定义端点、鉴权、请求解析、流式响应和 OpenAPI 传输逻辑必须合入该前缀的那个 Controller，不要保留平行的 Route/Routes 入口。
- 确实无法成型的宿主或框架装配边界也必须以 `*Controller` 命名并登记进本包的 `backend/controllers.ts`，不得回退到 `Routes` 或 `RouteContributor` 命名。
- **路由不再手写鉴权。** `defineRouteApp` 自动装「非匿名路由需要主体」的切面（`packages/common/infra/platform-http/backend/route-auth.ts`），401 在进处理器之前就抛，文案是旧协议那句 `未登录或令牌已失效`。所以处理器第一行写 `requirePrincipalOf(context)` 现在是**冗余**的（本项目已全部删除），需要主体时用 `requireCurrentPrincipal()`，需要租户时用 `currentVisitTenantId()` —— 都从本次调用的流程上下文里现取，不再把 `HttpContext` 当形参往下传。真正公开的端点写 `detail: { anonymous: true }`，那是唯一的开口方式。新横切能力（审计、限流、事务、打点）一律用 `@zjarlin/aspectt` 的切入点表达式声明，不要再写第二套「标记 + 装饰器」AOP。
- Controller 文件只保留传输编排。请求形状规范化、文件编解码、领域计算、存储和可复用 OpenAPI 模型应拆到同功能的 `service/` 或 `model/`，避免为了合并路由造成过大单文件。
- 测试应通过 `routeAppsOf(...)` 装配后的真实路由验证端点（样板：宿主 `backend-ts/tests/contracts/anonymous-matrix.test.ts`），不要只测内部函数。

## 响应构造约束

- handler 只做一件事：把已准备好的值 `return` 出去，不得在 `return` 表达式里现场调 Service、解析请求体或转换形状。
- 请求解析、参数转换、Service 调用、响应对象构造必须分成独立语句，一行只表达一个逻辑步骤。
- 需要改状态码 / 头部时走平台提供的响应辅助（`@zjarlin/platform-http/backend`），不要在 handler 里手搓 `new Response(...)` 绕过错误翻译；流式响应 API 要求的 writer lambda 除外。
- 从 Kotlin 迁移过来的实现同样按上述形态维护，不要为了「保留原样」把多步内联写法留在里面。
