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
  /**
   * 按手机号取用户（短信登录 / 短信重置密码 / 发码的「手机号不存在」判据）。
   *
   * 与 {@link findByUsername} 分开而不是加一个 `findBy(field, value)`：手机号那条
   * 有**不同的查询语义**（同号多行时取先插入的那一行、没有 ORDER BY），把两种语义
   * 塞进一个带参数的方法，等于让「这个参数只影响排序」这种约定无处可写。
   */
  findByMobile(mobile: string): Promise<AuthUser | null>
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

/**
 * 路由层要的**短信认证面**：三个方法，`AuthSmsService` 结构化满足它。
 *
 * ## 为什么单独抽一个接口，而不是让 `route.ts` 直接收 `AuthSmsService`
 *
 * `route.ts` 的工厂是**纯函数**：`authRouteApp(auth, sms)` 拿到什么就用什么，
 * 不碰容器、不碰库。用例因此可以用「记录实现」打桩（与
 * `system-foundation` 的 `FoundationApi`、本文件里的 `AuthRepository` 同一处置），
 * 专门证明「协议怎么翻成语义」—— 而「语义怎么落库」由 `tests/auth-sms.test.ts`
 * 在真 sql.js 上证明。两件事分开之后，改 SQL 不会连带改路由的期望值。
 *
 * 直接收类也能跑，但用例就得先造一个**真** `AuthSmsService`：它要 `Db`、
 * `SmsCodeStore`、`AuthenticationServiceImpl` 四样注入 —— 于是一条「路由把
 * `scene` 原样转交给服务了吗」的断言被迫开一条真库，而它一个字都不会读库。
 *
 * `AuthSmsService` 上的 `implements` 是这份接口的唯一防线：改了方法签名却没改
 * 这里，编译期就红，不会等到某个用例用打桩实现时才发现它已经对不上。
 *
 * ## 参数为什么是 `unknown`
 *
 * 三个方法的入参全部是**请求体原文**（`body.mobile` / `body.code` / `body.scene`），
 * 类型宽容度是 JVM 的行为之一（`p2.py`：`scene: 21.0` 截断成 21、`mobile: true`
 * 先转字符串再判格式）。把它们收成 `string` / `number` 会把这段转换推到路由层，
 * 而路由层一旦提前抛错，文案与次序就会与 Service 里的那一套分叉 —— 判据只能有一处。
 */
export interface AuthSmsApi {
  /** `POST /system/auth/send-sms-code`：发一条验证码。 */
  sendCode(mobile: unknown, scene: unknown, createIp: string): Promise<boolean>
  /** `POST /system/auth/sms-login`：验证码登录，返回与口令登录同形的令牌对。 */
  login(mobile: unknown, code: unknown, usedIp: string): Promise<LoginResponse>
  /** `POST /system/auth/reset-password`：用验证码重置口令。 */
  resetPassword(
    mobile: unknown,
    code: unknown,
    password: unknown,
    usedIp: string,
  ): Promise<boolean>
}

