import type { LoginPrincipal } from '@zjarlin/platform-http/shared'

/** 权限树节点保持旧管理端字段。 */
export interface MenuNode {
  readonly id: string
  readonly parentId?: string
  readonly name: string
  readonly path: string
  readonly component?: string
  readonly componentName?: string
  readonly icon?: string
  readonly visible?: boolean
  readonly keepAlive?: boolean
  readonly alwaysShow?: boolean
  readonly type?: number
  readonly status?: number
  readonly sort?: number
  readonly children?: readonly MenuNode[]
}

/** 资料中的角色或岗位摘要。 */
export interface AuthProfileRelation {
  readonly id: number | string
  readonly name: string
  readonly code?: string
}

/** 资料修改允许写回的字段。 */
export interface AuthProfileUpdate {
  readonly nickname: string
  readonly email: string
  readonly mobile: string
  readonly sex: number
  readonly avatar: string
}

/** 个人中心响应。 */
export interface UserProfileResponse {
  readonly id: number
  readonly username: string
  readonly tenantId: number
  readonly nickname: string
  readonly email: string
  readonly mobile: string
  readonly sex: number
  readonly avatar: string
  readonly createTime: string | number | null
  readonly dept: AuthProfileRelation | null
  readonly roles: readonly AuthProfileRelation[]
  readonly posts: readonly AuthProfileRelation[]
}

/** 认证来源返回的完整用户快照。 */
export interface AuthUser {
  readonly userId: number
  readonly username: string
  readonly password: string
  readonly nickname?: string
  readonly email?: string
  readonly mobile?: string
  readonly sex?: number
  readonly avatar?: string
  readonly createTime?: string | number
  readonly depts?: readonly string[]
  readonly deptIds?: readonly string[]
  readonly tenantId: number
  readonly userType: number
  readonly status: number
  readonly sessionVersion: number
  readonly roles: readonly string[]
  readonly profileRoles?: readonly AuthProfileRelation[]
  readonly posts?: readonly AuthProfileRelation[]
  readonly permissions: readonly string[]
  readonly clientPermissions?: readonly string[]
  readonly tokenPermissions?: readonly string[]
  readonly menus?: readonly MenuNode[]
}

/** 登录响应。 */
export interface LoginResponse {
  readonly userId: number
  readonly accessToken: string
  readonly refreshToken: string
  readonly expiresTime: number
}

/** 持久会话记录；时间使用 Unix 秒，双方言无需时区转换。 */
export interface AuthSession {
  readonly sessionId: string
  readonly userId: number
  readonly sessionVersion: number
  readonly expiresAt: number
}

/** JWT 签发结果携带会话编号，供服务层立即持久化。 */
export interface TokenPair extends AuthSession {
  readonly accessToken: string
  readonly refreshToken: string
  readonly accessExpiresAt: number
  readonly expiresTime: number
}

/** JWT 校验后的会话声明。 */
export interface SessionClaims {
  readonly principal: LoginPrincipal
  readonly tokenType: 'access' | 'refresh'
  readonly sessionId: string
  readonly sessionVersion: number
  readonly sessionExpiresAt: number
}

/**
 * 认证的持久化仓储：用户快照、资料/密码写回与持久会话。
 *
 * 认证是复杂业务（口令、令牌、会话撤销、权限快照），由 `AuthenticationServiceImpl`
 * 注入本 Repository；命名统一用 `Repository`，不要再新增 `*Store`。
 */
export interface AuthRepository {
  findByUsername(username: string): Promise<AuthUser | null>
  findById(userId: number): Promise<AuthUser | null>
  updateProfile(userId: number, input: AuthProfileUpdate): Promise<boolean>
  changePassword(userId: number, passwordHash: string): Promise<boolean>
  createSession(session: AuthSession): Promise<void>
  renewSession(session: AuthSession): Promise<boolean>
  revokeSession(sessionId: string, revokedAt: number): Promise<void>
  assertSession(claims: SessionClaims, now: number): Promise<void>
}

