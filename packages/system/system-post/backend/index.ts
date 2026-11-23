/**
 * `/system/post` 的功能包后端入口。
 *
 * 按 Kotlin 的分层摆：`controller/`（端点编排）、`service/`（业务与读写）、
 * `model/`（行形状与 DTO）。Controller 只认 Service，Service 只认连接与契约，
 * Model 谁都可以 import 但它自己不含逻辑 —— 与
 * `lib/system/user/.../generated/{controller,service,dto}` 是同一套切法。
 *
 * 读写的库访问**全部**走 TypeORM 的 `Repository` / `QueryBuilder`
 * （`@zjarlin/entity-model/backend` 的 `repoOf` 与 `system-api` 的 `readRows`），
 * 本包没有一行手写 SQL，因此没有 `repository/` 这一层：`PostReadService` /
 * `PostWriteService` 直接持有连接。这也是 Kotlin 侧的现状 ——
 * `PostServiceImpl` 直接注入 `KSqlClient`，没有 `PostRepository`。
 *
 * 前端半边（`frontend/` 的页面、`backend/di.ts` 里的 HTTP 适配器、`pages.ts` 的
 * 页面清单）仍由宿主 `ui` 的 `vue-tsc` 与 Vite 检查，本 tsconfig 只含后端。
 */
export { PostController } from './controller/post-controller.ts'
export { PostReadService } from './service/post-read.ts'
export type { PostConditions, PostDbConnection } from './service/post-read.ts'
export { PostWriteService } from './service/post-write.ts'
export type { PostPage, PostView, PostWriteView } from './model/post-model.ts'
