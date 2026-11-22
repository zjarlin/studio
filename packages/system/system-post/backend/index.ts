/**
 * `/system/post` 的功能包后端入口。
 *
 * 只有两半：读侧 {@link PostReadService}（四个读端点）与写侧
 * {@link PostWriteService}（五个通用 CRUD 写端点），装配在 {@link postRouteApp}。
 * 没有 `PostRepository`— 读写的库访问**全部**走 TypeORM 的
 * `Repository` / `QueryBuilder`（`@zjarlin/entity-model/backend` 的 `repoOf` 与
 * `system-api` 的 `readRows`），本包没有一行手写 SQL。
 *
 * 前端半边（`frontend/` 的页面、`backend/di.ts` 里的 HTTP 适配器、`pages.ts` 的
 * 页面清单）仍由宿主 `ui` 的 `vue-tsc` 与 Vite 检查，本 tsconfig 只含后端。
 */
export { PostReadService } from './post-read.ts'
export type { PostConditions, PostDbConnection, PostPage, PostView } from './post-read.ts'
export { PostWriteService } from './post-write.ts'
export type { PostWriteView } from './post-write.ts'
export { postRouteApp } from './route.ts'
