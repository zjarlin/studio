# IoT 应用 UI 维护指南

## 职责边界

- 本目录只负责 Vue 3 应用壳、布局、登录、路由装配和应用专属页面。
- 后端返回的菜单 `component` 必须能解析为页面注册表中的 Vue 组件。
- 通用系统页面归属 `lib/system/<feature>/ui`，完整全栈功能页面归属 `lib/full-stack-<feature>/ui`；应用通过注册表消费，不复制页面。
- 低代码生成器和页面设计器本阶段不扩展。`src/views/generated` 是现有生成结果，除修复生成链路外不要手改。

## 配置

- 通用环境默认值位于 `.env`，开发代理位于 `.env.development`。
- 官网管理构建配置位于 `.env.official`，只能将管理壳部署到 `/admin/`；公开官网根路径 `/` 不得改为登录页。
- 地址、账号、密码和部署前缀必须通过环境变量注入，不得写入页面源码。
- 浏览器 API 基地址由 `VITE_BASE_URL` 与 `VITE_API_URL` 组合；本地默认是 `/iot-app/admin-api`。

## 验证

在本目录执行：

```bash
corepack pnpm install --frozen-lockfile --ignore-workspace
corepack pnpm test:page-packages
corepack pnpm typecheck
corepack pnpm build
corepack pnpm build:official
corepack pnpm dev
```

运行时同时在仓库根目录执行 `./kotlin run -m iot-app`。登录、动态菜单、至少一个系统页面和一个 IoT 页面必须在真实浏览器完成回归。
