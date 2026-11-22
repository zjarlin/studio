import type { LoginPrincipal } from '@zjarlin/platform-http/shared'

/** 权限树节点，字段与旧管理端协议逐字一致（`MenuNode` 的 `id` 是字符串）。 */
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

/** 个人资料里的角色或岗位摘要。 */
export interface AuthProfileRelation {
  readonly id: number | string
  readonly name: string
  readonly code?: string
}

/** 个人中心允许自助写回的字段（已规范化）。 */
export interface AuthProfileUpdate {
  readonly nickname: string
  readonly email: string
  readonly mobile: string
  readonly sex: number
  readonly avatar: string
}

/** 个人中心响应，字段与旧管理端逐字对齐。 */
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

/**
 * 认证来源返回的用户快照。
 *
 * 是**认证聚合的读模型**而不是数据库行：角色码、菜单树、权限码都已解析完，
 * 协议层拿到的就是可以直接拼响应的形状。
 */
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
  /** 认证与权限计算使用的角色编码。 */
  readonly roles: readonly string[]
  /** 个人资料展示使用的完整角色对象。 */
  readonly profileRoles?: readonly AuthProfileRelation[]
  /** 个人资料展示使用的所属岗位。 */
  readonly posts?: readonly AuthProfileRelation[]
  /** 权限信息快照中的有效权限。 */
  readonly permissions: readonly string[]
  /** 旧管理端本地权限通配码；协议层只在超级管理员快照中追加。 */
  readonly clientPermissions?: readonly string[]
  /** 签发登录令牌使用的权限；超级管理员保留旧协议的 `*:*` 登录码。 */
  readonly tokenPermissions?: readonly string[]
  readonly menus?: readonly MenuNode[]
}

/** 登录响应，字段与旧管理端逐字对齐。 */
export interface LoginResponse {
  readonly userId: number
  readonly accessToken: string
  readonly refreshToken: string
  readonly expiresTime: number
}

/** 权限信息响应，字段与旧管理端逐字对齐。 */
export interface PermissionInfoResponse {
  readonly user: {
    readonly id: number
    readonly username: string
    readonly nickname: string
    readonly email?: string
    readonly avatar: string
    readonly depts: string[]
    readonly deptIds: string[]
    readonly tenantId: number
  }
  readonly roles: string[]
  readonly permissions: string[]
  readonly menus: readonly MenuNode[]
}

/** 一对已签发令牌。 */
export interface TokenPair {
  readonly accessToken: string
  readonly refreshToken: string
  /** 访问令牌到期时刻（epoch 毫秒），旧协议 `expiresTime` 用的就是它。 */
  readonly expiresTime: number
}

/** JWT 校验后的会话声明。 */
export interface SessionClaims {
  readonly principal: LoginPrincipal
  readonly tokenType: 'access' | 'refresh'
  readonly sessionId: string
  readonly sessionExpiresAt: number
}

/** 口令校验端口。BCrypt 等具体算法由宿主注入（见 `password.ts` 的理由）。 */
export interface PasswordVerifier {
  verify(plain: string, encoded: string): Promise<boolean>
}

/** 口令摘要端口（新写入口令用）。新摘要统一 cost 12，与 Kotlin `BCryptPasswordHasher` 一致。 */
export interface PasswordHasher {
  hash(plain: string): Promise<string>
}

/**
 * 认证的持久化端口：用户快照读写、资料与密码写回。
 *
 * 认证是复杂业务（口令校验、JWT 签发/撤销、会话回查、权限快照），
 * `AuthenticationServiceImpl` 只做编排，持久化交给注入的本接口。
 * 命名一律 `Repository` —— 不再新增 `*Store`。
 */
export interface AuthRepository {
  findByUsername(username: string): Promise<AuthUser | null>
  findById(userId: number): Promise<AuthUser | null>
  updateProfile(userId: number, input: AuthProfileUpdate): Promise<boolean>
  updatePassword(userId: number, passwordHash: string): Promise<boolean>
}

/**
 * 认证服务需要的那部分运行期配置。
 *
 * 只声明真的读到的五项 —— 收窄到这些而不是整个宿主 `RuntimeConfig`，
 * 是为了让「顺手读一个 `API_PREFIX`」在这份签名上直接编译不过。
 */
export interface AuthTokenConfig {
  readonly JWT_SECRET: string
  readonly JWT_ISSUER: string
  readonly JWT_AUDIENCE: string
  readonly JWT_ACCESS_TOKEN_SECONDS: number
  readonly JWT_REFRESH_TOKEN_SECONDS: number
}

/** 认证服务编排所需配置：令牌五项 + 缺租户时的回落值。 */
export interface AuthConfig extends AuthTokenConfig {
  readonly DEFAULT_TENANT_ID: number
}
