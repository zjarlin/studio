/**
 * `/iot/scada-asset/pages/**` 的功能包后端入口。
 *
 * 只有**读侧**三条端点（`resolve` / `{code}` / `{code}/history`）与它们用到的
 * 实体、仓库、服务。写侧（`POST /pages` 发布、`POST /pages/{code}/rollback`）与
 * 资产库（`/symbols`、`/state`、`/drawings`、`/bundle`、点表、流程执行……）仍是
 * Kotlin 独占 —— 见 `route.ts` 的 `SCADA_PAGE_RESERVED` 与台账。
 *
 * 为什么这一轮只搬读侧：首页正文打不开的根因就是「读侧没人实现」，而写侧依赖
 * `ScadaAssetStore.readState()` 的聚合修订与 `lockAggregate`（发布不可变 +
 * 状态修订乐观锁）。把写侧**半搬**过来会让「发布不可变」这条最重要的不变量
 * 看起来已经实现 —— 那比没搬更危险。
 */
export { IotScadaAsset, IotScadaPageRelease, SCADA_ASSET_ENTITIES } from './entities.ts'
export { ScadaPageRepository } from './page-repository.ts'
export type { ScadaAssetDbConnection } from './page-repository.ts'
export { ScadaPageService, drawingSymbols } from './page-service.ts'
export { scadaAssetRouteApp } from './route.ts'
