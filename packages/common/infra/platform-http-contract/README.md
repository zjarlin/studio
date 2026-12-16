# @zjarlin/platform-http-contract

平台的**线协议契约**。浏览器可安全 import：零运行时依赖、零 Node 专有类型，
不 import `elysia`、`@zjarlin/aspectt`、`AsyncLocalStorage`。

| 导出组 | 符号 | 谁在用 |
| --- | --- | --- |
| 租户请求头名 | `TENANT_HEADER` / `VISIT_TENANT_HEADER` | 出站（`ui-kit` 的 axios 策略、`@zjarlin/http`）与入站（`system-auth`、宿主进程内传输）**必须**从同一符号取 |
| 信封语义 | `PLATFORM_SUCCESS_CODE` / `isSuccessCode` / `PLATFORM_ERROR_STATUS` / `PLATFORM_ERROR_MESSAGES` | 前端判成功、后端抛语义错误 |
| 语义错误 | `platformError` / `isPlatformError` / `PlatformErrorKind` / `PlatformErrorLike` | 服务层不 import 路由框架就能抛 400/401/403/404/409 |
| 身份载体 | `LoginPrincipal` / `HttpContext` / `canonicalTenantId` / `visitTenantIdOf` / `userIdOf` / `requirePrincipal` / `hasAnyGrant` / `principal` / `httpContext` / `ANONYMOUS_CONTEXT` | 服务层读租户与用户；租户号统一成 bigint 规范文本；测试造夹具 |
| 原样返回标记 | `rawResponse` / `asRawResponse` / `rawRouteResponse` / `isRawRouteResponse` / `RAW_RESPONSE_MARK` / `RawResponsePayload` / `RawRouteResponse` | 路由处理器声明「别套信封」，适配器识别 |

## 为什么单独成包（2026-12-07 从 `platform-http` 拆出）

拆之前这些符号住在 `@zjarlin/platform-http/shared`，而那个包依赖 `elysia` 与
`@zjarlin/aspectt`。于是「只想取两个请求头名字符串」的浏览器代码，在依赖图上看
不出它把服务端 HTTP 框架拉进了关系里 —— 只有在打浏览器包、单独检出 `studio/`、
或给协议包（`mqtt-ts` / `opcua-ts`）写用例时才现形。

拆出来之后这条边是**结构事实**：

```
platform-http-contract   ← 零依赖（含 json-kit 都不依赖）
platform-wire            ← 只依赖 json-kit
platform-http            ← contract + wire + elysia + aspectt
```

## 判据：进来之前先问「它认不认识路由」

- 认识 `Request` / Elysia 实例 / 处理器 → 留在 `platform-http`；
- 只认识字节、字符串、`URLSearchParams` → 归 `platform-wire`；
- 只认识「一次调用的身份」与「错误语义」 → 归这里。

## 验证

```bash
bun test tests
bun x tsc --noEmit -p tsconfig.json
```
