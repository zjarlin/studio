/**
 * 随心记功能包的**前端可见契约**。
 *
 * 页面只能从这里取 `MemoryService` 抽象与模型；实现（HTTP）住在 `shared/api.ts`，
 * 由 `exports['./di']` 单独暴露 —— 折进本文件会形成 ESM 的 TDZ 环
 * （`Cannot access 'MemoryService' before initialization`），这一点与本仓其它
 * 功能包同一条理由。
 */
export * from './models.ts'
export { MemoryService, type CompilationResultProposal } from './service.ts'
