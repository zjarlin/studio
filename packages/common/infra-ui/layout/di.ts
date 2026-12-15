/**
 * 包的 DI 入口：壳自己的插件接线都在 `frontend/di.ts`。
 *
 * 门禁把 `./di` 的落点统一到包根 `di.ts` 或 `shared/api.ts`：`backend/` 只放
 * ORM/Repository/Controller，前端插件不从服务端目录导出。
 */
export * from './frontend/di.ts'
