import type { LoginPrincipal } from '@zjarlin/platform-http-contract/shared'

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

/**
 * 个人中心允许自助写回的字段（已规范化）。
 *
 * ## 为什么五个字段全是 `string | null` 而不是 `string`
 *
 * JVM 上 `PUT /system/user/profile/update` 是**整行覆盖**：五个列全部进 `SET`，
 * 请求体里缺席的字段写 `NULL`（实测 `{}` 把 `nickname`/`email`/... 全清成 NULL）。
 * 也就是说「没提交」与「提交空串」在库里给出同一个结果，没有第三种状态 ——
 * 那个区分（`undefined` = 不写这一列）在这条端点上根本不存在。
 *
 * 所以这里不保留 `undefined`：仓储层拿到的一定是「要写进这一列的值」，
 * `null` 就是写 NULL。留一个 `undefined` 只会让下一个人以为它是「跳过」。
 */
export interface AuthProfileUpdate {
  readonly nickname: string | null
  readonly email: string | null
  readonly mobile: string | null
  /** 库里是 `TEXT`：JVM 原样存任何非空白文本（`"abc"` / `"2.5"` / `"true"` 都进库）。 */
  readonly sex: string | null
  readonly avatar: string | null
}

/** 个人中心响应，字段与旧管理端逐字对齐。 */
export interface UserProfileResponse {
  readonly id: number
  readonly username: string
  readonly tenantId: string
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
  readonly tenantId: string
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
    readonly tenantId: string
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
  /**
   * 个人资料这条端点只需要**一行里的一个列**：`tenant_id`。用户不存在得到 `null`。
   *
   * 为什么不复用 {@link findById}：那个方法返回的是**认证聚合的读模型**（角色码、
   * 菜单树、权限快照全部解析完，五六个额外查询），而这条端点只用得上租户。
   * 更麻烦的是它的失败模式 —— `hydrate()` 会对读坏的列抛错（`requiredInteger`），
   * 那样一个「角色行有脏数据」的用户会连**改自己昵称**都 500，而 JVM 上是好的。
   * 收窄到一个标量之后，这条路径的可失败面就只有「查不到这一行」。
   */
  profileScopeOf(userId: number): Promise<ProfileScope | null>
  /**
   * 个人资料那两列的**同租户**唯一性：哪些列已经被别人占了。
   *
   * ## 三条实测口径（`:48099`，逐条改库后看回执）
   *
   * | 场景 | JVM |
   * | --- | --- |
   * | 同租户里别人的 `mobile` | `1002003001 手机号已经存在` |
   * | **跨租户**同号（`tenant_id` 2001 vs 2002） | 通过（唯一性带租户） |
   * | 对方的 `tenant_id` 是 `NULL` | 通过（`NULL` 不等于任何值，SQL 的等值语义） |
   * | 自己那一行 | 通过（排除 `userId` 自己） |
   * | 提交的 `tenantId` 是 `null` | **不带租户条件查全表** —— 实测 `admin` 行 `tenant_id` 为
   *   NULL 时，撞 2001 的行与撞 2002 的行**都**报冲突 |
   *
   * 「对方 `tenant_id` 是 NULL 不算冲突」与「自己没有租户要查全表」看起来矛盾，但两条
   * 都是实测：前者是 `where tenant_id = $1` 在三值逻辑下的自然结果，后者是 Kotlin 那个
   * `tenantId?.let { … }` 的空值分支（不加条件），不是同一个判据。
   *
   * ## 为什么返回**两个布尔**而不是「第一个冲突的列」
   *
   * 次序（`email` 先于 `mobile`）是**可见行为**：两者同时撞时 JVM 回
   * `1002003002 邮箱已经存在`。把它放进仓储等于把业务次序写进 SQL 的列顺序，
   * 而这个次序在 `service.ts` 的判据表里已经有一份 —— 两份就会漂移。
   */
  findProfileDuplicates(
    userId: number,
    tenantId: string | null,
    email: string | null,
    mobile: string | null,
  ): Promise<ProfileDuplicates>
  updateProfile(userId: number, input: AuthProfileUpdate): Promise<boolean>
  updatePassword(userId: number, passwordHash: string): Promise<boolean>
}

/** 个人资料写侧要的那一行里的一个标量。 */
export interface ProfileScope {
  readonly tenantId: string | null
}

/** 哪些列已被同租户的别人占用（见 `AuthRepository.findProfileDuplicates`）。 */
export interface ProfileDuplicates {
  readonly email: boolean
  readonly mobile: boolean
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

/** 认证服务编排所需配置：令牌、默认租户与可选的管理员应急登录校验。 */
export interface AuthConfig extends AuthTokenConfig {
  readonly DEFAULT_TENANT_ID: string
  readonly verifyAdminLoginPasswordOverride?: ((password: string) => boolean) | undefined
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

/**
 * 用户注册的输入字段。
 *
 * 四个字段都保持 `unknown`：Kotlin `AuthRegisterCommand` 五个属性全为可空，
 * 而「trim 后为空」与「格式不正确」的文案和次序由用户包统一判定。路由层若先
 * 把它们收窄成 `string`，就会把「字段缺失」与「字段类型不对」拆成两套错误。
 */
export interface RegistrationCommand {
  readonly username: unknown
  readonly nickname: unknown
  readonly password: unknown
  readonly mobile: unknown
}

/**
 * 认证路由需要的注册能力。
 *
 * 单独一层接口是为了让 `authRouteApp()` 的第三参可以是一个**普通对象**（测试桩、
 * 组合根里的替代实现）；{@link RegistrationProvider} 继承它并补上容器 token 需要的
 * 运行期身份。少这一层时路由签名只能收抽象类，用例被迫 `new` 一个子类。
 */
export interface RegistrationApi {
  register(command: RegistrationCommand): Promise<RegisteredIdentity>
}

/**
 * 注册成功后交给认证侧签发令牌的中性身份。
 *
 * `userId` 是十进制字符串，与仓内 bigint 口径一致；认证侧的协议层会把安全整数
 * 范围内的编号公开为 `number`。`tenantId` 为空表示新注册用户尚未归属租户，
 * 此时令牌省略租户声明，与 Kotlin `JwtTokenService.createToken` 相同。
 */
export interface RegisteredIdentity {
  readonly userId: string
  readonly userType: number
  readonly tenantId: string | null
}

