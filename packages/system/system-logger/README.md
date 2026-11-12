# 系统日志页面

提供 API 访问、API 错误、登录、操作日志页面。页面通过 [pages.ts](pages.ts) 注册，由应用壳和后端菜单装配；公共约束见 [系统 UI 指南](../../AGENTS.md)。

> 「调度日志」（原 `infra/job/logger`）已于 2026-11-12 删除：后端从未有 `/infra/job-log` 接口
> （`lib/system/logger` 里没有对应 Controller），页面只剩两个进不了菜单目录的孤儿权限码。
> 若将来要恢复定时任务与执行日志，先在新后端把 job 模块落库成 API，再连页面一起加回来。
