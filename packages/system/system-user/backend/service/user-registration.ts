import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, saveModelOnSession, type Db, type OrmSession } from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import {
  businessError,
  currentTimestamp,
  LEGACY_BODY_SHAPE_ERROR,
  legacyIdGenerator,
} from '@zjarlin/system-api/backend'
import {
  AUTH_PASSWORD_PORT,
  RegistrationProvider,
  type PasswordHasher,
  type RegisteredIdentity,
  type RegistrationCommand,
} from '@zjarlin/system-auth/backend'
import {
  ADMIN_USER_TYPE,
  ENABLED_STATUS,
  MAX_NICKNAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  REGISTER_ENABLED_CONFIG_KEY,
  USER_BUSINESS_CODE,
} from '../model/user-model.ts'

/** 读侧同一组模型名（`db.modelNamed()` 的口径，不是表名）。 */
const USER_MODEL = 'SystemUser'
const CONFIG_MODEL = 'SystemConfig'

/** `^[a-zA-Z0-9]{4,30}$`，逐字抄自 Kotlin `USERNAME_PATTERN`。 */
const USERNAME_PATTERN = /^[a-zA-Z0-9]{4,30}$/

/**
 * 手机号判据，逐字抄自 Kotlin `MOBILE_PATTERN`。
 *
 * `[0,1,4-9]` 里的逗号**是原文的一部分**（正则字符类里它是一个字面量字符，
 * 不会被 JDK 拒绝）。去掉逗号会改变可接受集合，所以照抄不动。
 */
const MOBILE_PATTERN =
  /^(?:(?:\+|00)86)?1(?:(?:3\d)|(?:4[0,1,4-9])|(?:5[0-3,5-9])|(?:6[2,5-7])|(?:7[0-8])|(?:8\d)|(?:9[0-3,5-9]))\d{8}$/

/** 注册写侧需要的连接面：事务 + 事务内谓词读 + 按模型名写。 */
export type UserRegistrationDbConnection = Pick<
  Db,
  'transaction' | 'queriesIn' | 'modelNamed' | 'connection'
>

/** 规范化后的注册字段。`mobile` 为 `null` 表示「不填」，与空串不同。 */
export interface NormalizedRegistration {
  readonly username: string
  readonly nickname: string
  readonly password: string
  readonly mobile: string | null
}

/**
 * 用户注册（`POST /system/auth/register` 的业务半边）。
 *
 * ## 语义来源
 *
 * 逐条对齐 Kotlin：
 * - `AuthRegistrationController.register`：命令 → provider → `JwtTokenService.issue`；
 * - `UserRegistration.normalized()`：七步规范化与文案；
 * - `UserRegistrationServiceImpl.register`：事务内「开关 → 规范化 → 用户名唯一
 *   → 手机号唯一 → INSERT_ONLY」。
 *
 * ## 一处有意偏离：补写 `userType`
 *
 * Kotlin 的 `SystemUser { … }` 草稿没有写 `userType`，而 `system_users.user_type`
 * 是 `NOT NULL` —— JVM 上**任何**合法注册都以 PostgreSQL 的
 * `null value in column "user_type" violates not-null constraint` 500 结束
 * （2026-12-08 实测 `:48098`，`/tmp/register_probe.json`）。TS 侧按
 * `RegisteredIdentity` 已经声明的 `userType = ADMIN_USER_TYPE(2)` 落库：
 * 一种「本来就不可能成功」的实现细节不值得复刻，而不补这一列这条端点等于没有。
 *
 * ## 唯一性不带租户
 *
 * Kotlin 两处唯一性查询都**不**加租户条件（第三参是 `null`）。注册出来的行本身
 * 也是 `tenant_id = NULL`。所以「跨租户同名」仍然报 `1002003000` —— 这一条与
 * 用户模块读侧「一切带租户」相反，不要顺手补租户。
 */
@Single(RegistrationProvider)
export class UserRegistrationService extends RegistrationProvider {
  constructor(
    @inject(GRM_DB) private readonly db: UserRegistrationDbConnection,
    @inject(AUTH_PASSWORD_PORT) private readonly password: PasswordHasher,
  ) {
    super()
  }

  async register(command: RegistrationCommand): Promise<RegisteredIdentity> {
    return await this.db.transaction(async (session) => {
      // ① 开关先于一切字段判据：关闭状态下提交坏字段，JVM 回的是「注册功能已关闭」。
      await this.requireRegistrationEnabled(session)
      const normalized = normalizeRegistration(command)
      // ② 唯一性查询与 INSERT 在同一事务中，次序与 Kotlin 一致。现有表没有
      //    username / mobile 的唯一约束，因此这里不承诺跨事务并发注册的互斥；
      //    本轮用例覆盖的是串行冲突与失败回滚。
      await this.requireUsernameAvailable(session, normalized.username)
      await this.requireMobileAvailable(session, normalized.mobile)

      // ③ INSERT_ONLY：与 Kotlin `setMode(SaveMode.INSERT_ONLY)` 同义。
      const userId = legacyIdGenerator.next()
      const now = currentTimestamp()
      const passwordHash = await this.password.hash(normalized.password)
      await saveModelOnSession(this.db, session)(
        this.db.modelNamed(USER_MODEL),
        {
          id: userId,
          createTime: now,
          updateTime: now,
          creator: null,
          updater: null,
          tenantId: null,
          username: normalized.username,
          nickname: normalized.nickname,
          password: passwordHash,
          mobile: normalized.mobile,
          status: ENABLED_STATUS,
          userType: ADMIN_USER_TYPE,
        },
        { root: 'INSERT' },
      )

      return {
        userId,
        userType: ADMIN_USER_TYPE,
        tenantId: null,
      }
    })
  }

