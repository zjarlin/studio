import type { CallContext } from '@zjarlin/platform-http/shared'

/** 旧管理端认证响应保持未知具体类，由 system-auth 包提供实现。 */
export interface SystemAuthApi {
  login(username: unknown, password: unknown): Promise<unknown>
  refresh(refreshToken: unknown): Promise<unknown>
  revoke(accessToken: string | null): Promise<boolean>
  permissionInfo(userId: number): Promise<unknown>
  profile(userId: number): Promise<unknown>
  updateProfile(userId: number, input: unknown): Promise<boolean>
  updatePassword(
    userId: number,
    oldPassword: unknown,
    newPassword: unknown,
    accessToken: string | null,
  ): Promise<boolean>
}

/** runtime CRUD 只暴露 API 适配所需的语义，不泄漏数据库实现。 */
export interface SystemRuntimeApi {
  resources(context: CallContext): Promise<unknown>
  metadata(code: string, context: CallContext): Promise<unknown>
  page(
    code: string,
    context: CallContext,
    query: Readonly<Record<string, string>>,
  ): Promise<unknown>
  create(
    code: string,
    context: CallContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<unknown>
  update(
    code: string,
    context: CallContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<unknown>
  delete(code: string, context: CallContext, id: string): Promise<unknown>
}

/** 公共请求解析认证头。无令牌时返回匿名主体，非法令牌时抛平台认证错误。 */
export interface SystemRequestContextResolver {
  authenticated(headers: Headers): Promise<CallContext>
  anonymous(headers: Headers): CallContext
}

/** 旧管理端统一响应信封，成功码固定为零。 */
export interface LegacyEnvelope<T> {
  readonly code: 0 | 400 | 401 | 403 | 404 | 409 | 500
  readonly data: T | null
  readonly msg: string
}
