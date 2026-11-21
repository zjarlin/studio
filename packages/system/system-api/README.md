# @zjarlin/system-api

本包提供共享的系统管理协议适配，不提供页面或前端 REST 客户端。

对外入口为 `@zjarlin/system-api/backend` 与 `@zjarlin/system-api/shared`：前者是
`/admin-api/**` 兼容信封、认证/runtime tRPC router 与 REST 映射器，后者是供宿主注入的
认证和 runtime 接口。后端半边不读取数据库、JWT 密钥或宿主环境配置，也不依赖
`backend-ts`；宿主显式注入 `system-auth`、`system-runtime-crud` 与请求上下文解析器。

数据库迁移、令牌签发和 runtime SQL 分别留在各自的 system 包。所有后端验证在 182
TeamCity 执行，Mac mini 只做静态检查。

### 适配器只做四件事

租户头校验 → 路由匹配 → 鉴权 → 分发。四段次序固定，细节与「为什么」见
[AGENTS.md](AGENTS.md#鉴权与错误)；这里只记两条最容易踩的：

- **适配器不知道业务路径**。每个功能包自带 `routes: readonly LegacyRouteSpec[]`，
  适配器按 `routeKey` 最长前缀分发。新增端点必须**同时**登记 `routes` 与实现 `handle` ——
  只写 `handle` 的症状是「单测直接调 `handle` 绿、打真宿主 404」，两种响应逐字相同。
- **三种无主体响应互不重叠**：命中但无令牌是 `http=200 code:401`（`未登录或令牌已失效`）、
  静态路径方法不对是真 HTTP `405` 空体、路径不存在是 `http=404 请求地址不存在`。

## 验证

```bash
cd ui && npm run typecheck
```

`vue-tsc` 的 `tsconfig.json` 里把 `@zjarlin/system-api/*` 直接映射到本包 `frontend/*`，所以类型错误在宿主类型检查里就能暴露。
本包测试与类型检查走 `bun`，本地没有 `bun`，在容器或 182 TeamCity 执行。