  /**
   * `requireRegistrationEnabled()`：`system.user.register-enabled` 的**第一行**
   * value 必须严格等于 `"true"`。
   *
   * 不用 `String(value).trim()`：Kotlin 判据是 `enabled != "true"`，`TRUE` / ` true `
   * 都不算开启。宽一分会让一个本该关闭的环境接受公开注册。
   */
  private async requireRegistrationEnabled(session: OrmSession): Promise<void> {
    const rows = await this.db
      .queriesIn<{ readonly value: unknown }>(session, CONFIG_MODEL, ['value'])
      .range({
        filters: [{
          kind: 'equals' as const,
          property: 'key',
          value: REGISTER_ENABLED_CONFIG_KEY,
        }],
        limit: 1,
      })
    if (rows[0]?.value !== 'true') {
      throw businessError(
        USER_BUSINESS_CODE.USER_REGISTER_DISABLED,
        '注册功能已关闭',
      )
    }
  }

  private async requireUsernameAvailable(
    session: OrmSession,
    username: string,
  ): Promise<void> {
    const hits = await this.db
      .queriesIn<{ readonly id: unknown }>(session, USER_MODEL, ['id'])
      .range({
        filters: [{ kind: 'equals' as const, property: 'username', value: username }],
        limit: 1,
      })
    if (hits.length > 0) {
      throw businessError(
        USER_BUSINESS_CODE.USERNAME_EXISTS,
        '用户账号已经存在',
      )
    }
  }

  private async requireMobileAvailable(
    session: OrmSession,
    mobile: string | null,
  ): Promise<void> {
    if (mobile === null) {
      return
    }
    const hits = await this.db
      .queriesIn<{ readonly id: unknown }>(session, USER_MODEL, ['id'])
      .range({
        filters: [{ kind: 'equals' as const, property: 'mobile', value: mobile }],
        limit: 1,
      })
    if (hits.length > 0) {
      throw businessError(
        USER_BUSINESS_CODE.MOBILE_EXISTS,
        '手机号已经存在',
      )
    }
  }
}

/**
 * 请求体四字段 → 规范化注册命令。
 *
 * ## 字段读法
 *
 * Kotlin 的 `AuthRegisterCommand` 五个属性全是 `var String?`，Jackson 对
 * `String` 的转换收**字符串、数字、布尔**；容器（数组 / 对象）是反序列化失败，
 * 在 JVM 上表现为固定的「请求体缺失、格式错误或 Content-Type 不受支持」
 * （2026-12-08 实测 `username: []` / `{}` 都回这一句）。所以这里把容器直接
 * 抛成同一条平台错误，而不是当成「缺失」走到「用户账号不能为空」。
 *
 * `undefined`（缺键）与 `null` 同义：都读成「没填」，由各自的必填判据报文案。
 *
 * ## 七步次序与文案
 *
 * | 步 | 判据 | 文案 |
 * | --- | --- | --- |
 * | 1 | username trim 后为空 | 用户账号不能为空 |
 * | 2 | 不匹配 `^[a-zA-Z0-9]{4,30}$` | 用户账号由 4-30 位数字、字母组成 |
 * | 3 | nickname trim 后为空 | 用户昵称不能为空 |
 * | 4 | nickname 长度 > 30 | 用户昵称长度不能超过 30 个字符 |
 * | 5 | password trim 后为空 | 密码不能为空 |
 * | 6 | password trim 后长度不在 4..16 | 密码长度为 4-16 位 |
 * | 7 | mobile trim 后非空且不匹配 | 手机号格式不正确 |
 *
 * 全部以 `4` 为门槛的**业务校验**在写库之前跑完，所以校验失败不会留下半行。
 */
export function normalizeRegistration(
  command: RegistrationCommand,
): NormalizedRegistration {
  const username = requiredRegistrationText(command.username, '用户账号不能为空')
  if (!USERNAME_PATTERN.test(username)) {
    throw platformError('validation', '用户账号由 4-30 位数字、字母组成')
  }
  const nickname = requiredRegistrationText(command.nickname, '用户昵称不能为空')
  if (nickname.length > MAX_NICKNAME_LENGTH) {
    throw platformError('validation', '用户昵称长度不能超过 30 个字符')
  }
  const password = requiredRegistrationText(command.password, '密码不能为空')
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw platformError('validation', '密码长度为 4-16 位')
  }
  const mobile = optionalRegistrationText(command.mobile)
  if (mobile !== null && !MOBILE_PATTERN.test(mobile)) {
    throw platformError('validation', '手机号格式不正确')
  }
  return { username, nickname, password, mobile }
}

/** 必填文本：缺键 / null / trim 后为空 → 给定文案的 400。 */
function requiredRegistrationText(value: unknown, message: string): string {
  const text = textOf(value)?.trim() ?? ''
  if (text.length === 0) {
    throw platformError('validation', message)
  }
  return text
}

/** 可选文本：缺键 / null / trim 后为空 → `null`。 */
function optionalRegistrationText(value: unknown): string | null {
  const text = textOf(value)?.trim() ?? ''
  return text.length === 0 ? null : text
}

/**
 * Jackson `String?` 的标量读法：字符串原样、数字与布尔转十进制文本。
 *
 * 容器抛 {@link LEGACY_BODY_SHAPE_ERROR} 那一句：那是 `call.receive<T>()` 在 JVM 上
 * 撞 Jackson 反序列化失败时回给客户端的固定文案（实测，见 `normalizeRegistration`
 * 的注释）。`NaN` / `Infinity` 不可能来自 `JSON.parse`，所以不额外分支。
 */
function textOf(value: unknown): string | null | undefined {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
}
