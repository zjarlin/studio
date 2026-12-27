/**
 * 认证功能包的后端半边。
 *
 * 分层：`types.ts`（契约）→ `service.ts`（编排）→ `database-repository.ts`
 * （持久化）。路由在 `route.ts`，用 `createRoutePlugin`（内部 `new Elysia()`）
 * 表达端点，不写 `if (method && path)`。
 *
 * 本包**不依赖宿主配置对象**：令牌五项与默认租户由调用方按 `AuthConfig`
 * 传入 —— 功能包不知道宿主的 `Env` 长什么样，也不知道它是从哪读的。
 */

// 副作用 import：模块求值期注册本包的环境键（`JWT_SECRET` / 派生秒数 / 启动期键）。
// 宿主 import 本包的 backend 半边即可，不维护包名清单；类型补全靠同文件的 declare module。
import './environment.ts'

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
 * （`GRM_DB` 的 token 在 `tgm-ext`，两边各自收窄，交叉验证靠这个别名）。
 */
export { AUTH_DEFAULT_TENANT_ID, type SystemAuthDbConnection } from './connection.ts'
export {
  ADMIN_USERNAME,
  DEFAULT_ADMIN_USERNAME,
  lenientVerifier,
  type PasswordPort,
} from './password.ts'
export { AuthenticationServiceImpl } from './service.ts'
export { AUTH_SERVICE } from './ports.ts'
export { ADMIN_LOGIN_PASSWORD_OVERRIDE, AdminLoginPasswordOverride } from './admin-login-override.ts'
export { BOOTSTRAP_ADMIN_GATE } from './bootstrap-gate.ts'
export { REQUEST_CONTEXT_RESOLVER_FACTORY, RequestContextResolverFactory } from './context-resolver.ts'
export { FIXTURE_AUTH_REPOSITORY_FACTORY, FixtureAuthRepositoryFactory } from './fixture-repository.ts'
/**
 * 三条短信认证端点背后的服务（`AuthSmsServiceImpl.kt` 的同构翻译）。
 *
 * 出包有两个消费方，都不是宿主装配：
 *
 * - `controller/auth-controllers.ts` 的 `@inject(AuthSmsService)` —— 它用的就是
 *   类自身做 token（本仓「服务用自身类做 token」那条约束），所以类必须能被点到名；
 * - 本包的 `tests/auth-sms.test.ts` —— 真 sql.js 上的判据与回滚断言。
 *
 * 宿主侧**不需要**任何 `bindInstance`：`@Single()` 把 provider 登记在注解注册表里，
 * 组合根一次 `getAll(ApiController)` 就把整条链拉起来了。
 */
export { AuthSmsService } from './service/auth-sms.ts'
export {
  AUTH_CONFIG,
  AUTH_PASSWORD_PORT,
  AUTH_REPOSITORY,
  RegistrationProvider,
} from './ports.ts'
export { AUTH_DATABASE_REPOSITORY, DatabaseAuthRepository } from './database-repository.ts'
export { FixtureAuthRepository } from './fixture-repository.ts'
export { authHttpPlugin, captchaHttpPlugin, profileHttpPlugin } from './route.ts'
export {
  adminUsernameOf,
  ensureBootstrapAdminPassword,
  PUBLIC_ADMIN_PASSWORD_HASHES,
  type BootstrapAdminResult,
  type BootstrapConfig,
  type BootstrapPasswordDatabase,
} from './bootstrap-password.ts'
export {
  BootstrapAdminGate,
  bootstrapConfigOf,
  runBootstrapAdminGate,
} from './bootstrap-gate.ts'
export { adminLoginPasswordOverrideOf } from './admin-login-override.ts'
export { JwtTokenService } from './tokens.ts'
export type {
  AuthConfig,
  AuthProfileRelation,
  AuthSmsApi,
  AuthProfileUpdate,
  AuthRepository,
  AuthTokenConfig,
  AuthUser,
  LoginResponse,
  MenuNode,
  PasswordHasher,
  PasswordVerifier,
  PermissionInfoResponse,
  RegisteredIdentity,
  RegistrationApi,
  RegistrationCommand,
  SessionClaims,
  TokenPair,
  UserProfileResponse,
} from './types.ts'
