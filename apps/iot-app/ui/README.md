# IoT 应用管理后台

本目录是 `iot-app` 的 Vue 3 管理后台启动壳。页面路由由后端菜单聚合，应用页面位于 `src/views`；可复用页面归入 `lib/system/*/ui` 或 `lib/full-stack-*/ui`，不在启动壳中复制第二套实现。

## 本地运行

先在仓库根目录启动后端：

```bash
./kotlin run -m iot-app
```

再启动前端：

```bash
cd apps/iot-app/ui
corepack pnpm install --frozen-lockfile --ignore-workspace
corepack pnpm dev
```

默认访问 `http://localhost:5173`。开发服务器将 `/iot-app` 代理到 `http://127.0.0.1:48080`，最终管理 API 路径为 `/iot-app/admin-api`。通过 `VITE_BACKEND_ORIGIN` 可覆盖本地后端地址。

## 验证

```bash
corepack pnpm test:page-packages
corepack pnpm typecheck
corepack pnpm build
```

官网内容管理复用同一套登录、权限、菜单和布局壳，独立构建命令为：

```bash
corepack pnpm build:official
```

该命令先校验 Studio 页面包，再生成 `dist-official`。部署后管理端入口为 `/admin/`，路由使用 hash 模式，API 前缀为 `/admin-api`；官网根路径 `/` 仍由公开站点提供，不引入登录。

低代码页面生成当前不是启动依赖；已有 `src/views/generated` 页面继续通过后端菜单的 `component` 路径加载。
