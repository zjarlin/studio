/**
 * `/system/tenant` 与 `/system/tenant-package` 的功能包后端入口。
 *
 * 三件事：读侧 {@link TenantReadService} / {@link TenantPackageReadService}
 * （四个读端点，六个别名 + `page` + `get` + `POST list-by-condition`）、
 * 站点解析 {@link TenantSiteService}（`get-by-website`，匿名）、以及把两者
 * 装配成旧协议路由的 {@link tenantRouteApp} / {@link tenantPackageRouteApp}。
 *
 * 没有 `TenantRepository` —— 库访问**全部**走 TypeORM 的
 * `Repository` / `QueryBuilder`（`@zjarlin/entity-model/backend` 的 `repoOf` 与
 * `system-api` 的 `readRows`），本包没有一行手写 SQL。唯一的字符串拼接是
 * `system-api` 里的方言表达式（`jsonb` / sqlite 规范签名），那不是本包的事。
 *
 * 写侧五端点（`create` / `upsert` / `update` / `delete` / `delete-list`）归
 * {@link TenantWriteService} / {@link TenantPackageWriteService}：契约校验、
 * 审计列、关联 upsert 与 `data` 计数都在 `tenant-write.ts`，判据逐格来自 182 探针
 * （`pc43`~`pca`）。
 *
 * 前端半边（`frontend/` 的页面、`pages.ts` 的清单）由宿主 `ui` 的 `vue-tsc`
 * 与 Vite 检查，本包的 tsconfig 只含后端与 `shared/`。
 */
export {
  TenantPackageReadService,
  TenantReadService,
} from './tenant-read.ts'
export type { TenantConditions, TenantDbConnection } from './tenant-read.ts'
export { normalizeTenantWebsite, TenantSiteService } from './tenant-site.ts'
export type { TenantSiteDbConnection } from './tenant-site.ts'
export { tenantPackageRouteApp, tenantRouteApp } from './route.ts'
export {
  TenantPackageWriteService,
  TenantWriteService,
  parsePackageBody,
  parseTenantBody,
  receiveTenantWriteBody,
} from './tenant-write.ts'
export type { ParsedPackageBody, ParsedTenantBody } from './tenant-write.ts'
export { SYSTEM_TENANT_ENTITIES, SystemTenant, SystemTenantPackage } from './entities.ts'
