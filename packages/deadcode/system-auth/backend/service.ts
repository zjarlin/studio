import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { platformError, type LoginPrincipal } from '@zjarlin/platform-http/shared'
import { safeIntegerOf } from '@zjarlin/scalar-kit/shared'
import {
  businessError,
  isValidAvatarUrlReference,
  LEGACY_BODY_SHAPE_ERROR,
} from '@zjarlin/system-api/backend'
import type {
  AuthConfig,
  AuthProfileUpdate,
  AuthRepository,
  AuthUser,
  LoginResponse,
  PasswordHasher,
  PasswordVerifier,
  PermissionInfoResponse,
  RegisteredIdentity,
  RegistrationApi,
  UserProfileResponse,
} from './types.ts'
import { ADMIN_USERNAME, DEFAULT_ADMIN_USERNAME, lenientVerifier } from './password.ts'
import { AUTH_CONFIG, AUTH_PASSWORD_PORT, AUTH_REPOSITORY, AUTH_SERVICE } from './ports.ts'
import { JwtTokenService } from './tokens.ts'

const SUPER_ADMIN_ROLE = 'super_admin'

/**
 * 内置管理员的登录名，**在调用期**解析。
 *
 * 为什么不在构造期注入：这一位会让类多一个构造参数，而本仓有一批用例是
 * 「从仓库根直接 `bun test`」（根目录没有 tsconfig.json，Bun 按默认装饰器语义
 * 求值）—— 那里多一个参数就变成 `Found unexpected missing metadata`。
 * `resolveService` 是本仓对「可能缺席的宿主端口」的既定读法
 * （见 `cordis-ext/resolver.ts` 的 `getServiceOptional`）：未装配返回
 * `undefined`，于是回落 `admin`，与历史部署逐字同义。
 */
function adminUsernameOf(): string {
  return getServiceOptional(ADMIN_USERNAME)?.trim() || DEFAULT_ADMIN_USERNAME
}

/**
 * 个人资料两列的业务码（`UserConstants`，逐字）。
 *
 * 不是 `platformError` 的 400 —— 前端按这两个码给不同的 toast（「该手机号已被
 * 别人使用」要提示去换号，而不是「参数错误」）。码值抄自 `USER_BUSINESS_CODE`，
 * 但**不从那里 import**：那是 `system-user` 的模型常量，认证包为了两个数字依赖
 * 整个用户模块，会把「认证能用哪些列」变成跨包耦合。
 */
const EMAIL_EXISTS = 1002003002
const MOBILE_EXISTS = 1002003001
const LEGACY_CLIENT_WILDCARD = '*:*:*'
const LEGACY_LOGIN_WILDCARD = '*:*'

/**
 * 宿主认证服务实现：集中处理密码、令牌、用户刷新和权限快照。
 *
 * 认证是复杂业务（口令校验、JWT 签发/撤销、会话回查、权限快照），所以
 * Service 只做编排，用户与会话的持久化交给注入的 `AuthRepository`。
 *
 * **不 `implements SystemAuthApi`**：那个接口在 `@zjarlin/system-api/shared`，
 * 属于旧协议适配层；功能包反向依赖它会把「协议」变成「业务的前置条件」。
 * 形状一致由宿主那一侧的结构化赋值守住（`backend-ts/src/index.ts` 里
 * `const auth: SystemAuthApi = root.di.get(AuthenticationServiceImpl)`），
 * 少一个方法就在那里编译不过，而不是在运行时才发现。
 *
 * ## 三个依赖全部走容器
 *
 * 改这个之前它是「宿主 `new AuthenticationServiceImpl(repo, config, crypto)`」。
 * 那种装配与「装一个包 = 全部 Controller 自动挂上」直接冲突：`AuthController`
 * 要注入本服务，而 `root.di.get()` 不接受调用参数 —— 只要有一处还得手工 `new`，
 * 那个 Controller 就无法由容器构造，于是必须留在宿主的清单里。
 *
 * 现在 `@Single()` + 三个 `@inject`（{@link AUTH_REPOSITORY} /
 * {@link AUTH_CONFIG} / {@link AUTH_PASSWORD_PORT}），宿主改成三行
 * `bindInstance`。副作用是**装配错误提前**：缺哪个 token，是装配期
 * `BINDING_NOT_FOUND` 并指名 token，而不是请求期某个 `undefined.verify`。
 */
