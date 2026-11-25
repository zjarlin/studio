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
  buildAuthenticatedHttpContext,
  buildHttpContext,
  buildHttpContextFromTenant,
  bearerToken,
  parseTenantHeaders,
} from './context.ts'
export {
  createRequestContextResolver,
} from './context-resolver.ts'
/**
 * 连接面 + 回落租户 token。
 *
 * 两者都必须出包：宿主装配要 `root.di.bindInstance(AUTH_DEFAULT_TENANT_ID, …)`，
 * 而它绑进容器的那条连接还得能被类型检查认出来是 `SystemAuthDbConnection`
 * （`GRM_DB` 的 token 在 `grm-db`，两边各自收窄，交叉验证靠这个别名）。
 */
export { AUTH_DEFAULT_TENANT_ID, type SystemAuthDbConnection } from './connection.ts'
export { lenientVerifier, type PasswordPort } from './password.ts'
export { AuthenticationServiceImpl } from './service.ts'
export {
  AUTH_CONFIG,
  AUTH_PASSWORD_PORT,
  AUTH_REPOSITORY,
} from './ports.ts'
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
