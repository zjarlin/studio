# 系统日志页面

提供 API 访问、API 错误、登录、操作与调度（定时任务执行）日志页面。页面通过 [pages.ts](pages.ts) 注册，由应用壳和后端菜单装配；公共约束见 [系统 UI 指南](../../AGENTS.md)。

## 调度日志（`infra/job/logger`）

2026-11-11 从应用壳 `ui/src/views/infra/job/logger/` 整目录下沉到这里：页面里没有任何
宿主依赖（字典、消息、时间格式化、下载、REST 客户端全走 `@ui-kit/*` 与
`@zjarlin/system-api/infra/jobLog`），它是系统日志的一种，而不是壳装配。

壳侧只剩 `ui/src/router/modules/remaining.ts` 的隐藏路由 `/job/job-log` 直接引用包内页面
——该页没有菜单行（只有「定时任务」列表页会跳过来），所以不能靠 `pages.ts` 的菜单装配，
但仍按包内实现解析，壳里不再有第二份页面。
