export { LegacyHttpApplication } from './legacy-app.ts'
export type { LegacyAppOptions } from './legacy-app.ts'
export { failureEnvelope, jsonResponse, successEnvelope } from './envelope.ts'
export { requireLegacyPrincipal } from './legacy-principal.ts'
export { currentTimestamp } from './legacy-clock.ts'
export { crudRouteSpecs, SIMPLE_LIST_ALIASES } from './legacy-routes.ts'
export type { CrudOperation, LegacyExcelSpec } from './legacy-routes.ts'
export { LegacyIdGenerator, legacyBodyId, legacyIdGenerator } from './legacy-ids.ts'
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
  grmContractSource,
  isWritable,
  LowcodeContractResolver,
  modelContractKey,
  typeormContractSource,
  validateModelValues,
} from './lowcode-contract.ts'
export type {
  LowcodeContractDbConnection,
  LowcodeContractSource,
  LowcodeModelContract,
  LowcodeModelProperty,
  LowcodeValidationPhase,
  LowcodeValue,
} from './lowcode-contract.ts'
export { LegacyBusinessError, businessError, isBusinessError } from './legacy-business-error.ts'
export { normalizeError } from './errors.ts'
export type { LegacyCode, NormalizedError } from './errors.ts'
export { decodeResourceCode, jsonObjectBody, recordOf } from './request.ts'
export {
  legacyFirstParameter,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
} from './legacy-parameters.ts'
// 旧协议的读侧共用件：入参转换（`legacy-conditions`）、出参序列化（`legacy-rows`）、
// 投影 + 条件 + 排序 + 分页的读法（`projection`）。
//
// 这三个文件原先住在 `system-user`，但它们与「哪个模块」无关：`/system/post` 的读侧
// 需要的正是同一批判据。功能包之间不允许互相依赖，于是按 R1.2「同一能力只有一份
// 实现」搬到本包 —— 这里是旧 REST 协议的共用层，`crudRouteSpecs` / `legacy-body` /
// `lowcode-contract` 也在这里。
export {
  INTEGER_TEXT,
  coerceBoolean,
  coerceDateTime,
  coerceIntegerText,
  conditionClauseOf,
  convertToInt32,
  convertToInt64,
  convertToStrictBoolean,
  entityConditions,
  entityFilters,
  entityScalarPredicate,
  invalidParameter,
  likeClause,
  parameterConditions,
  parameterFilters,
  parameterValues,
  queryDateTimeRange,
  textOf,
} from './legacy-conditions.ts'
export type {
  BooleanCoercion,
  ConditionClause,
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
export { boolOf, dateTimeText, optional, optionalInt, optionalText } from './legacy-rows.ts'
export { EMPTY_CLAUSE, andCondition, applyOrder, countRows, readRows } from './projection.ts'
export type { Ordering, ProjectionColumn, ReadOptions } from './projection.ts'