@Single(AUTH_SERVICE)
export class AuthenticationServiceImpl {
  private readonly password: PasswordVerifier
  private readonly hasher: PasswordHasher
  private readonly verifyAdminLoginPasswordOverride: AuthConfig['verifyAdminLoginPasswordOverride']
  /**
   * 内置管理员的登录名（宿主按 `.env` 的 `ADMIN_USERNAME` 绑，缺省 `admin`）。
   *
   * 只有一处用途：判断「这条登录请求是不是管理员，要不要走应急密码」。
   * 写成构造注入而不是读常量，是因为它和 `ADMIN_USERNAME` 门禁、部门级联删用户
   * 必须**同一份真相** —— 三处各写一个 `'admin'` 时，改库之后的症状是启动门禁
   * 直接拒绝启动（查不到那一行），而应急密码那一支会静默失效。
   */
  readonly tokens: JwtTokenService

  constructor(
    @inject(AUTH_REPOSITORY) private readonly repository: AuthRepository,
    @inject(AUTH_CONFIG) config: AuthConfig,
    /**
     * BCrypt 能力由宿主注入（`Bun.password` 不是所有宿主都有，
     * 而本包的后端半边也会被测试与前端构建图加载 —— 见 `password.ts` 的说明）。
     *
     * 一个端口同时给 `verifier` 与 `hasher`：迁移前这里收的是
     * `{ verifier, hasher }` 两项，而宿主两处传的是**同一个对象**
     * （`backend-ts/src/index.ts` 的 `serverPassword()` 就是把它拼起来的）。
     * 拆成两个 token 只会让「拼错一半」成为可能（验签用 A、摘要用 B，
     * 症状是「改完密码就登不上」）。
     */
    @inject(AUTH_PASSWORD_PORT) crypto: PasswordVerifier & PasswordHasher,
  ) {
    this.tokens = new JwtTokenService(config)
    this.password = lenientVerifier(crypto)
    this.hasher = crypto
    this.verifyAdminLoginPasswordOverride = config.verifyAdminLoginPasswordOverride
  }

  async login(username: unknown, password: unknown): Promise<LoginResponse> {
    const normalizedUsername = requiredText(username, '登录账号不能为空')
    const normalizedPassword = requiredText(password, '密码不能为空')
    const user = await this.repository.findByUsername(normalizedUsername)
    if (user === null || !await this.verifyLoginPassword(user, normalizedPassword)) {
      throw platformError('validation', '登录失败，账号密码不正确')
    }
    if (user.status !== 1) {
      throw platformError('validation', '登录失败，账号被禁用')
    }
    return this.issue(user)
  }

  private async verifyLoginPassword(user: AuthUser, password: string): Promise<boolean> {
    if (user.username === adminUsernameOf() && this.verifyAdminLoginPasswordOverride !== undefined) {
      return this.verifyAdminLoginPasswordOverride(password)
    }
    return this.password.verify(password, user.password)
  }

  async refresh(refreshToken: unknown): Promise<LoginResponse> {
    const token = requiredText(refreshToken, '刷新令牌不能为空')
    const claims = await this.tokens.verifyRefresh(token)
    const user = await this.repository.findById(claims.principal.userId)
    if (user === null) {
      throw platformError('authentication', '刷新令牌无效')
    }
    if (user.status !== 1) {
      throw platformError('authentication', '登录失败，账号被禁用')
    }
    return this.issue(user)
  }

  async revoke(accessToken: string | null): Promise<boolean> {
    if (accessToken !== null && accessToken.length > 0) {
      await this.tokens.revokeAccessToken(accessToken)
    }
    return true
  }

  async profile(userId: number): Promise<UserProfileResponse> {
    const user = await this.repository.findById(userId)
    if (user === null) {
      throw platformError('notFound', '用户不存在')
    }
    const dept = user.deptIds?.[0] === undefined
      ? null
      : {
          id: user.deptIds[0],
          name: user.depts?.[0] ?? '',
        }
    return {
      id: user.userId,
      username: user.username,
      tenantId: user.tenantId,
      nickname: user.nickname ?? '',
      email: user.email ?? '',
      mobile: user.mobile ?? '',
      sex: user.sex ?? 0,
      avatar: user.avatar ?? '',
      createTime: user.createTime ?? null,
      dept,
      roles: (user.profileRoles ?? []).map((role) => ({ ...role })),
      posts: (user.posts ?? []).map((post) => ({ ...post })),
    }
  }

