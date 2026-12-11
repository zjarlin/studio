import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { businessError, legacyBodyInt, legacyBodyText } from '@zjarlin/system-api/backend'
import {
  ADMIN_SMS_SCENES,
  AUTH_LOGIN_USER_DISABLED,
  AUTH_MOBILE_NOT_EXISTS,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  MOBILE_PATTERN,
  SMS_CODE_SCENES,
  SmsCodeStore,
  USER_ENABLED_STATUS,
  USER_MOBILE_NOT_EXISTS,
  smsCodeSceneOf,
  type SmsCodeScene,
} from '@zjarlin/system-sms-ui/backend'
import { AUTH_PASSWORD_PORT, AUTH_REPOSITORY } from '../ports.ts'
import { AuthenticationServiceImpl } from '../service.ts'
import type { AuthRepository, AuthSmsApi, LoginResponse, PasswordHasher } from '../types.ts'

/**
 * `system-auth` 的三条**短信认证**端点背后的服务，Kotlin
 * `AuthSmsServiceImpl.kt`（`lib/system/user/src/main/kotlin/…/generated/service/AuthSmsServiceImpl.kt`）
 * 的同构翻译。
 *
 * ## 为什么它不在 `AuthenticationServiceImpl` 里
 *
 * 两个类共同的只有「签发令牌」一件事。合成一个会把三类互不相干的判据塞进同一个类：
 * 口令（BCrypt + 令牌）、资料（可写字段）、验证码（频率 + 每日上限 + 已用 + 过期）。
 * Kotlin 侧就是两个类，而且 `AuthSmsServiceImpl` 实现的是 `SmsAuthenticationProvider`
 * 这个**独立 SPI** —— 「短信只是认证的一种 provider」。
 *
 * 三样依赖各自是容器 token：
 *
 * | 依赖 | 为什么是它 |
 * | --- | --- |
 * | `AUTH_REPOSITORY` | 按手机号找用户（`findByMobile`），与口令登录同一个仓储 |
 * | `AUTH_PASSWORD_PORT` | 重置密码要写新摘要，cost 12 与 Kotlin `BCryptPasswordHasher` 一致 |
 * | `SmsCodeStore` | 发码 / 核销；它只认 `session`，事务边界在本类 |
 *
 * `AuthenticationServiceImpl` 被注入**只为一件事**：`issueFor()`。令牌是它的私有
 * 状态（密钥、撤销表），另拼一份会让「注销之后短信签发的令牌仍然有效」。
 *
 * ## 事务边界：三条方法各开一个，且这是**可见行为**
 *
 * Kotlin 三条方法体都是 `transaction { … }`。它不是「顺手加的保护」：
 * `/root/wt-probe/sms/p6.py` 实测三支 —— 手机号未注册 / 账号被禁用 / 重置密码时
 * 密码不合策略，三种失败之后 `system_sms_code.used` 都还是 `false`。也就是说
 * `consume()` 写的 `used = true` 被**回滚**了，用户还能拿同一个码重试。
 *
 * ## 客户端地址
 *
 * `createIp` / `usedIp` 都取自**套接字对端**（`clientIpOf(request)`），与 Kotlin
 * `call.request.origin.remoteHost` 同源。`X-Forwarded-For` / `X-Real-IP`
 * **一个都不采信**：`/root/wt-probe/sms/p4.py` 四组实测，JVM 落库恒为 socket 对端
 * `172.16.1.1`（`impl-web-ktor` 没装 `XForwardedHeaders`，全仓 grep 为零命中）。
 * 拿不到地址的宿主（进程内用例、CLI）写空串：`system_sms_code.create_ip` 是
 * NOT NULL，把「发一条验证码」变成 500 的代价远大于少一个 IP。
 */
