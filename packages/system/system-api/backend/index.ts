export { LegacyHttpApplication } from './legacy-app.ts'
export type { LegacyAppOptions } from './legacy-app.ts'
export { failureEnvelope, jsonResponse, successEnvelope } from './envelope.ts'
export { requireLegacyPrincipal } from './legacy-principal.ts'
export { currentTimestamp } from './legacy-clock.ts'
/**
 * `java.net.URI` 的移植 + avatar 那个判据。
 *
 * 出包是因为 `system-auth`（个人中心）与 `system-user`（用户 CRUD）用的是**同一条**
 * Kotlin 函数 `AvatarReferenceKt.isValidAvatarUrlReference`：两处各写一份正则，
 * 分叉的表现是「同一次提交在个人中心 200、在用户管理 400」。
 */
export {
  isValidAvatarUrlReference,
  javaUri,
  JavaUriSyntaxError,
  parseJavaUri,
  type JavaUriParts,
} from './legacy-uri.ts'
export {
  crudDetailOf,
  crudRouteSpecs,
  excelDetailOf,
  SIMPLE_LIST_ALIASES,
} from './legacy-routes.ts'
export type { CrudOperation, LegacyCrudMetadata, LegacyExcelSpec, LegacyRouteDetail } from './legacy-routes.ts'
export {
  LegacyIdGenerator,
  legacyBodyId,
  legacyIdGenerator,
  SLOT_BITS,
  SLOT_COUNT,
  SLOT_LOCK_KEY_PREFIX,
  UNASSIGNED_SLOT,
  claimInstanceSlot,
} from './legacy-ids.ts'
export type { SlotLease, SlotLockPort } from './legacy-ids.ts'
export {
  LEGACY_BODY_SHAPE_ERROR,
  legacyBodyBool,
  legacyBodyDateTime,
  legacyBodyInt,
  legacyBodyLocalDate,
  legacyBodyLong,
  legacyBodyLongArray,
  legacyBodyLongStrict,
  legacyBodyRef,
  legacyBodyText,
  legacyBodyTextArray,
  receiveCrudWriteBody,
} from './legacy-body.ts'
export {
  defaultedPropertiesOf,
  grmContractSource,
  isWritable,
  LowcodeContractResolver,
  modelContractKey,
  validateModelValues,
} from './lowcode-contract.ts'
export type {
  LowcodeContractSource,
  LowcodeModelContract,
  LowcodeModelProperty,
  LowcodeValidationPhase,
  LowcodeValue,
} from './lowcode-contract.ts'
export {
  contractOperationHandlerOf,
  loadContractOperations,
  operationActorIdOf,
  operationBodyLong,
  operationBodyObject,
  operationBodyText,
  operationKeyOf,
  operationsOfContractConfig,
  registerContractOperation,
  registeredContractOperationKeys,
  receiveOperationBody,
  requireBodyLong,
  requireBodyText,
  resetContractOperationsForTests,
} from './contract-operations.ts'
export type {
  ContractOperationDb,
  ContractOperationHandler,
  ContractOperationKotlinType,
  ContractOperationParameter,
  ContractOperationParameterLocation,
  ContractOperationRequestBody,
  ContractOperationSpec,
  ContractOperationTypeRef,
  EndpointMethod,
} from './contract-operations.ts'
export { LegacyBusinessError, businessError, isBusinessError } from './legacy-business-error.ts'
export { normalizeError } from './errors.ts'
export type { LegacyCode, NormalizedError } from './errors.ts'
export { decodeResourceCode, jsonObjectBody, recordOf } from './request.ts'
export {
  legacyFirstParameter,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacyOptionalLong,
  legacySingleParameter,
} from './legacy-parameters.ts'
// 旧协议的读侧共用件：入参转换（`legacy-conditions`）与出参序列化（`legacy-rows`）。
//
// 这两个文件原先住在 `system-user`，但它们与「哪个模块」无关：`/system/post` 的读侧
// 需要的正是同一批判据。功能包之间不允许互相依赖，于是按 R1.2「同一能力只有一份
// 实现」搬到本包 —— 这里是旧 REST 协议的共用层，`crudRouteSpecs` / `legacy-body` /
// `lowcode-contract` 也在这里。
//
// `projection.ts`（`readRows` / `countRows` / `andCondition` / `applyOrder`）已删：
// 它整套建立在 TypeORM 的 `SelectQueryBuilder` 上，而最后一个调用点
// （`system-user` 的部门/角色/菜单读侧）在迁到 `tgm-ext` 的 `queries()` 时就没了。
// 留着它的唯一效果是让 `system-api` 继续依赖 `typeorm` 与 `entity-model` 的
// `repoOf()` —— 一个没有任何调用方的 TypeORM 面。
export {
  INTEGER_TEXT,
  civilDateTextOfEpochDay,
  coerceBoolean,
  coerceDateTime,
  coerceIntegerText,
  conditionClauseOf,
  convertToDouble,
  convertToInt32,
  convertToInt64,
  convertToStrictBoolean,
  entityConditions,
  entityFilters,
  entityScalarPredicate,
  invalidParameter,
  jsonArrayLiteral,
  likeClause,
  localDateOf,
  localDateOfArray,
  localDateOfIsoText,
  localDateText,
  parameterConditions,
  parameterFilters,
  parameterValues,
  queryDateTimeRange,
  textOf,
} from './legacy-conditions.ts'
export type {
  BooleanCoercion,
  ConditionClause,
  LocalDateCoercion,
  EntityConditionSpec,
  EntityFilterScalar,
  EntityFilterSpec,
  EntityPredicate,
  EntityScalar,
  FieldFilter,
  IgnoredKind,
  IntegerCoercion,
  ParameterConditions,
  QueryFieldSpec,
  QueryFilterSpec,
} from './legacy-conditions.ts'
export { boolOf, dateTimeText, legacyDateText, optional, optionalInt, optionalText } from './legacy-rows.ts'
// Excel 三端点（`export-excel` / `get-import-template` / `import`）的实现底座。
// 见 `excel/index.ts` 的目录说明：它是**契约驱动**的平台能力，任何低代码模型共用。
export * from './excel/index.ts'