  async updateProfile(userId: number, input: unknown): Promise<boolean> {
    // 六步判据里前五步是纯函数（见 `profileChangesOf`），第六步唯一性要查库 ——
    // 次序是实测的可见行为，不能为了「一起判」把它挪到前面。
    const changes = profileChangesOf(input)
    const scope = await this.repository.profileScopeOf(userId)
    if (scope === null) {
      throw platformError('notFound', '用户不存在')
    }
    // 唯一性按**这一行的 `tenant_id`** 隔离，不是请求头里的访问租户。
    //
    // 这一句有实测代价：把 `admin` 的 `tenant_id` 改成 2001，再带 2002 的租户头打
    // 这条端点，回的是 `500 您无权访问该租户的数据` —— 适配器在更前面就拦了，
    // 走不到这里。所以「按哪一列的租户查」在能走到的那些请求里，等于
    // 「登录主体自己的租户」。
    const duplicates = await this.repository.findProfileDuplicates(
      userId,
      scope.tenantId,
      changes.email,
      changes.mobile,
    )
    // `email` 先于 `mobile`：实测两列同时撞时 JVM 回 `1002003002 邮箱已经存在`。
    if (duplicates.email) throw businessError(EMAIL_EXISTS, '邮箱已经存在')
    if (duplicates.mobile) throw businessError(MOBILE_EXISTS, '手机号已经存在')
    const updated = await this.repository.updateProfile(userId, changes)
    if (!updated) {
      throw platformError('notFound', '用户不存在')
    }
    return true
  }

  async updatePassword(
    userId: number,
    oldPasswordInput: unknown,
    newPasswordInput: unknown,
    accessToken: string | null,
  ): Promise<boolean> {
    const oldPassword = passwordOf(oldPasswordInput, '旧密码不能为空')
    const newPassword = passwordOf(newPasswordInput, '新密码不能为空')
    if (oldPassword === newPassword) {
      throw platformError('validation', '新密码不能与当前密码相同')
    }
    const user = await this.repository.findById(userId)
    if (user === null) {
      throw platformError('notFound', '用户不存在')
    }
    if (!await this.password.verify(oldPassword, user.password)) {
      throw platformError('validation', '用户密码校验失败')
    }
    const updated = await this.repository.updatePassword(userId, await this.hasher.hash(newPassword))
    if (!updated) {
      throw platformError('notFound', '用户不存在')
    }
    if (accessToken === null || accessToken.length === 0) {
      throw platformError('authentication', '未登录')
    }
    await this.tokens.revokeAccessToken(accessToken)
    return true
  }

  async permissionInfo(userId: number): Promise<PermissionInfoResponse> {
    const user = await this.repository.findById(userId)
    if (user === null) {
      throw platformError('authentication', '未登录')
    }
    return {
      user: {
        id: user.userId,
        username: user.username,
        nickname: user.nickname ?? '',
        ...(user.email === undefined ? {} : { email: user.email }),
        avatar: user.avatar ?? '',
        depts: [...(user.depts ?? [])],
        deptIds: [...(user.deptIds ?? [])],
        tenantId: user.tenantId,
      },
      roles: [...user.roles],
      permissions: snapshotPermissions(user),
      menus: [...(user.menus ?? [])],
    }
  }

  /**
   * 用一份**已解析好的用户快照**签发登录令牌。
   *
   * 只有短信登录用得到它（`AuthSmsService`）：那条路径的用户是「按手机号查出来的」，
   * 不走口令校验，但它签发的是**同一枚令牌**、同一份 `principalOf()` 快照 ——
   * 两处各拼一次 `LoginPrincipal` 会让「短信登录拿到的权限少一条」这种分叉
   * 只在其中一个入口显形。
   */
  async issueFor(user: AuthUser): Promise<LoginResponse> {
    return this.issue(user)
  }

  /**
   * `POST /system/auth/register`：注册成功后**立即**签发登录令牌。
   *
   * 与 Kotlin `AuthRegistrationController` 同构：注册服务只回一个中性身份，
   * 令牌由这里签发，权限与角色都是空集（新用户还没有任何授权）。把这两步
   * 合成一个方法而不是让路由层各调一次，是为了让「注册即登录」在只有一个
   * 入口时保持一致 —— 路由里拼 `LoginPrincipal` 会让注册与登录的载荷形状
   * 分成两处维护。
   *
   * `userId` 从十进制字符串转回安全整数：协议里 `userId` 是 JSON number，
   * 超出安全整数就无法无损表达，这时**报错**而不是静默舍入 —— 舍入会让
   * 刚注册的用户拿到一枚指向别人的令牌。
   */
  async register(
    registration: RegistrationApi,
    body: Readonly<Record<string, unknown>>,
  ): Promise<LoginResponse> {
    const identity = await registration.register({
      username: body.username,
      nickname: body.nickname,
      password: body.password,
      mobile: body.mobile,
    })
    return await this.issueRegistered(identity)
  }

