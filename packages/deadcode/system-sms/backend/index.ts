/**
 * 短信的功能包后端入口。
 *
 * 四层职责：`controller/`（端点编排，只声明「我是谁、要什么」）、`service/`（业务与读写）、
 * `model/`（行形状与写响应形状）、`route.ts`（端点表）。`contract.ts` 单独一层描述
 * 「这个包向平台要什么、要报哪些码」—— 它只被 `service/` 与 `route.ts` 消费。
 *
 * ## 库访问：ts-grm，且没有 `repository/` 这一层
 *
 * ```
 * 读 → db.queries(modelName, properties).list/count/range   （tgm-ext 的谓词读端口）
 * 写 → saveModelOnSession(db, session)(model, values)        （`tgm-ext` 的 save 一族）
 * 删 → db.deletesIn(session, modelName).whereIn(…)           （按描述符，复合主键表也覆盖）
 * ```
 *
 * 三样都只认**模型属性名**（驼峰），表名 / 列名 / 引号风格由连接的命名策略给，
 * 本包没有一处 `create_time` 或 `repository.…`。这也是 Kotlin 侧的现状 ——
 * `SmsChannelServiceImpl` 直接注入 `KSqlClient`。
 *
 * ## 三个 Service 的分工
 *
 * | 类 | 管什么 | Kotlin 对应 |
 * | --- | --- | --- |
 * | {@link SmsReadService} | `page` / `get` / 六别名 / `list-by-condition` | `PersistentCrudOperations` 的读半边 |
 * | {@link SmsWriteService} | `create` / `upsert` / `update` / `delete` / `delete-list` | 同一份的写半边 |
 * | {@link SmsService} | `findEnabledChannels` / `send` | `SmsService.kt` |
 *
 * 前两个共用一个「一份引擎跑三个模型」的形状（元数据在各自的 `SPECS` 里），
 * 第三个只有两条 Kotlin 手写方法。把 `findEnabledChannels` 合进读侧会让
 * `SmsService` 变成一个空壳；合进写侧更糟（它是读）。
 *
 * `@zjarlin/entity-model` 只在 `tests/support/` 里出现（夹具要从实体声明投影出
 * 描述符，与生产装配同一份来源），`backend/` 一行都不 import 它 ——
 * 表声明属于装配层，功能包只声明「我要哪些属性」。
 *
 * 前端半边（`frontend/` 的页面、`pages.ts` 的页面清单）由宿主 `ui` 的 `vue-tsc`
 * 与 Vite 检查，本 tsconfig 只含后端。
 */
export {
  SmsCallbackController,
  SmsChannelController,
  SmsLogController,
  SmsTemplateController,
} from './controller/sms-controllers.ts'
export { SmsReadService } from './service/sms-read.ts'
export type { SmsConditions, SmsModelCode, SmsPage, SmsRowOf } from './service/sms-read.ts'
export { SmsWriteService } from './service/sms-write.ts'
export type { SmsWriteViewOf } from './service/sms-write.ts'
export { SmsService } from './service/sms-service.ts'
export type { SendCommandInput } from './service/sms-service.ts'
/**
 * 验证码的发送与核销（`SmsCodeStore.kt` 的同构翻译）。
 *
 * **为什么必须出包**：`system-auth` 的三条短信认证端点注入它 —— 事务边界由
 * 调用方（`AuthSmsService`）开，本类只收 `session`。把它藏在本包里会让
 * `system-auth` 只能自己再写一份「60s 间隔 / 每日 10 条 / 5 分钟过期 / 已用」
 * 的判据，而那四条的实测出处只在这里。
 *
 * 它与 `contract.ts` 的分工：`contract.ts` 是**向平台声明的能力**（模型名、
 * 业务码、场景枚举），本类是**实现**。`system-auth` 两边都要 —— 场景枚举与
 * 业务码从 `contract.ts` 走 `export *`，类从这里逐条点名。
 */
export { SmsCodeStore } from './service/sms-code-store.ts'
export {
  SMS_CALLBACK_ROUTE_KEY,
  SMS_CHANNEL_ROUTE_KEY,
  SMS_LOG_ROUTE_KEY,
  SMS_TEMPLATE_ROUTE_KEY,
  smsCallbackHttpPlugin,
  smsChannelHttpPlugin,
  smsLogHttpPlugin,
  smsTemplateHttpPlugin,
} from './route.ts'
export type { SmsChannelView, SmsChannelWriteView } from './model/sms-channel-model.ts'
export type { SmsLogView, SmsLogWriteView } from './model/sms-log-model.ts'
export type { SmsTemplateView, SmsTemplateWriteView } from './model/sms-template-model.ts'
export * from './contract.ts'
