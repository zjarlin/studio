# @zjarlin/navigation

菜单目录、访问状态、菜单行到路由规格的纯规则、菜单变更事件、宿主路由端口与路由兜底页。

本包是管理后台导航的唯一边界：菜单目录、访问态、路由规格、兜底页与 `NavigationMenu` 展示控件都在这里。布局、宿主路由、插件市场与运行时 CRUD 只依赖本包公开入口。

`shared/router.ts` 与 `shared/plugin-menus.ts` 是宿主端口契约。提供者仍在宿主 `ui/`，本包只消费这些端口，不从具体页面包反向取值。

验证：`cd ui && bun run typecheck`。

## 组件

- [NavigationMenu](./frontend/components/navigation-menu/README.md)
- [RouteFallback](./frontend/components/route-fallback/README.md)
