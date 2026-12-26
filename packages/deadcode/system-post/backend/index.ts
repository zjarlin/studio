/**
 * `/system/post` 的功能包后端入口。
 *
 * 三层的职责不变：`controller/`（端点编排）、`service/`（业务与读写）、
 * `model/`（行形状与写响应形状）。Controller 只认 Service，Service 只认连接与契约，
 * Model 谁都可以 import 但它自己不含逻辑。
 *
 * ## 库访问：ts-grm，且没有 `repository/` 这一层
 *
 * ```
 * 读 → db.queries(modelName, properties).list/range   （tgm-ext 的谓词读端口）
 * 写 → saveModelOnSession(db, session)(model, values) （`tgm-ext` 的 save 一族）
 * 删 → db.deletesIn(session, modelName).whereIn(…)    （按描述符，复合主键表也覆盖）
 * ```
 *
 * 三样都只认**模型属性名**（驼峰），表名 / 列名 / 引号风格由连接的命名策略给，
 * 本包没有一处 `create_time` 或 `repository.…`。这也是 Kotlin 侧的现状 ——
 * `PostServiceImpl` 直接注入 `KSqlClient`，没有 `PostRepository`。
 *
 * `@zjarlin/entity-model` 只在 `tests/support/` 里出现（夹具要从实体声明投影出
 * 描述符，与生产装配同一份来源），`backend/` 一行都不 import 它 ——
 * 表声明属于装配层，功能包只声明「我要哪些属性」。
 *
 * 前端半边（`frontend/` 的页面、`shared/api.ts` 里的 HTTP 适配器、`pages.ts` 的
 * 页面清单）仍由宿主 `ui` 的 `vue-tsc` 与 Vite 检查，本 tsconfig 只含后端。
 */
export { POST_EXCEL_ROUTE_SPECS, PostController } from './controller/post-controller.ts'
export { PostExcelService } from './service/post-excel.ts'
export { PostReadService, POST_READ_SERVICE } from './service/post-read.ts'
export type { PostConditions, PostDbConnection } from './service/post-read.ts'
export { PostWriteService } from './service/post-write.ts'
export type { PostPage, PostView, PostWriteView } from './model/post-model.ts'
