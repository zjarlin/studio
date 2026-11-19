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

受保护请求必须通过 `SystemRequestContextResolver.authenticated()` 读取当前主体；公共请求
也调用 `anonymous()`，以保证租户请求头继续被验证。失败响应保持
`{ code, data, msg }`，runtime CRUD 的既定错误文案不得改写。tRPC 是主 API，REST 是兼容适配器，
两边的业务调用都落到同一认证服务和 runtime facade。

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
