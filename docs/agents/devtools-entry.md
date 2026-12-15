# 线上排查入口（Vue DevTools）

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 的 `AGENTS.md` 与包级文件共用 32768 字节
> 项目指令预算，超出尾部会被静默丢弃；本文件不计入预算。

## 线上排查入口（Vue DevTools）

- 每个部署到公网的管理后台都要能在「个性化设置」里打开 Vue DevTools；逻辑只允许出现在 `packages/common/infra-ui/devtools`，宿主不得自带副本、手写 hook 或另起入口。
- 宿主必须同时满足三件事，缺一不可：`vue({ features: { prodDevtools: true } })`（否则产出的组件树是空的）、在 `createApp()` / `mount()` 之前 `installDevTools()`、`vueDevTools()` 把客户端拷进 `dist/devtools/`。
- 入口必须做权限门控（默认仅 `super_admin`，演示模式放行），DevTools 能看到全部组件状态，不能对任意登录用户开放。
- 静态资源路径 `/devtools/` 由网关直接服务，不得回落到 SPA 的 `index.html`；改动接入方式时同步 `packages/common/infra-ui/devtools/AGENTS.md` 与 CLI 模板。

- 非 compiletime/Inversify 的 Cordis 宿主在 `createApp()` 前装载 `@zjarlin/devtools/cordis-plugin` 的 `devToolsPlugin({ allowed })`；Vite 配置仍需 `vue({ features: { prodDevtools: true } })` 与 `vueDevTools()`。安装成功后服务名为 `std:devtools`。
