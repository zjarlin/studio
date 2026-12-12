/**
 * `system/message` 的功能包后端入口。
 *
 * 三层的职责不变：`controller/`（端点编排）、`service/`（业务与读写）、
 * `model/`（行形状、写响应形状与字典目录）。Controller 只认 Service，
 * Service 只认连接与契约，Model 谁都可以 import 但它自己不含逻辑。
 *
 * ## 四个基址、一个包
 *
 * 与 Kotlin 侧（`lib/system/message`）相同的边界：`/system/user-message`、
 * `/system/notify-message`（`aliasPaths`）、`/system/notice`、
 * `/system/notify-template` 都在这一个功能包里，因为它们共享 `system_api` 的
 * 低代码 CRUD 引擎与同一份 `MessageReadService` / `MessageWriteService`。
 * 拆成四个包会让「同一批读投影」变成四份会各自漂移的实现。
 *
 * ## 库访问：ts-grm，且没有 `repository/` 这一层
 *
 * ```
 * 读 → db.queries(modelName, properties).list/count/range  （tgm-ext 的谓词读端口）
 * 写 → saveModelOnSession(db, session)(model, values)      （`tgm-ext` 的 save 一族）
 * 删 → db.deletesIn(session, modelName).whereIn(…)         （按描述符，复合主键表也覆盖）
 * ```
 *
 * 三样都只认**模型属性名**（驼峰），表名 / 列名 / 引号风格由连接的命名策略给，
 * 本包没有一处 `create_time` 或 `repository.…`。这也是 Kotlin 侧的现状 ——
 * `MessageServiceImpl` 直接注入 `KSqlClient`，没有 `MessageRepository`。
 *
 * 三张建不出模型的表（`system_user_dept` / `system_user_role` 是复合主键、
 * `system_notice_scope` 的 `id` 是序列主键且不在属性集合里）走 `selects()` /
 * `selectsIn()` / `insertsIn()` / `deletesIn()` 的**按描述符**端口。
 *
 * `@zjarlin/entity-model` 只在 `tests/support/` 里出现（夹具要从实体声明投影出
 * 描述符，与生产装配同一份来源），`backend/` 一行都不 import 它 ——
 * 表声明属于装配层，功能包只声明「我要哪些属性」。
 *
 * 前端半边（`frontend/` 的页面、`shared/api.ts` 里的 HTTP 适配器、`pages.ts` 的
 * 页面清单）仍由宿主 `ui` 的 `vue-tsc` 与 Vite 检查，本 tsconfig 只含后端。
 */
export {
  NoticeController,
  NotifyMessageAliasController,
  NotifyTemplateController,
  UserMessageController,
} from './controller/message-controllers.ts'
export {
  NOTICE_ROUTE_KEY,
  NOTIFY_MESSAGE_ROUTE_KEY,
  NOTIFY_TEMPLATE_ROUTE_KEY,
  USER_MESSAGE_ROUTE_KEY,
  MESSAGE_CRUD_ROUTES,
  noticeHttpPlugin,
  notifyTemplateHttpPlugin,
  userMessageHttpPlugin,
} from './route.ts'
export { MessageReadService } from './service/message-read.ts'
export type { MessageDbConnection, MessageParameterConditions, MessageUserRow } from './service/message-read.ts'
export { MessageWriteService } from './service/message-write.ts'
export type { MessageModelCode, MessageWriteViewOf } from './service/message-write.ts'
export {
  ALL_MESSAGE_TYPE,
  ANNOUNCEMENT_TYPE,
  COMMON_BUSINESS_ERROR_CODE,
  DEFAULT_PAGE_SIZE,
  DEFAULT_UNREAD_LIST_SIZE,
  INSPECTION_MESSAGE_TYPE,
  NOTICE_NOT_FOUND_ERROR_CODE,
  PUBLISHED_STATUS,
  SUPER_ADMIN_ROLE_CODE,
  resolveMessageTypes,
} from './model/message-model.ts'
export type {
  MessageConditions,
  MessageParams,
  MessageTabView,
  MessageUserPageView,
  MessageUserView,
  NoticePage,
  NoticePublishView,
  NoticeView,
  NoticeWriteView,
  NotifyTemplatePage,
  NotifyTemplateSendInput,
  NotifyTemplateView,
  NotifyTemplateWriteView,
  UserMessageDetailView,
  UserMessageEntityView,
  UserMessagePage,
  UserMessagePageQuery,
  UserMessagePageRowView,
  UserMessageWriteView,
} from './model/message-model.ts'
