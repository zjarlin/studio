# @zjarlin/system-api Agent 指南

## 职责

本包承载系统管理的共享 API 契约与传输适配：

- `frontend/`：可被 Vue 宿主复用的 REST 客户端。
- `shared/`：认证、运行时和请求上下文的最小接口，可由前端与后端共同读取类型。
- `backend/`：`/admin-api/**` 兼容信封、tRPC 认证/runtime router 和 REST 映射。
- `tests/`：协议映射与错误语义测试。

数据库迁移、JWT 签发、密码校验、runtime SQL 和宿主配置不属于本包。它们分别由
`@zjarlin/system-database`、`@zjarlin/system-auth` 与 `@zjarlin/system-runtime-crud` 提供。

## 公共入口

```ts
import { LegacyHttpApplication, createAuthRouter, createRuntimeRouter } from '@zjarlin/system-api/backend'
import type { SystemAuthApi, SystemRuntimeApi } from '@zjarlin/system-api/shared'
```

宿主把认证服务、runtime facade、API 前缀和上下文解析器显式注入。REST 适配器不自行读取
环境变量、数据库或 JWT 密钥。前端子路径继续通过 `@zjarlin/system-api/system/*` 和
`@zjarlin/system-api/infra/*` 导入。

## 鉴权与错误

**次序固定四段，不能调换**（依据 Kotlin 的 `TenantContextValidation` 是 `Application.onCall`、
`RestPermissionAuthorization` 挂 `AuthenticationChecked`，即发生在 Ktor 路由树选中叶子**之后**）：

1. `contexts.validate(headers)`：租户请求头校验，在**路由之前**。`GET /nope` 带
   `tenant-id: abc` 回的是租户头错误而不是 404。
2. `matchRoute`：路径 + 方法是否命中已注册路由。
3. `contextOf`：`anonymous: true` 走 `anonymous()`，其余走 `authenticated()` 且**必须**拿到
   主体，否则抛 `LEGACY_INVALID_TOKEN_MESSAGE`（逐字对齐 JVM 的 `未登录或令牌已失效`；
   缺令牌与验签失败是同一句，前端按它跳登录）。
4. 各端点自己解析参数 / 读请求体。

⚠️ 曾经这里是「`authenticated()` 拿不到主体就当无租户上下文」，于是未登录客户端只要自带
`visit-tenant-id` 就能读到整张表。不要再把「没有主体」当成合法状态。

**路由表由功能包提供，适配器不知道业务路径。** 每个模块自带
`routes: readonly LegacyRouteSpec[]`（`{ method, path, anonymous? }`，静态路径用字面量，
动态段写 `:name` `），适配器按 `routeKey` 最长前缀在段边界上分发。新增端点时必须
**同时**登记 `routes` 与实现 `handle` —— 只写 `handle` 的症状是「单测直接调 `handle` 绿、
打真宿主 404」，两种响应逐字相同（都是 `请求地址不存在`）。

**三种无主体响应互不重叠**：

| 情形 | 响应 |
| --- | --- |
| 路径 + 方法命中、无令牌 | `http=200 {"code":401,…}` |
| **静态**路径、方法不对 | 真 HTTP `405` + **空体**，无 `content-type` |
| 路径不存在（含动态路径方法不对） | `http=404 {"code":404,"msg":"请求地址不存在"}` |

`HEAD` 由 `GET` 派生：用 `new Request(request, { method: 'GET' })` 重派，再丢 body。

路径归一四条（各有用例守）：重复斜杠折叠、末尾斜杠不折叠、段内百分号编码逐段解码、
编码斜杠（`%2F`）不造段边界。

失败响应保持 `{ code, data, msg }`（键序与 JVM 的 `{code,msg,data}` 不同，记账未修），
runtime CRUD 的既定错误文案不得改写。tRPC 是主 API，REST 是兼容适配器，两边的业务调用
都落到同一认证服务和 runtime facade。

## 验证

所有安装、类型检查、测试和构建只在 182 TeamCity 执行：

```bash
cd /w/backend-ts
bun install --frozen-lockfile
bun run typecheck
bun test tests
```

包级类型检查：

```bash
cd /w/studio/packages/system/system-api
bun x tsc --noEmit -p tsconfig.json
bun test tests
```
