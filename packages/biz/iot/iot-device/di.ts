/**
 * 单 DI 入口：把前端插件与 shared 默认实现汇合到包根。
 *
 * 详细说明仍住 `frontend/di.ts` 与 `shared/api.ts`；这里只做入口，避免宿主在
 * 「要插件」和「只要默认实现」两种形态之间记两个路径。
 */
export * from './frontend/di.ts'
