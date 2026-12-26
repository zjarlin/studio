# 角色模块：路由匹配 → 鉴权 → 参数解析

> 从包根 `AGENTS.md` 的「维护规则」迁出：这条规则的完整实测对照（182 上 401/404 的差异），
> 判据本身留在 `AGENTS.md`。

- **角色模块的次序是「路由匹配 → 鉴权 → 参数解析」，三段缺一不可。**
  `handle()` 第一步判 `path` 是否在 `ROLE_ROUTES`（17 条：写侧 5 + `get` / `page` /
  POST `lbc` / Excel 3 + 6 别名）里，不在就 `NOT_HANDLED` → 404；命中之后**一律**
  `requirePrincipal(context)`；然后才解析参数、读请求体。
  ⚠️ 「Ktor 的鉴权拦截器在 `routing` 之前跑」是**错的**：`RestPermissionAuthorization`
  挂的是 `AuthenticationChecked`，发生在**路由树选中叶子之后**。182 实测两条对照：
  `GET /system/role/no-such` 匿名是 **404**（没命中路由，拦截器根本没跑），而
  `GET /system/role/list?status=abc` 是 **401**（鉴权早于参数）。我一开始按错误结论
  把 `requirePrincipal` 放函数第一句，对拍立刻打出 `/no-such` 401 vs JVM 404。
  未迁移的写侧**要**列进 `ROLE_ROUTES`：它们在 Kotlin 侧是按 `enabledOperations`
  真装上的路由，匿名打过去是 401 —— 让人靠 401/404 差别探出「哪个端点还没迁」就是泄露。
  适配器在各模块统一执行匹配和鉴权。声明的未迁移端点依旧先鉴权。