@Single()
export class AuthSmsService implements AuthSmsApi {
  constructor(
    @inject(AUTH_REPOSITORY) private readonly repository: AuthRepository,
    @inject(AUTH_PASSWORD_PORT) private readonly hasher: PasswordHasher,
    @inject(SmsCodeStore) private readonly codes: SmsCodeStore,
    /**
     * 只收 `transaction`：短信认证要的是一条**事务边界**，不是「顺手能读整库」。
     * 收窄成 `Pick` 之后，将来有人在 `resetPassword` 里直接 `db.queries(…)` 会
     * 编译不过 —— 那条读会跑在池上、脱离本方法的事务，而它看起来完全正常。
     */
    @inject(GRM_DB) private readonly db: Pick<Db, 'transaction'>,
    @inject(AuthenticationServiceImpl) private readonly auth: AuthenticationServiceImpl,
  ) {}

  /**
   * `POST /system/auth/send-sms-code`：发一条验证码。
   *
   * 判据顺序（`/root/wt-probe/sms/{p1,p2,p6}.py` 逐条实测）：
   *
   * | 顺序 | 判据 | 失败 |
   * | --- | --- | --- |
   * | 1 | `mobile` 非空白 | 400 `手机号不能为空` |
   * | 2 | `mobile` 匹配 `MOBILE_PATTERN` | 400 `手机号格式不正确` |
   * | 3 | `scene` 属于 `{21,22,23}` | 400 `不支持的短信发送场景` |
   * | 4 | 非注册场景时手机号**必须已存在** | 业务码 `1002000007 手机号不存在` |
   * | 5 | `SmsCodeStore.send()`（60s 间隔 / 每日 10 条） | `1002014005` / `1002014004` |
   *
   * 第 4 条只对 `ADMIN_REGISTER`（22）之外的场景生效：注册天生是「还没有这个用户」。
   * 实测 `scene=22` 用任意手机号都能成功并落 `system_sms_code` 一行。
   */
  async sendCode(mobile: unknown, scene: unknown, createIp: string): Promise<boolean> {
    return this.db.transaction(async (session) => {
      const normalizedMobile = requiredMobile(mobile)
      const smsScene = requireAdminScene(scene)
      if (
        smsScene.name !== 'ADMIN_REGISTER'
        && await this.repository.findByMobile(normalizedMobile) === null
      ) {
        throw businessCode(AUTH_MOBILE_NOT_EXISTS, '手机号不存在')
      }
      await this.codes.send(session, normalizedMobile, smsScene, createIp)
      return true
    })
  }

  /**
   * `POST /system/auth/sms-login`：验证码登录，返回与口令登录**同形**的令牌对。
   *
   * 判据顺序（`p1` / `p6` / `p7` 实测）：
   *
   * | 顺序 | 判据 | 失败 |
   * | --- | --- | --- |
   * | 1 | `mobile` 非空白 / 格式 | 400 |
   * | 2 | `code` 非空白 | 400 `验证码不能为空` |
   * | 3 | 核销验证码 | `1002014000` / `1002014001` / `1002014002` |
   * | 4 | 手机号查得到用户 | `1002003010 该手机号尚未注册` |
   * | 5 | 用户 `status == 1` | `1002000001 登录失败，账号被禁用` |
   *
   * 第 3 条在 4 之前是**可见**的：`p6` 里「未注册手机号 + 有效码」回的是
   * 「该手机号尚未注册」，且那行码在校验后仍是 `used = false` —— 核销被回滚了。
   * 把 4 提前到 3 会让「拿一个有效码试手机号是否注册」变成一次不烧码的探测。
   *
   * 权限快照直接复用口令登录那一份（`AuthenticationServiceImpl.issueFor` →
   * `principalOf`）：超管 `['*:*']`、其余是菜单权限。Kotlin 的
   * `toSmsLoginIdentity()` 算的是同一件事（`SUPER_ADMIN_ROLE in roleCodes` →
   * `WILDCARD_PERMISSION`，否则 `roles.flatMap { it.menus }` 的权限），
   * 两处各算一遍迟早会在某一支上分叉。
   */
  async login(mobile: unknown, code: unknown, usedIp: string): Promise<LoginResponse> {
    return this.db.transaction(async (session) => {
      const normalizedMobile = requiredMobile(mobile)
      const normalizedCode = requiredText(code, '验证码不能为空')
      await this.codes.consume(
        session,
        normalizedMobile,
        normalizedCode,
        sceneOf('ADMIN_LOGIN'),
        usedIp,
      )
      const user = await this.repository.findByMobile(normalizedMobile)
      if (user === null) {
        throw businessCode(USER_MOBILE_NOT_EXISTS, '该手机号尚未注册')
      }
      if (user.status !== USER_ENABLED_STATUS) {
        throw businessCode(AUTH_LOGIN_USER_DISABLED, '登录失败，账号被禁用')
      }
      return this.auth.issueFor(user)
    })
  }