  /** 注册服务交回的十进制编号 → 协议层 `number`，越界即报错。 */
  private async issueRegistered(identity: RegisteredIdentity): Promise<LoginResponse> {
    const userId = safeIntegerOf(identity.userId)
    if (userId === null) {
      throw new Error('注册用户编号超出安全整数范围')
    }
    const tokenPair = await this.tokens.issue({
      userId,
      userType: identity.userType,
      tenantId: identity.tenantId,
      permissions: [],
      roles: [],
    })
    return {
      userId,
      accessToken: tokenPair.accessToken,
      refreshToken: tokenPair.refreshToken,
      expiresTime: tokenPair.expiresTime,
    }
  }

  principalOf(user: AuthUser): LoginPrincipal {
    return {
      userId: user.userId,
      userType: user.userType,
      tenantId: user.tenantId,
      permissions: user.tokenPermissions ?? loginPermissions(user),
      roles: user.roles,
    }
  }

  private async issue(user: AuthUser): Promise<LoginResponse> {
    const tokenPair = await this.tokens.issue(this.principalOf(user))
    return {
      userId: user.userId,
      accessToken: tokenPair.accessToken,
      refreshToken: tokenPair.refreshToken,
      expiresTime: tokenPair.expiresTime,
    }
  }
}

/** 权限快照保留菜单权限，并为超级管理员补上旧客户端通配码。 */
function snapshotPermissions(user: AuthUser): string[] {
  const permissions = new Set([...user.permissions, ...(user.clientPermissions ?? [])])
  if (user.roles.includes(SUPER_ADMIN_ROLE)) {
    permissions.add(LEGACY_CLIENT_WILDCARD)
  }
  return [...permissions]
}

/** 签发令牌仍沿用旧登录码，同时保留非超级管理员的菜单权限快照。 */
function loginPermissions(user: AuthUser): readonly string[] {
  if (user.roles.includes(SUPER_ADMIN_ROLE)) {
    return [LEGACY_LOGIN_WILDCARD]
  }
  return user.permissions
}

/**
 * 请求体 → 五个待写列。
 *
 * ## 三处与「直觉」相反、全部实测（`:48099`，逐条改库后看落值）
 *
 * ### 一、`nickname` **不是**必填
 *
 * 修前这里写着 `if (nickname.length === 0) throw 用户昵称不能为空`，于是 `{}`、
 * `{"email":"a@b.c"}`、`{"sex":1}` 全被拒成 400。JVM 一律 **200**：`nickname` 是
 * 「可清空的可选项」，与 `email` / `avatar` 同一档。`{}` 的落库结果是五列全 **NULL**。
 *
 * ### 二、`sex` 不做取值校验 —— 库里它是 `TEXT`
 *
 * 修前把 `sex` 读成 `Number` 并只放行 0/1/2，于是 `"abc"` / `"2.5"` / `"true"` 都是 400。
 * 实测 JVM 全部 **200 并原样进库**（列类型 `text`，不是枚举）：`'abc'`→`abc`、
 * `'2.5'`→`2.5`、`'true'`→`true`、`'00'`→`00`。只有 `''` / 全空白 → `NULL`。
 * 唯一被拒的形状是容器（`[]` / `{}`）—— 那是**反序列化**层的事。
 *
 * ### 三、`mobile` 只判「trim 后长度为 11」，不判是不是数字
 *
 * 修前用 `/^\d{11}$/`，于是 `'1380000000a'` / `'abcdefghijk'` 都是 400。实测 JVM 全
 * **200** 并原样进库。这条容易读成「宽松」，其实是**判据落错层**：Kotlin 侧那个
 * `mobile.length != 11` 只查长度，数字形态交给唯一性查询与后续短信发送去撞。
 *
 * ## 判据次序（实测两两组合，与键序无关）
 *
 * `nickname 长度` → `email 长度` → `email 格式` → `mobile 长度` → `avatar 格式` → `mobile 唯一性`
 *
 * 最后一格在**事务里**（要查库），所以它在最后 —— 实测 `mobile` 撞别人的号再配
 * `avatar:'x'`，JVM 报的是**头像格式**。
 *
 * ## 长度用 trim 后的口径
 *
 * `' '+'a'*44+'@b.io'+' '`（trim 后 49）通过，`'  '+'a'*46+'@b.io'+'  '`（trim 后 51）
 * 报 `邮箱长度不能超过 50 个字符`。`' abcdefghijkl '`（trim 后 13）报手机号长度。
 */
