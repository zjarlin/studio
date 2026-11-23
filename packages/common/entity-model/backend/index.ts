/**
 * 系统域实体模型与方言安全读写辅助。
 *
 * **这是后端业务访问数据库的唯一入口。** 功能包不再手写 `SELECT`/`INSERT` 字符串：
 * 实体在这里声明一次，读写走 `DbConnection.manager()` / `repository()`（`platform-db`），
 * 编号精确性、布尔与时间戳的方言差异由本包归一。
 *
 * 为什么单独成一个包而不是塞进 `platform-db`：
 * `platform-db` 是**与业务无关的连接能力**（驱动注册表、连接池、实体注册表），
 * 它不认识 `system_dept`；而这些实体是「系统域」的领域知识，随 Kotlin
 * `audit-model` 一起演进。混在一起会让「换一个宿主/换一套表」变成改平台核心。
 *
 * 为什么不做成 `EntitySchema` 的「工厂」而是直接导出常量：
 * `EntitySchema` 是不可变声明，实例化一次即可；工厂会让「同一个表被实例化两次」
 * 变成注册期的重复元数据错误（TypeORM 按 `name` 去重，但两份元数据会互相覆盖
 * 列的默认值）。
 *
 * 使用顺序（顺序错了会拿到 `No metadata for "X"`）：
 *
 * ```ts
 * await db.registerEntities('entity-model', SYSTEM_ENTITIES)   // 必须在 ready() 之前或之后都行
 * await db.ready()
 * const manager = await db.manager()
 * ```
 */

export { castIdentifiers, castText, metadataOf, selectCastText } from "./column.ts"
export { identifierProperties } from "./column.ts"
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
export type { EntityDescriptor } from "./define.ts"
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
  Area,
  DictData,
  DictType,
  LowcodeRuntimeContract,
  MenuMetadata,
  Post,
  RoleMenuMapping,
  RuntimeResource,
  SystemConfig,
  SystemDept,
  SystemMenu,
  SystemRole,
  SystemUser,
  SystemUserDept,
  SystemUserPost,
  SystemUserPreference,
  SystemUserRole,
  SYSTEM_ENTITIES,
  SYSTEM_ENTITY_TRAITS,
} from "./entities.ts"
export {
  applyPage,
  ConditionBuilder,
  ilikeClause,
  isUnlimitedPageSize,
  NO_MATCH,
  NOT_DELETED_CLAUSE,
  NOT_DELETED_PARAMETER,
  rowsIn,
} from "./query.ts"
export {
  affectedOf,
  bindId,
  changeSetOf,
  conflictedColumns,
  inTransaction,
  repoOf,
} from "./write.ts"