  /**
   * `POST /system/auth/reset-password`：用验证码重置口令（不需要旧口令）。
   *
   * 判据顺序（`p7` 逐条实测，八组）：
   *
   * | 顺序 | 判据 | 失败 |
   * | --- | --- | --- |
   * | 1 | `mobile` 非空白 / 格式 | 400 |
   * | 2 | 手机号查得到用户 | `1002003010` |
   * | 3 | `code` 非空白 | 400 `验证码不能为空` |
   * | 4 | `password` 非空白、长度 4–16 | 400 `密码不能为空` / `密码长度为 4-16 位` |
   * | 5 | 核销验证码 | `1002014xxx` |
   * | 6 | 写新摘要（`update_time` 同时被 bump，`p8.py` 实测） | — |
   *
   * 第 2 条在 3/4 之前：`p1` 里「未注册手机号 + 缺 code」回的是「该手机号尚未注册」。
   * 第 4 条在 5 之前：`p7` 里「短 code + 短密码」回的是密码长度那条 —— 若先核销，
   * 用户会因为「密码填短了」白烧一个验证码。
   *
   * 密码按 **trim 后**的长度判定、并**按 trim 后的值**取摘要（Kotlin 的
   * `required()` 先 trim 再 `takeIf(isNotEmpty)`），所以八个空格回的是
   * `密码不能为空` 而不是长度错。
   */
  async resetPassword(
    mobile: unknown,
    code: unknown,
    password: unknown,
    usedIp: string,
  ): Promise<boolean> {
    return this.db.transaction(async (session) => {
      const normalizedMobile = requiredMobile(mobile)
      const user = await this.repository.findByMobile(normalizedMobile)
      if (user === null) {
        throw businessCode(USER_MOBILE_NOT_EXISTS, '该手机号尚未注册')
      }
      const normalizedCode = requiredText(code, '验证码不能为空')
      const normalizedPassword = requiredPassword(password)
      await this.codes.consume(
        session,
        normalizedMobile,
        normalizedCode,
        sceneOf('ADMIN_RESET_PASSWORD'),
        usedIp,
      )
      await this.repository.updatePassword(user.userId, await this.hasher.hash(normalizedPassword))
      return true
    })
  }
}

/**
 * 造一个**业务码**错误：HTTP 恒 200，`body.code` 是那一串数字。
 *
 * `system-auth` 之前只抛平台错误（`platformError`），因为口令登录的失败都是
 * 400/401。短信这条路不一样：`1002003010` / `1002000001` / `1002000007` 都是
 * Kotlin `BusinessException`，前端按码分支（「该手机号尚未注册」要引导去注册页）。
 *
 * 用 `system-api` 的 `businessError()` 而不是自己 `Object.assign` 一个带符号的
 * `Error`：那个符号（`Symbol.for('zjarlin.platform-http.business-code')`）
 * 只是**层间标识**，而适配器在重建信封时用 `isBusinessError()`（`instanceof`）
 * 判类。只带符号的普通 `Error` 能过符号那条通道、过不了 `instanceof` ——
 * 两套判据分叉之后，「为什么这条错误没进信封」会变成一个只在某一层复现的谜。
 */
function businessCode(code: number, message: string): Error {
  return businessError(code, message)
}

/**
 * `String?.required("…")`：trim 后非空。
 *
 * Jackson 的强制转换交给 `legacyBodyText`，业务侧的 trim 留在这里 —— 两层不能合并：
 * `mobile: true` 在 JVM 上是 `"true"` 再 trim（→ 格式错），而在解析层 trim 会让
 * 「格式错」与「空」的先后次序变掉（`p2.py` 实测 `mobile: true` → 手机号格式不正确）。
 */