function profileChangesOf(value: unknown): AuthProfileUpdate {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw platformError('validation', '请求必须是 JSON 对象')
  }
  const body = value as Record<string, unknown>
  // 逐列判「能不能读成文本」：容器（`[]` / `{}`）在这一步被拦成协议层那句固定文案
  // （Jackson 反序列化失败），不是业务文案。
  const nickname = profileText(body.nickname)
  // 长度按**码位**数：`'😀'*30` 是 30 个字符却 60 个码元，JVM 报超长 ——
  // 说明 Kotlin 侧走的是 `String.length`（UTF-16 码元）而不是码位数。
  if (nickname !== null && nickname.length > 30) {
    throw platformError('validation', '用户昵称长度不能超过 30 个字符')
  }
  const email = profileText(body.email)
  if (email !== null && email.length > 50) {
    throw platformError('validation', '邮箱长度不能超过 50 个字符')
  }
  if (email !== null && !EMAIL_PATTERN.test(email)) {
    throw platformError('validation', '邮箱格式不正确')
  }
  const mobile = profileText(body.mobile)
  if (mobile !== null && mobile.length !== 11) {
    throw platformError('validation', '手机号长度必须 11 位')
  }
  const avatar = profileText(body.avatar)
  // 判据是 Kotlin `AvatarReferenceKt.isValidAvatarUrlReference` —— 它解析用的是
  // **`java.net.URI`**（严格），不是 `new URL`（宽松）。两者的答案既不是超集也不是
  // 子集：`http:/x` / `//x` / `http://x_y/a` / `http://x:abc/` 在 `URI` 上是坏地址，
  // 而 `new URL` 全部放行；反过来 `/a%zz` 是 `URI` 的坏转义，`new URL` 也不管。
  // 逐点对拍（843 条结构化候选 + 4000 条随机串，与 jar 里的真实实现）见
  // `@zjarlin/system-api/backend` 的 `legacy-uri.ts`。
  if (avatar !== null && !isValidAvatarUrlReference(avatar)) {
    throw platformError('validation', '头像地址格式不正确')
  }
  return { nickname, email, mobile, sex: profileText(body.sex), avatar }
}

/**
 * 邮箱格式：`<local>@<domain>`。
 *
 * 实测（`:48099`，20 种形状）比「教科书正则」**宽**得多，不要照直觉收紧：
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | `'a@b..c'` / `'a@b_c.d'` / `'a@b-c.d'` / `'a@b.c!'` / `'a@b.c,d'` | 200 |
 * | `'é@b.c'`（非 ASCII local） | 200 |
 * | `'a@@b.c'` / `'a@.b'` / `'@b.c'` / `'a@b.'` / `'.@.'` / `'x y@z.w'` | 400 |
 *
 * 也就是它只查「恰好一个 `@`、两侧非空且无空白、`@` 后至少有一个 `.` 且两侧非空」。
 * 收紧会拒掉真实存量数据（`a@b..c` 这类在旧库里存在）。
 */
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/**
 * 读一个文本列：`null` 表示「清空」。
 *
 * - 缺键 / `null` / 空串 / 全空白 → `null`（整行覆盖语义下都是写 NULL）
 * - 字符串 → trim 后返回；trim 后为空 → `null`
 * - 数字 / 布尔 → **十进制文本**（JVM 上 `nickname:123` 落 `"123"`、`nickname:true` 落 `"true"`、
 *   `nickname:1.5` 落 `"1.5"` 而不是 `"1"`）
 * - 容器（`[]` / `{}`）→ 400 固定文案
 */
function profileText(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null
  }
  if (typeof value === 'string') {
    const text = value.trim()
    return text.length === 0 ? null : text
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : null
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false'
  }
  throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
}


// Kotlin `UserConstants.MIN_PASSWORD_LENGTH` / `MAX_PASSWORD_LENGTH` = 4 / 16，
// 报错文案是 `密码长度为 4-16 位`（`UserServiceImpl.requiredPassword()`）。
// 之前写成 6-16 会让 4-5 位的旧账号改密码时被拒 —— 那是个存量数据问题，
// 不靠收紧策略解决；文案也要逐字对齐，前端有按文案做分支的历史。
const MIN_PASSWORD_LENGTH = 4
const MAX_PASSWORD_LENGTH = 16

function passwordOf(value: unknown, emptyMessage: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw platformError('validation', emptyMessage)
  }
  const password = value.trim()
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw platformError(
      'validation',
      `密码长度为 ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} 位`,
    )
  }
  return password
}

function requiredText(value: unknown, message: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw platformError('validation', message)
  }
  return value.trim()
}
