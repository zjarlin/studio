/**
 * `/system/tenant` 与 `/system/tenant-package` 的功能包后端入口。
 *
 * 四件事：读侧 {@link TenantReadService} / {@link TenantPackageReadService}
 * （四个读端点，六个别名 + `page` + `get` + `POST list-by-condition`）、
 * 站点解析 {@link TenantSiteService}（`get-by-website`，匿名）、
 * 宿主租户解析 {@link OwnerTenantService}（启动期读 `system_users` / `system_tenant`，
 * 不在 REST 面上）、以及把前两者装配成旧协议路由的 {@link tenantHttpPlugin} /
 * {@link tenantPackageHttpPlugin}。
 *
 * 没有 `TenantRepository` —— 库访问**全部**走 ts-grm（`@zjarlin/tgm-ext` 的 `Db`），
 * 本包没有一行手写 SQL，也没有一处字面量列名：属性名（驼峰）进，列名由命名策略出。
 *
 * 四类端口各管一段，选择依据是**表有没有模型**：
 *
 * | 端口 | 用在哪 |
 * | --- | --- |
 * | `db.queries()` / `queriesIn()` | 有模型的表，要判据渲染 / 排序 / 分页（六个别名、`page`、`get`） |
 * | `db.selectsIn()` / `insertsIn()` / `deletesIn()` | 四张**复合主键**边表（建不出模型），只要「按等值条件取若干列／写差集」 |
 * | `saveModelOnSession()`（`@zjarlin/tgm-ext`） | 主行与关联目标行的 INSERT / UPDATE —— 上游 `SqlClient.save()` 还是 `UnsupportedOperation` |
 * | `@zjarlin/entity-model` 的 `longSetLiteralOf()` | 只有 JSON 数组的**落库文本形状**（`javaHashSetOrder`），不是库访问 |
 *
 * `DbSession` 全程跟着递归往下传：写侧要在**同一个事务**里读回刚写的行与字典，
 * 池上的端口在 PostgreSQL 上看到的是事务外快照（见 `tenant-dictionary.ts` 文件头）。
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
export { OwnerTenantService, OWNER_TENANT_SERVICE } from './owner-tenant.ts'
export type { OwnerTenantDbConnection, OwnerTenantQuery } from './owner-tenant.ts'
export { normalizeTenantWebsite, TenantSiteService } from './tenant-site.ts'
export type { TenantSiteDbConnection } from './tenant-site.ts'
export { tenantPackageHttpPlugin, tenantHttpPlugin } from './route.ts'
export {
  TenantPackageWriteService,
  TenantWriteService,
  parsePackageBody,
  parseTenantBody,
  receiveTenantWriteBody,
} from './tenant-write.ts'
export type { ParsedPackageBody, ParsedTenantBody } from './tenant-write.ts'
export { SYSTEM_TENANT_ENTITIES, SystemTenant, SystemTenantPackage } from './entities.ts'
