# 控制台路由壳

TanStack Start 路由与宿主装配入口。页面、目录和工作区实现位于 `@platform/console-ui`，本目录只保留路由壳和构建配置。

开发命令：

```shell
pnpm dev
pnpm test
pnpm build
```

`pnpm generate:api` 委托给 `@platform/console-ui`，从后端共享传输模型刷新 OpenAPI，再生成 TanStack Query + Fetch 客户端。