function requiredText(value: unknown, message: string): string {
  const text = legacyBodyText(fieldOf(value), 'value')
  if (typeof text !== 'string' || text.trim().length === 0) {
    throw platformError('validation', message)
  }
  return text.trim()
}

/**
 * 一个请求体字段 → `legacyBody*` 认的「单键体」。
 *
 * ## 为什么 `undefined` 必须先折成 `null`
 *
 * 路由层交给服务的 `body.mobile` / `body.scene` 在**缺键**时是 `undefined`，
 * 而 Kotlin 侧缺键与显式 `null` 反序列化成**同一个值**（DTO 的可空属性就是 `null`）。
 * `legacyBodyText()` 的判据却是「键在不在」（`key in body`）：把
 * `{ value: undefined }` 递进去，`present()` 为真、`raw` 又不是字符串/数字/布尔，
 * 于是落进「容器」那条分支抛 `请求体缺失、格式错误或 Content-Type 不受支持`。
 *
 * 实测分叉（`p2.py`）：`{"mobile": null}` 回 `手机号不能为空`、
 * `{"mobile": true}` 回 `手机号格式不正确`；缺键那一条在 JVM 上与 `null` 同路。
 * 不折这一下，`POST /system/auth/send-sms-code {}` 会回一句「请求体缺失」——
 * 而请求体是合法的 JSON 对象，那句话把用户指向了错误的方向。
 */
function fieldOf(value: unknown): Readonly<Record<string, unknown>> {
  return value === undefined ? { value: null } : { value }
}

/** `String?.requiredMobile()`：`required("手机号不能为空")` + `MOBILE_PATTERN`。 */
function requiredMobile(value: unknown): string {
  const mobile = requiredText(value, '手机号不能为空')
  if (!MOBILE_PATTERN.test(mobile)) {
    throw platformError('validation', '手机号格式不正确')
  }
  return mobile
}

/**
 * `String?.requiredPassword()`：`required("密码不能为空")` + 长度 `[4, 16]`。
 *
 * 文案是 `密码长度为 4-16 位`（`UserServiceImpl.requiredPassword()` 的原文），
 * 长度常量来自 `UserConstants`（4 / 16）—— 与个人中心改密码同一套。写成 6-16
 * 会让 4–5 位的旧账号重置不了，而那是个存量数据问题，不该靠收紧策略解决。
 */
function requiredPassword(value: unknown): string {
  const password = requiredText(value, '密码不能为空')
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw platformError(
      'validation',
      `密码长度为 ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} 位`,
    )
  }
  return password
}

/**
 * `Int?` 的 `scene` → `ADMIN_SMS_SCENES` 里的那一个。
 *
 * 用 `legacyBodyInt` 而不是 `Number()`：`scene: 21.0` 在 Jackson 上是 **21**
 * （`Int` 从浮点截断，实测能走到发码那一步），而 `scene: "abc"` / `true` / `[21]` /
 * `{"a":1}` 都是 400「请求体缺失、格式错误或 Content-Type 不受支持」——
 * 四条都在 `p2.py` 里逐条打过。`Number('21.5')` 会得到 21.5、`Number(true)` 得到 1，
 * 两条都与 JVM 分叉。
 */
function requireAdminScene(value: unknown): SmsCodeScene {
  const raw = legacyBodyInt(fieldOf(value), 'value')
  const scene = raw === undefined || raw === null ? null : smsCodeSceneOf(raw)
  if (scene === null || !ADMIN_SMS_SCENES.has(scene.value)) {
    throw platformError('validation', '不支持的短信发送场景')
  }
  return scene
}

/** 按名字取场景：三个 `value` 写死不如按名查，将来加场景时不会静默错位。 */
function sceneOf(name: (typeof SMS_CODE_SCENES)[number]['name']): SmsCodeScene {
  const scene = SMS_CODE_SCENES.find((candidate) => candidate.name === name)
  if (scene === undefined) {
    throw new Error(`SMS_CODE_SCENES 里没有 ${name}（枚举被人改过？）`)
  }
  return scene
}
