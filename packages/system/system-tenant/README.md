# 租户管理页面

提供租户和租户套餐页面。页面通过 [pages.ts](pages.ts) 注册，由应用壳和后端菜单装配；公共约束见 [系统 UI 指南](../../AGENTS.md)。

## 全局租户切换（已实现：`src/components/TenantSelect.vue`）

租户是**唯一的数据隔离维度**，没有「业务项目」这一层 —— 天津北玻、水处理厂各自就是一个租户。
因此顶栏只有一个租户选择器，切换后整页按新租户重建，不存在「先切租户再切项目」的两级结构。

实现要点：

1. 会话端口：宿主 `ui/src/utils/auth.ts` 的 `setVisitTenantId(id)` 走 `writeSession()`，使 `sessionRevision++`；
   读侧 `getVisitTenantId()` 缺省回落 `tenantId`。经 `@ui-kit/host` 暴露给本包，本包不自己存状态。
2. 数据源：`@zjarlin/system-api/system/tenant` 的 `getTenantList()` 打 `GET /system/tenant/simple-list`
   （后端 `TenantController` 的 `enabledOperations` 含 `SIMPLE_LIST`）。
3. 传输：传输层 `visit-tenant-id` 头已经接通，切换器只是写这个值。
4. 权限：跨租户代访问要求登录主体持有 `GET:/system/tenant/**` 或 `*:*`
   （`lib/common/web/web-runtime/.../Security.kt` 的 `TENANT_VISIT_PERMISSION`）；
   不满足时选择器整体不渲染，超管由 `checkRole` 兜底。
5. 落点：`AdminLayout` 的顶栏 `header-actions`，受 `route.meta.public` 控制不显示在登录页。

顺序铁律：切租户 → `sessionRevision++` → 页面缓存键变化 → 已缓存页面按新租户重建。
`sameSessionIdentity`（`ui/src/features/account/session.mjs`）已把 `visitTenantId` 算进身份键，
所以跨标签页切租户同样会作废旧上下文。

数据隔离的数据库侧保障：设备/产品/巡检计划与任务、组态资产全部带 `tenant_id`；
唯一约束都是「租户内唯一」（如 `uk_iot_device_device_key(tenant_id, device_key)`）。
