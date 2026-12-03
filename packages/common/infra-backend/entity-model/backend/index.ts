/**
 * 系统域实体模型与方言安全的归一函数。
 *
 * **这是实体声明的唯一真相。** 功能包不手写 `SELECT`/`INSERT` 字符串，也不各自声明
 * 列：实体在这里声明一次，读走 `grm-db` 的 `queries()` / `selects()`，写走
 * `grm-db` 的 `saveModel*`，编号精确性、布尔与时间戳的方言差异由这两个包归一。
 *
 * ## 与 TypeORM 的关系：没有了
 *
 * 本包原先导出 TypeORM 的 `EntitySchema`，是全部读写路径的实体来源。本轮换掉 ORM
 * 之后 `EntitySchema` 的目的地（TypeORM 元数据）已经没有消费者，所以声明收成了
 * 纯数据字面量 `{ name, tableName, columns }`（见 `define.ts` 的 `EntityDefinition`）。
 * 这条不只是「删一个依赖」：纯数据才能 `JSON.stringify` 往返进
 * `runtime_resource.definition`，那是低代码编辑器改实体的前提。
 *
 * 为什么单独成一个包而不是塞进 `grm-db`：
 * `grm-db` 是**与业务无关的 ORM 端口**（驱动注册表、模型、方言策略），
 * 它不认识 `system_dept`；而这些实体是「系统域」的领域知识，随 Kotlin
 * `audit-model` 一起演进。混在一起会让「换一个宿主/换一套表」变成改平台核心。
 *
 * 使用顺序（顺序错了会拿到 `grm-db: 没有名为 "X" 的模型`）：
 *
 * ```ts
 * // 宿主的 registerGrmModels() 里
 * const { models } = splitModelsOfDescriptors(SYSTEM_ENTITIES.map(grmModelOf))
 * db.registerModels('entity-model', models)
 * await db.ready()
 * ```
 */

export { castText, isIdentifierColumn } from "./column.ts"
export {
  boolOf,
  boolOrNull,
  dateText,
  dateTimeText,
  decimalText,
  intOf,
  javaHashSetOrder,
  jsonOf,
  longSetLiteralOf,
  longSetOf,
  longText,
  optionalText,
  textOf,
} from "./codec.ts"
export { columnNameOf, defineEntity, descriptorOf, entityFromDescriptor, traitsOf } from "./define.ts"
export type { EntityColumn, EntityDefinition, EntityDescriptor } from "./define.ts"
export {
  grmModelOf,
  grmModelOfDescriptor,
  grmModelsOf,
} from "./grm.ts"
export type { GrmDescriptorColumn, GrmModelDescriptor } from "./grm.ts"
export {
  AUDIT_STAFF,
  allTraits,
  BASE_AUDIT,
  BASE_ENTITY,
  CREATE_TIME,
  LOGICAL_DELETED,
  SNOWFLAKE_ID,
  TENANT,
  UPDATE_TIME,
} from "./traits.ts"
export type {
  ColumnDefault,
  ColumnSpec,
  ColumnTrait,
  ColumnType,
  TraitCode,
} from "./traits.ts"
export {
  ApiAccessLog,
  ApiErrorLog,
  Area,
  AuthSmsCode,
  DictData,
  DictType,
  LoginLog,
  LowcodeRuntimeContract,
  MenuMetadata,
  Notice,
  NoticeScope,
  NotifyTemplate,
  OAuth2AccessToken,
  OAuth2Client,
  OAuth2RefreshToken,
  OperateLog,
  Post,
  RoleMenuMapping,
  RuntimeResource,
  SmsChannel,
  SmsLog,
  SmsTemplate,
  StoredFile,
  SystemConfig,
  SystemDept,
  SystemMenu,
  SystemRole,
  SystemUser,
  SystemUserDept,
  SystemUserPost,
  SystemUserPreference,
  SystemUserRole,
  UserMessage,
  SYSTEM_ENTITIES,
  SYSTEM_ENTITY_TRAITS,
} from "./entities.ts"
export { bindId } from "./write.ts"
export {
  contributionIdsOf,
  entitiesOfContributions,
  EntityContribution,
  entityContributionsFromProviders,
} from "./contribution.ts"
