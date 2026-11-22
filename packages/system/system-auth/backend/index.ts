/**
 * 认证功能包的后端半边。
 *
 * 分层：`types.ts`（契约）→ `service.ts`（编排）→ `database-repository.ts`
 * （持久化）。路由在 `route.ts`，用 `defineRouteApp`（内部 `new Elysia()`）
 * 表达端点，不写 `if (method && path)`。
 *
 * 本包**不依赖宿主配置对象**：令牌五项与默认租户由调用方按 `AuthConfig`
 * 传入 —— 功能包不知道宿主的 `RuntimeConfig` 长什么样，也不知道它是从哪读的。
 */
export {
  buildAuthenticatedCallContext,
  buildCallContext,
  buildCallContextFromTenant,
  bearerToken,
  parseTenantHeaders,
} from './context.ts'
export {
  createRequestContextResolver,
} from './context-resolver.ts'
export { lenientVerifier, type PasswordPort } from './password.ts'
export { AuthenticationServiceImpl } from './service.ts'
export { DatabaseAuthRepository } from './database-repository.ts'
export { FixtureAuthRepository } from './fixture-repository.ts'
export { authRouteApp, captchaRouteApp, profileRouteApp } from './route.ts'
export {
  ensureBootstrapAdminPassword,
  PUBLIC_ADMIN_PASSWORD_HASHES,
  type BootstrapAdminResult,
  type BootstrapConfig,
  type BootstrapPasswordDatabase,
} from './bootstrap-password.ts'
export { JwtTokenService } from './tokens.ts'
export type {
  AuthConfig,
  AuthProfileRelation,
  AuthProfileUpdate,
  AuthRepository,
  AuthTokenConfig,
  AuthUser,
  LoginResponse,
  MenuNode,
  PasswordHasher,
  PasswordVerifier,
  PermissionInfoResponse,
  SessionClaims,
  TokenPair,
  UserProfileResponse,
} from './types.ts'
