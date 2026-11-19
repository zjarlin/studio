import type { Http } from '@zjarlin/platform-http/backend'
import {
  isPlatformError,
  platformError,
  requirePrincipal,
  type CallContext,
} from '@zjarlin/platform-http/shared'
import { z } from 'zod'
import type { SystemAuthApi, SystemRuntimeApi } from '../shared/index.ts'

export interface AuthRouterDependencies {
  readonly auth: SystemAuthApi
}

export interface RuntimeRouterDependencies {
  readonly runtime: SystemRuntimeApi
}

/** 只索取 tRPC 构造能力，确保 REST 与 tRPC 共用宿主同一套安全底座。 */
export type SharedHttp = Pick<Http, 'procedure' | 'router'>

const LoginInput = z.object({
  username: z.string(),
  password: z.string(),
})

const RefreshInput = z.object({
  refreshToken: z.string(),
})

const ResourceInput = z.object({
  code: z.string().min(1),
})

const PageInput = ResourceInput.extend({
  query: z.record(z.string(), z.string()),
})

const CreateInput = ResourceInput.extend({
  values: z.record(z.string(), z.unknown()),
})

const UpdateInput = CreateInput

const DeleteInput = ResourceInput.extend({
  id: z.string(),
})

const REFRESH_TOKEN_ERROR_MESSAGES = new Set([
  '刷新令牌无效',
  '刷新令牌类型错误',
  '令牌缺少会话编号',
  '令牌缺少过期时间',
  '令牌缺少用户编号',
  '令牌缺少用户类型',
  '令牌权限或角色载荷无效',
  '令牌已注销',
])

/** 构造认证 tRPC router；登录与刷新匿名，权限信息要求当前登录主体。 */
export function createAuthRouter(
  http: SharedHttp,
  dependencies: AuthRouterDependencies,
) {
  const procedure = http.procedure
  const auth = dependencies.auth

  return http.router({
    login: procedure
      .input(LoginInput)
      .mutation(({ input }) => auth.login(input.username, input.password)),
    refresh: procedure
      .input(RefreshInput)
      .mutation(({ input }) => refreshSession(auth, input.refreshToken)),
    logout: procedure
      .mutation(({ ctx }) => auth.revoke(ctx.accessToken ?? null)),
    permissionInfo: procedure
      .query(({ ctx }) => auth.permissionInfo(requirePrincipal(ctx).userId)),
  })
}

/** 构造 runtime CRUD tRPC router；六个过程共用同一业务 facade。 */
export function createRuntimeRouter(
  http: SharedHttp,
  dependencies: RuntimeRouterDependencies,
) {
  const procedure = http.procedure
  const runtime = dependencies.runtime

  return http.router({
    resources: procedure
      .query(({ ctx }) => runtime.resources(requirePrincipalContext(ctx))),
    metadata: procedure
      .input(ResourceInput)
      .query(({ input, ctx }) => runtime.metadata(input.code, requirePrincipalContext(ctx))),
    page: procedure
      .input(PageInput)
      .query(({ input, ctx }) => runtime.page(
        input.code,
        requirePrincipalContext(ctx),
        input.query,
      )),
    create: procedure
      .input(CreateInput)
      .mutation(({ input, ctx }) => runtime.create(
        input.code,
        requirePrincipalContext(ctx),
        input.values,
      )),
    update: procedure
      .input(UpdateInput)
      .mutation(({ input, ctx }) => runtime.update(
        input.code,
        requirePrincipalContext(ctx),
        input.values,
      )),
    delete: procedure
      .input(DeleteInput)
      .mutation(({ input, ctx }) => runtime.delete(
        input.code,
        requirePrincipalContext(ctx),
        input.id,
      )),
  })
}

/** 把认证实现抛出的已知令牌错误归一为平台 401，未知异常原样暴露给上层日志。 */
async function refreshSession(auth: SystemAuthApi, refreshToken: string) {
  try {
    return await auth.refresh(refreshToken)
  } catch (error) {
    if (isPlatformError(error)) {
      throw error
    }
    if (error instanceof Error && REFRESH_TOKEN_ERROR_MESSAGES.has(error.message)) {
      throw platformError('authentication', error.message)
    }
    throw error
  }
}

function requirePrincipalContext(context: CallContext): CallContext {
  requirePrincipal(context)
  return context
}
