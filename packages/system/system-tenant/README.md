# 租户管理页面

提供租户和租户套餐页面。页面通过 [pages.ts](pages.ts) 注册，由应用壳和后端菜单装配；公共约束见 [系统 UI 指南](../../AGENTS.md)。

## 全局租户切换的落点（当前未实现，将来归本包）

租户是**数据隔离边界**，不是业务项目。业务项目（`iot_project`、顶栏项目下拉）在
`packages/biz/project`，不要把两者混在一个包里：`system` 反向依赖 `biz` 会把依赖方向倒过来。

将来在这里加 `TenantSwitcher.vue` 时，只有三处需要动，而且都在宿主侧或本包内：

1. `ui/src/utils/auth.ts` 增加 `setVisitTenantId(id)`，走 `writeSession()` 让 `sessionRevision++`；
   读侧 `getVisitTenantId()` 已经存在，缺省回落 `tenantId`。
2. 本包切换器只调这个端口（经 `@ui-kit/host` 的 `getVisitTenantId` / 宿主注入），不自己存状态。
3. `AdminLayout` 的 `header-actions` 里排在项目选择器**前面**（先租户、后项目）。

顺序铁律：切租户 → `sessionRevision++` → `resetProjectContext()` → `loadProjects(true)`。
宿主 `ui/src/main.ts` 的 `watch(sessionRevision)` 已经写好这条链；`sameSessionIdentity`
（`ui/src/features/account/session.mjs`）也已把 `visitTenantId` 算进身份键，
所以跨标签页切租户同样会作废旧项目上下文。

数据源现成：`@zjarlin/system-api/system/tenant` 的 `getTenantList()` 打
`GET /system/tenant/simple-list`（后端 `TenantController` 的 `enabledOperations` 含 `SIMPLE_LIST`）。
跨租户代访问要求登录主体持有 `GET:/system/tenant/**` 或 `*:*`
（`lib/common/web/web-runtime/.../Security.kt` 的 `TENANT_VISIT_PERMISSION`），
传输层 `visit-tenant-id` 头已经接通，切换器只是写这个值。

**当前部署是单租户**：`visitTenantId` 恒等于 `tenantId`，所以本包只有租户列表与租户套餐两个页面，
没有切换器；不要在没有租户表迁移（见 `lib/biz/biz-project/README.md` 的多租户前置条件）之前
把它当成已支持多租户。
