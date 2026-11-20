export { LegacyHttpApplication } from './legacy-app.ts'
export type { LegacyAppOptions } from './legacy-app.ts'
export { createAuthRouter, createRuntimeRouter } from './trpc.ts'
export type {
  AuthRouterDependencies,
  RuntimeRouterDependencies,
  SharedHttp,
} from './trpc.ts'
export { failureEnvelope, jsonResponse, successEnvelope } from './envelope.ts'
export { requireLegacyPrincipal } from './legacy-principal.ts'
export { crudRouteSpecs, SIMPLE_LIST_ALIASES } from './legacy-routes.ts'
export type { CrudOperation, LegacyExcelSpec } from './legacy-routes.ts'
export { LegacyIdGenerator, legacyBodyId, legacyIdGenerator } from './legacy-ids.ts'
export {
  LEGACY_BODY_SHAPE_ERROR,
  legacyBodyBool,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyLongStrict,
  legacyBodyRef,
  legacyBodyText,
} from './legacy-body.ts'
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
