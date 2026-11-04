# 系统内置能力

Studio 内置的用户、租户、文件、日志、消息、邮件、短信、OAuth2、地区、审计、基础配置和智能体能力。

各功能的 Vue 页面位于前端复用包 `studio/packages/system/system-<feature>`，通过包根 `pages.ts` 暴露给应用壳。仓库根的 `ui/` 会发现这些页面包，并使用后端菜单的 `component` 路径完成路由装配。维护约束见 [AGENTS.md](AGENTS.md)。
