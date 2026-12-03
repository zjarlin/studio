/**
 * OAuth2 **协议端点**的服务层：client 校验、scope 判定、令牌签发与校验。
 *
 * ## 为什么它与 `system-auth` 的 `JwtTokenService` 并存，而不是复用
 *
 * 两套**签发的令牌形态不同**，混用会让两边同时坏：
 *
 * | 维度 | `system-auth`（管理端登录） | 本文件（OAuth2 协议） |
 * | --- | --- | --- |
 * | 令牌形态 | HS256 **JWT**（`jose`，含 `sid`/`userId`/`permissions`） | **32 位十六进制随机串** |
 * | 存哪 | 不落库（会话撤销在进程内 `Map`） | `system_oauth2_access_token` / `_refresh_token` 两表 |
 * | 谁用 | 本仓前端（`Authorization: Bearer <jwt>`） | **第三方 OAuth2 客户端** |
 * | scope | 无（权限点是 `permissions`） | `user.read` / `user.write`，按 scope 判 403 |
 *
 * 实测（`:48098`）：`client_credentials` 签出的 `access_token` 是
 * `357b369ba2b2479f9c8acc428c215b6c` —— 32 位 hex，不是 JWT。用它打
 * `/system/oauth2/user/get` 能过认证（`scope` 不够时回
 * `403 缺少授权范围: user.read`），而用 JWT 打同一路径是 **401 空体**。
 * 也就是说这两套令牌**各认一边**，本仓没有一条把它们统一起来的路径。
 *
 * 所以 OAuth2 这条链必须自己实现，但可以复用两样东西：
 *
 * - `AuthRepository`（`findByUsername` / `findById`）—— 用户名 → 用户快照；
 * - `PasswordPort` —— `/token` 的 `password` grant 要校验口令。
 *
 * ## 判据全部来自实测，逐条列在方法上
 *
 * 每一条的错误码都是**用户可见的契约**：前端按 `code` 分支，第三方客户端按
 * `code` 决定重试还是报错。所以这里不写「大概合理」的值，全部照抄。
 */
import { platformError } from '@zjarlin/platform-http/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/grm-db/backend'
import {
  AUTH_PASSWORD_PORT,
  AUTH_REPOSITORY,
  type AuthRepository,
  type PasswordPort,
} from '@zjarlin/system-auth/backend'
import { dateTimeText } from '@zjarlin/date-kit/shared'
import { businessError, legacyDateText, legacyIdGenerator } from '@zjarlin/system-api/backend'
import type { Db } from '@zjarlin/grm-db/backend'
import {
  TOKEN_GRANT_TYPES,
  type OAuth2AccessTokenRow,
  type OAuth2CheckTokenResponse,
  type OAuth2ClientRow,
  type OAuth2DeptInfo,
  type OAuth2PostInfo,
  type OAuth2RefreshTokenRow,
  type OAuth2TokenResponse,
  type OAuth2UserInfo,
  type TokenGrantType,
} from '../model/protocol-model.ts'

/** 本包需要的最小 `Db` 表面（与 `TokenReadService` 同一条理由，见那里的 `TokenDb`）。 */
export type ProtocolDb = Pick<Db, 'selects' | 'inserts' | 'updates' | 'deletes' | 'connection'>

const CLIENT_MODEL = 'OAuth2Client'
const ACCESS_TOKEN_MODEL = 'OAuth2AccessToken'
const REFRESH_TOKEN_MODEL = 'OAuth2RefreshToken'

/** `system_oauth2_client` 里本层用得上的列（属性名，驼峰）。 */
const CLIENT_PROPERTIES: readonly string[] = [
  'clientId',
  'name',
  'status',
  'secret',
  'accessTokenValiditySeconds',
  'refreshTokenValiditySeconds',
  'authorizedGrantTypes',
  'scopes',
  'autoApproveScopes',
  'redirectUris',
]

/**
 * `/user/*` 投影的用户列（属性名，驼峰）。
 *
 * 二十列 = `system_users` 里**响应可能出现**的全部列。不在名单里的三列与它们的
 * 理由（都是实测「填了也不出现」）：
 *
 * | 列 | 为什么不在 |
 * | --- | --- |
 * | `password` | 任何情况下都不进响应 |
 * | `creator` / `updater` | 填了也不出现（探针里给 `7` / `8`，响应里没有） |
 * | `deptId` / `currentAreaId` | 填了也不出现（探针里给 `777` / `555`） |
 *
 * 二十列里只有 `id` / `createTime` / `status` / `username` / `userType` 是
 * `NOT NULL`（+ `leaf_flag` 那类在别的表），其余在 NULL 时**整个键不出现**
 * —— 见 `userInfoOfId()` 的注释。
 */
const USER_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'avatar', 'detailAddress', 'email', 'entryDate',
  'idCard', 'loginDate', 'loginIp', 'mobile', 'nation', 'nativePlace', 'nickname',
  'realname', 'remark', 'sex', 'status', 'tenantId', 'userType', 'username', 'workNo',
]

/**
 * client 的 `status` 值 `1` 表示**启用**。
 *
 * 实测（`:48098`）：`cid1` 的 `status=1`，用它的 `client_id` 打 `check-token`
 * 走到 secret 校验；其余四行（`c` / `ci` / `default` / `m2cf27a`）`status=0`，
 * 一律回 `1002020002 OAuth2 客户端已禁用`。
 */
const CLIENT_STATUS_ENABLED = 1

/** OAuth2 错误码。全部实测自 `:48098`，是用户可见的契约。 */
const OAUTH2_CLIENT_NOT_FOUND = 1002020000
const OAUTH2_CLIENT_DISABLED = 1002020002
const OAUTH2_UNSUPPORTED_GRANT_TYPE = 1002020003
const OAUTH2_INVALID_CLIENT_SECRET = 1002020006
const OAUTH2_CODE_NOT_FOUND = 1002022000
/**
 * `scope` 超出客户端登记的 `scopes`。
 *
 * 实测（`:48098`）：`default` 的 `scopes` 是 `["user.read","user.write"]`，
 * `scope=other` 回 `1002020004 授权范围过大`；`scope=user.read other` 同。
 * 与 `1002020003 不支持该授权类型` 一样，它**先于** secret 校验：
 * `client_secret=WRONG&scope=other` 回的是本码，不是 `1002020006`。
 */
const OAUTH2_SCOPE_TOO_BROAD = 1002020004
const OAUTH2_ACCESS_TOKEN_NOT_FOUND = 401
/**
 * 访问令牌已过期（`/check-token` 的第六档）。
 *
 * 与 {@link OAUTH2_ACCESS_TOKEN_NOT_FOUND} **同码不同文案** —— 两者都是 `401`，
 * 因为对外都归成「这个凭据不能用了」，但 `msg` 不同：调用方靠它决定
 * 「重新换一枚」（过期）还是「这个 token 不认识我」（不存在）。
 *
 * `/user/*` 不走这条：那里过期与不存在都是**裸 HTTP 401 空体**（见
 * `protocol-controller.ts` 的 `withToken()`）。
 */
const OAUTH2_ACCESS_TOKEN_EXPIRED = 401
/**
 * 刷新令牌已过期。
 *
 * 实测：造一枚 `expires_time` 在昨天的刷新令牌行，打 `/token` 回
 * `{"code":401,"msg":"刷新令牌已过期"}`（HTTP 200 + 信封，与
 * `访问令牌不存在` 同一族），不是 `400 无效的刷新令牌`。
 */
const OAUTH2_REFRESH_TOKEN_EXPIRED = 401
const OAUTH2_USER_NOT_FOUND = 1002003003
/**
 * 同租户里这两列已被别人占用（实测，与 `/system/user/profile/update` 同码同文案）。
 *
 * | 码 | 文案 |
 * | --- | --- |
 * | `1002003001` | 手机号已经存在 |
 * | `1002003002` | 邮箱已经存在 |
 *
 * `/user/update` 是**第三方客户端**改用户资料的入口，与个人中心那条端点共用
 * 同一组业务码 —— 前端按码分支，两个入口给不同的码会让「撞号」在某些页面
 * 提示成通用失败。
 */
const OAUTH2_MOBILE_DUPLICATED = 1002003001
const OAUTH2_EMAIL_DUPLICATED = 1002003002
/** 口令错 / 用户不存在在 OAuth2 的 `/token` 上合成**同一句**（实测六种输入同一句）。 */
const OAUTH2_LOGIN_FAILED = 1002000000

/**
 * 用户不存在时用来「陪跑」一次的 BCrypt 摘要。
 *
 * 用一个真实的 bcrypt 摘要（而不是空串或占位符）：`verify` 对空摘要会立刻
 * 返回 `false`，那么「用户不存在」比「口令错」快一个数量级 —— 而这条端点
 * **允许匿名调用**，时序差异就等于一个用户名枚举接口。
 *
 * 值来自 `Bun.password.hash("oauth2-dummy-…")`（cost 10），它对应的明文从未
 * 出现在任何地方，所以任何口令都不会匹配。
 */
const DUMMY_PASSWORD_HASH = '$2b$10$ezRXoweEQdswRAyLjSotBux6Q1VU.BNIiQ65QWhDqVNOwGF/brY7q'

/**
 * 一次令牌签发请求的入参（`/token` 的 query）。
 *
 * 全是字符串：解析在 Controller 里做，本层只认已经解析好的形状。
 */
export interface TokenExchangeRequest {
  readonly grantType: string
  readonly clientId: string
  readonly clientSecret: string
  readonly scope: string | null
  readonly username: string | null
  readonly password: string | null
  readonly code: string | null
  readonly refreshToken: string | null
  readonly redirectUri: string | null
}

/**
 * OAuth2 协议端点的服务。
 *
 * 五条端点：`authorize` / `checkToken` / `exchangeToken` / `userInfo` / `updateUser`。
 */
@Single()
export class OAuth2ProtocolService {
  constructor(
    @inject(AUTH_REPOSITORY) private readonly users: AuthRepository,
    @inject(AUTH_PASSWORD_PORT) private readonly passwords: PasswordPort,
    @inject(GRM_DB) private readonly db: ProtocolDb,
  ) {}

  // ---------------------------------------------------------------- client

  /**
   * 按 `client_id` 取客户端，并判「是否存在 / 是否启用」。
   *
   * ## 两档的错误次序不能换
   *
   * 实测（`:48098`，四条各一次）：
   *
   * | `client_id` | 结果 |
   * | --- | --- |
   * | 不存在（`x` / `k`） | `1002020000 OAuth2 客户端不存在` |
   * | 存在但 `status=0`（`ci` / `default`） | `1002020002 OAuth2 客户端已禁用` |
   * | `status=1` 且 `secret` 不匹配 | `1002020006 无效 client_secret: ******` |
   *
   * 「已禁用」在 secret 校验**之前**：用 `ci`（`status=0`，`secret='sec'`）
   * 打 `check-token`，`secret` 给对给错都是「已禁用」—— 说明它根本没走到
   * secret 比较。把两档写反会让「禁用的客户端」泄露自己的 secret 对不对。
   */
  async requireClient(clientId: string): Promise<OAuth2ClientRow> {
    const rows = await this.db
      .selects<RawClientRow>(CLIENT_MODEL, CLIENT_PROPERTIES)
      .where({ clientId })
    const client = rows[0]
    if (client === undefined) {
      throw businessError(OAUTH2_CLIENT_NOT_FOUND, 'OAuth2 客户端不存在')
    }
    if (Number(client.status) !== CLIENT_STATUS_ENABLED) {
      throw businessError(OAUTH2_CLIENT_DISABLED, 'OAuth2 客户端已禁用')
    }
    return {
      clientId: client.clientId,
      name: client.name,
      status: Number(client.status),
      secret: client.secret,
      accessTokenValiditySeconds: Number(client.accessTokenValiditySeconds),
      refreshTokenValiditySeconds: Number(client.refreshTokenValiditySeconds),
      // 四个 `jsonb` 列在库里是 JSON，但在本仓的描述符里是 `simple-json`
      // = **文本列**（见 `persist()` 的注释）。所以读回来的是 `'["g"]'` 这样的
      // 字符串，必须解一次 —— 不解的症状是 `grantSupported()` 里
      // `'["g"]'.includes('password')` 恒 `false`，于是所有 grant 都回
      // `1002020003`，看起来像「客户端没配授权类型」。
      authorizedGrantTypes: jsonArrayOf(client.authorizedGrantTypes),
      scopes: jsonArrayOf(client.scopes),
      autoApproveScopes: jsonArrayOf(client.autoApproveScopes),
      redirectUris: jsonArrayOf(client.redirectUris),
    }
  }

  /**
   * 校验 `client_id` + `client_secret`，返回通过校验的客户端。
   *
   * ## `secret` 是 `NULL` 时**任何值都不匹配**（包括空串）
   *
   * 实测（`:48098`，`cid1` 的 `secret` 是 `NULL`）：`client_secret=x` / `null` /
   * `NULL` 都回 `1002020006 无效 client_secret: ******`，而 `client_secret=`
   * （空串）回的是 **400 `请求参数 client_secret 不能为空`** —— 那是缺参
   * 校验，还没到这一层。
   *
   * 所以不能写「`secret == null` 就放行」（那会把「没设密钥的客户端」变成
   * 「谁都能用」），也不能写「`secret == null` 就 500」。正确形状是：
   * **`null` 参与比较且永不相等**，于是落到「无效 secret」这一档。
   *
   * ## 文案里的 `******` 不是掩码，是**恒定**的六颗星
   *
   * 实测：给 `x` / `null` / `NULL` 三种，回的 `msg` 都是
   * `无效 client_secret: ******`，字数不随输入长度变。所以它不是
   * `'*'.repeat(len)` —— 若按长度生成，短输入会露出「它有多短」这一位信息。
   */
  async requireClientWithSecret(clientId: string, clientSecret: string): Promise<OAuth2ClientRow> {
    const client = await this.requireClient(clientId)
    const expected = client.secret ?? null
    if (expected === null || expected !== clientSecret) {
      throw businessError(OAUTH2_INVALID_CLIENT_SECRET, '无效 client_secret: ******')
    }
    return client
  }

  /**
   * `authorized_grant_types` 是否包含这个 grant。
   *
   * 实测（`:48098`）：`ci` 的 `authorized_grant_types` 是 `["g"]`，五种 grant
   * 全回 `1002020003 不支持该授权类型`；`default` 的列表含五种，`password` 与
   * `client_credentials` 真的签发了令牌。
   *
   * `null`（三行是 `null`）与「空数组」都当「不支持任何 grant」—— 库里
   * `null` 表示没配，而不是「全部允许」。
   */
  grantSupported(client: OAuth2ClientRow, grantType: string): boolean {
    const grants = client.authorizedGrantTypes ?? []
    return grants.includes(grantType)
  }

  // ---------------------------------------------------------------- 签发

  /**
   * `POST /system/oauth2/token`：按 `grant_type` 签发令牌。
   *
   * ## 判定次序：**实测的**十一档，不是按 RFC 猜的
   *
   * 上一版这里有四行判据，其中两行是错的（refresh 豁免 secret、implicit 只要
   * 白名单里有就 400），另有一整档 `1002020004 授权范围过大` 根本没实现。
   * 逐条重测（`:48098`，用三枚临时客户端把「白名单含 / 不含某 grant」
   * 与「client.scopes 含 / 不含某 scope」两个维度都摆出来）之后是这十一档：
   *
   * | # | 判据 | 结果 | 判据来源 |
   * | --- | --- | --- | --- |
   * | 1 | 缺 `grant_type` | 400 `请求参数 grant_type 不能为空` | Controller |
   * | 2 | 缺 `client_id` | 400 `请求参数 client_id 不能为空` | Controller |
   * | 3 | 缺 `client_secret`（**任一 grant**，refresh 也要） | 400 `请求参数 client_secret 不能为空` | Controller |
   * | 4 | client 不存在 | `1002020000` | `pznope` / `nope` |
   * | 5 | client 已禁用 | `1002020002` | `c` / `m2cf27a` |
   * | 6 | grant 不在 `authorized_grant_types` | `1002020003` | `ci` 五种 grant 全 `1002020003` |
   * | 7 | secret 不匹配 | `1002020006` | 见下 |
   * | 8 | 超过 client 的 `scopes` | `1002020004 授权范围过大` | 见下 |
   * | 9 | `implicit` 在 `/token` 上不实现 | **400** `不支持该授权类型` | `pzall`（白名单含 implicit）|
   * | 10 | `refresh_token` 的令牌不存在 | 400 `无效的刷新令牌` | |
   * | 11 | 其余 | 见各 grant 的方法 | |
   *
   * ### 上一版错在哪
   *
   * **「refresh grant 豁免 secret 校验」是错的。** 那一版只测了 `cid1`
   * （`secret` 为 `NULL`，任何值都不匹配）而得出「没校验 secret」的结论 ——
   * 实际它校验了，只是永远不过，于是落到 `1002020006`。把 `cid1` 的返回
   * 逐条重读可以发现：`client_secret=x` 回 `1002020006`（不是「无效的刷新令牌」），
   * 只有**不给** `client_secret` 时才是 400 缺参。也就是说 refresh 与其余四个
   * grant 在 secret 这一档上完全一致。
   *
   * ### 次序是 6 → 7 → 8 → 9 → 10（七行实测合起来只有一个解）
   *
   * 三枚临时客户端（`pzall` 五种 grant + 两个 scope、`pzref` 只有 refresh、
   * `pznone` 只有 password）上的实测：
   *
   * ```
   * pznone + 对 secret + implicit + scope=other    → 1002020003  ← 6 先于 7/8
   * pzall  + 错 secret + scope=other               → 1002020006  ← 7 先于 8
   * pzall  + 错 secret + scope=user.read           → 1002020006  ← 7 先于 8
   * pzall  + 对 secret + implicit + scope=other    → 1002020004  ← 8 先于 9
   * pzall  + 对 secret + implicit + scope=user.read → 400 不支持该授权类型  ← 9
   * pzall  + 对 secret + password + scope=other + 错口令 → 1002020004  ← 8 先于口令
   * pzall  + 对 secret + refresh  + scope=other + 非法 RT → 400 无效的刷新令牌 ← 10
   * ci     + 对 secret + refresh  + 合法 RT        → 1002020003  ← 6 先于 10
   * ```
   *
   * **顺序写反过一次**：上一稿把 scope 排在 secret 前面，理由是
   * 「`client_secret=WRONG&scope=other` 在 `default` 上回 `1002020004`」——
   * 那条测的是 `default`（`scopes` 只含 `user.read`/`user.write`），
   * 而它的 secret 给的是**对的**（`admin123`）。真正错 secret 的那一行是
   * `pzall + 错 secret + scope=other → 1002020006`，一眼就能分开。
   *
   * ### 第 8 档比的是**客户端**的 `scopes`，不是刷新令牌行上的
   *
   * 造一枚 `scopes=["zz"]` 的刷新令牌行（`default` 客户端的 `scopes` 是
   * `["user.read","user.write"]`）：
   *
   * | 请求 | 结果 |
   * | --- | --- |
   * | `scope=zz`（只在令牌行上有） | `1002020004` ← 拒绝了 |
   * | 不带 `scope` | 成功，响应 `scope: "zz"` |
   *
   * 第一行说明校验比的是**客户端登记的范围**；第二行说明「不带 `scope`」时
   * 用的是**刷新令牌行自己的** `scopes`（回 `"zz"` 而不是空）——两件事分开。
   *
   * 第 7 档在 `password` 上也**先于**口令校验：`username=admin&password=bad&scope=other`
   * 回的是 `1002020004`，不是 `1002000000 登录失败`。
   */
  async exchangeToken(request: TokenExchangeRequest): Promise<OAuth2TokenResponse> {
    // 第 4、5 档：客户端存在且启用（`requireClient` 一次判完两档）。
    const client = await this.requireClient(request.clientId)

    // 第 6 档：grant 必须在该客户端的白名单里。
    // 实测 `ci`（`["g"]`）的**五种** grant 全回 `1002020003`，
    // 包括 `implicit` —— 所以这一档必须排在 implicit 那一档前面。
    if (!this.grantSupported(client, request.grantType)) {
      throw businessError(OAUTH2_UNSUPPORTED_GRANT_TYPE, '不支持该授权类型')
    }

    // 第 7 档：secret 比对（**包括** refresh grant）。
    await this.requireClientWithSecret(request.clientId, request.clientSecret)

    // 第 8 档：`scope` 不能超出客户端登记的范围。
    requireScopeWithin(client, request.scope)

    // 第 9 档：`implicit` 不在 `/token` 上实现（白名单里有它也一样）。
    if (request.grantType === 'implicit') {
      throw platformError('validation', '不支持该授权类型')
    }

    switch (request.grantType as TokenGrantType) {
      case 'client_credentials':
        return this.issueForClient(client, request.scope)
      case 'password':
        return this.issueForPassword(client, request)
      case 'refresh_token':
        return this.refresh(client, request)
      case 'authorization_code':
        // 第 11 档：`authorization_code` 在 JVM 上不签发（它只做参数与客户端校验）。
        throw businessError(OAUTH2_CODE_NOT_FOUND, 'code 不存在')
      default:
        // 未登记的 grant：`grantSupported()` 会把 `null` 白名单当「什么都不支持」，
        // 所以走到这里的只可能是白名单里真的有这个字符串却没实现。
        throw businessError(OAUTH2_UNSUPPORTED_GRANT_TYPE, '不支持该授权类型')
    }
  }

  /**
   * `client_credentials`：**没有用户**的令牌。
   *
   * 实测落库形状（`:48098`）：
   *
   * ```
   * user_id = 0, user_type = 2, tenant_id = NULL, user_info = {}
   * ```
   *
   * `user_id=0` 不是「用户 0」，是「不属于任何用户」—— 实测用它打
   * `/system/oauth2/user/get?userId=1` 回 `1002003003 用户不存在`。
   */
  private async issueForClient(
    client: OAuth2ClientRow,
    scope: string | null,
  ): Promise<OAuth2TokenResponse> {
    return this.persist(client, {
      userId: 0,
      userType: 2,
      tenantId: null,
      userInfo: {},
      scopes: scopeOf(scope),
    })
  }

  /**
   * `password`：校验用户名口令，按用户签发。
   *
   * ## 「缺 username / 缺 password」**不是** 400 缺参，是 `1002000000`
   *
   * 上一版把这两个参数当框架缺参校验（回
   * `400 请求参数 username 不能为空`）—— 实测是错的，六种输入回**同一句**：
   *
   * | 请求 | 结果 |
   * | --- | --- |
   * | 两个都不给 / 只给 `username` / 只给 `password` | `1002000000 登录失败，账号密码不正确` |
   * | 两个都给空串 | 同上 |
   * | `username=nouser&password=b` | 同上 |
   * | `username=admin&password=bad` | 同上 |
   *
   * 也就是说 `/token` 的 `password` grant 把「口令校验」整个委托给登录服务，
   * 而那个服务的失败文案对**所有**失败原因都是同一句 —— 它不区分「没有这个
   * 用户」与「口令错」，也不区分「参数没给」。这一点与 `/system/auth/login`
   * 的口径一致（那里也是同一句）。
   *
   * 所以这里**不能**先判空再报缺参：那会让「用户名没填」与「口令错」变成两种
   * 响应，而外部可以靠这个差别把用户名枚举出来 —— 正是登录服务合成一句话要
   * 防的那件事。
   *
   * ## 落库形状
   *
   * 实测：`user_id=1, user_type=2, tenant_id=2002`，
   * `user_info={"nickname": "\\u7ba1\\u7406\\u5458"}`（**双重转义**）。
   *
   * 双重转义不是 bug：`system_users.nickname` 列里存的就是字面量
   * `\u7ba1\u7406\u5458` 这 18 个字符，落进 `jsonb` 之后 `->>` 取出来还是那 18 个
   * 字符，而响应里 `user_info` 是 JSON 值，于是 `\` 又被转义一层。
   */
  private async issueForPassword(
    client: OAuth2ClientRow,
    request: TokenExchangeRequest,
  ): Promise<OAuth2TokenResponse> {
    const username = request.username ?? ''
    const password = request.password ?? ''
    const user = username.length === 0 ? null : await this.users.findByUsername(username)
    // 用户不存在时**仍然**走一次 verify：不然「不存在」比「口令错」快一个量级，
    // 时序上就能把用户名枚举出来（这条端点允许匿名调用，所以时序是可见的）。
    const matched = user === null
      ? await this.passwords.verify(password, DUMMY_PASSWORD_HASH)
      : await this.passwords.verify(password, user.password)
    if (user === null || !matched) {
      throw businessError(OAUTH2_LOGIN_FAILED, '登录失败，账号密码不正确')
    }
    return this.persist(client, {
      userId: user.userId,
      userType: user.userType,
      tenantId: user.tenantId,
      userInfo: { nickname: user.nickname ?? '' },
      scopes: scopeOf(request.scope),
    })
  }

  /**
   * `refresh_token`：签发新令牌。
   *
   * ## 它查的是**刷新令牌表**，不是访问令牌表
   *
   * 上一版按 `system_oauth2_access_token.refresh_token` 查行 —— 那是错的：
   * 造一枚**只存在于刷新令牌表**的 `refresh_token`（`onlyinrefreshtable`），
   * JVM 直接签发成功（新访问令牌行落库）。所以「刷新令牌是否有效」的唯一判据
   * 是 `system_oauth2_refresh_token`。
   *
   * ## 四档次序（实测）
   *
   * | # | 判据 | 结果 |
   * | --- | --- | --- |
   * | 1 | 没有这一行 | 400 `无效的刷新令牌` |
   * | 2 | 行上的 `client_id` ≠ 请求的 `client_id` | 400 `刷新令牌的客户端编号不正确` |
   * | 3 | 行上的 `expires_time` 已过 | `401 刷新令牌已过期` |
   * | 4 | 全部通过 | 签发 |
   *
   * 第 2 档的文案是独立的一句（不是「无效的刷新令牌」）：实测用 `tmprefresh`
   * 拿 `default` 的刷新令牌打，回的是 `刷新令牌的客户端编号不正确`。
   *
   * 第 2 档在第 3 档**之前**：一枚 `client_id='ci'` 且已过期的刷新令牌，用
   * `default` 去打，回的是「客户端编号不正确」而不是「已过期」。
   *
   * ## `expires_time` 拿的是**库里的时钟**
   *
   * 与 {@link nowText} 同一条理由：进程时钟与库的会话时区不必相同。
   * 这里为了少一次往返，把判定放进同一条 `select` 的 `where` 里 ——
   * `expires_time < now()` 是**库**在比，不是 JS 在比。
   *
   * ## 落库形状
   *
   * 新访问令牌行的 `refresh_token` 是**客户端传进来的那一枚**（不轮换）。
   * 实测：响应里 `refresh_token` 与请求里的逐字相同；刷新令牌表里原行
   * 也不删不改（`expires_time` 保持原值）。所以这不是 OAuth2 的「轮换」，
   * 是「复用」—— 不能顺手实现成轮换，那会让调用方手里那枚立刻失效。
   *
   * `user_info` 也照抄刷新令牌行上的值？**不是**：刷新令牌表没有 `user_info`
   * 列，而实测刷新后新访问令牌行的 `user_info` 是
   * `{"nickname": "\\u7ba1\\u7406\\u5458"}` —— 那是重新查用户查出来的。
   */
  private async refresh(
    client: OAuth2ClientRow,
    request: TokenExchangeRequest,
  ): Promise<OAuth2TokenResponse> {
    const refreshToken = (request.refreshToken ?? '').trim()
    if (refreshToken.length === 0) {
      throw platformError('validation', '无效的刷新令牌')
    }
    const rows = await this.db
      .selects<OAuth2RefreshTokenRow & { readonly scopes: unknown }>(REFRESH_TOKEN_MODEL, [
        'refreshToken', 'clientId', 'userId', 'userType', 'tenantId', 'scopes', 'expiresTime',
      ])
      .where({ refreshToken })
    const raw = rows[0]
    const row = raw === undefined ? undefined : { ...raw, scopes: jsonArrayOf(raw.scopes) }
    // 第 1 档。
    if (row === undefined) {
      throw platformError('validation', '无效的刷新令牌')
    }
    // 第 2 档：客户端编号不一致。
    if (row.clientId !== client.clientId) {
      throw platformError('validation', '刷新令牌的客户端编号不正确')
    }
    // 第 3 档：过期判定。把时钟比较留在库里（见方法注释最后一段）。
    if (await this.isExpired(row.expiresTime)) {
      await this.purgeExpiredRefreshToken(refreshToken)
      throw businessError(OAUTH2_REFRESH_TOKEN_EXPIRED, '刷新令牌已过期')
    }
    const userId = Number(row.userId)
    // `scope` 不带时**沿用刷新令牌行自己的** `scopes`（实测回 `"zz"` 那种非客户端范围）。
    // 带了 `scope` 时第 7 档已经校过它在客户端范围内，但实测**响应里的 `scope`
    // 仍是刷新令牌行的**：`scope=user.write` 打一枚 `["user.read"]` 的刷新令牌，
    // 回的 `scope` 是 `"user.read"`。所以两处都以行上的值为准。
    const scopes = row.scopes ?? []
    const user = userId === 0 ? null : await this.users.findById(userId)
    return this.persist(client, {
      userId,
      userType: Number(row.userType),
      tenantId: row.tenantId === null ? null : Number(row.tenantId),
      // 刷新令牌表没有 `user_info` 列：新访问令牌行的 `user_info` 是**重新查用户**
      // 得到的（实测 `{"nickname": "\\u7ba1\\u7406\\u5458"}`）。
      userInfo: user === null ? {} : { nickname: user.nickname ?? '' },
      scopes,
      // 复用调用方手里那枚，不轮换。
      refreshToken,
    })
  }

  /**
   * 刷新令牌过期时**顺手清掉两行** —— JVM 就是这么做的。
   *
   * ## 实测（`:48098`）
   *
   * 造一枚 `expires_time='2020-01-01'` 的刷新令牌，再往访问令牌表里挂三行：
   * 一行 `refresh_token` 对齐且同用户同租户、一行同 `refresh_token` 但**别的用户**、
   * 一行同 `refresh_token` 但**别的租户**，另加一行**别的** `refresh_token`。
   * 打一次 `/token?grant_type=refresh_token` 之后：
   *
   * | 行 | 结果 |
   * | --- | --- |
   * | 刷新令牌表那一行 | **删掉** |
   * | 同 `refresh_token`（含别的用户、别的租户）| **删掉**（按 `refresh_token` 一把） |
   * | 别的 `refresh_token` | 留着 |
   *
   * 也就是说：**判据只有 `refresh_token` 一列**，不叠 `user_id` / `tenant_id`。
   *
   * ## 四档里只有这一档删
   *
   * 同一次探针把另外三档也摆了（「没有这一行」/「客户端编号不正确」/「`scope` 过大」
   * 与「`client_secret` 错」）：**四档一行都没删**。所以这不是「刷新失败就清」，
   * 是「知道这枚已经过期，把它连同它签出的访问令牌一起收掉」。
   *
   * 拿它当「失败就删」的通用清理实现，会让 `client_secret` 写错的调用方把
   * **别人的**会话一起踢掉 —— 那是一处可被远程触发的登出。
   *
   * ## 为什么不是「先删再判」
   *
   * 顺序反了会丢掉 `401 刷新令牌已过期` 这个业务码（行没了就走「无效的刷新令牌」）。
   * 那会让客户端把「该重新拿一枚」误当成「这枚从来不认识我」。
   *
   * ## 两条语句、没有事务
   *
   * 与 `TokenReadService.remove()` 同一条理由：本包一个模型都没有，
   * `db.transaction()` 开头就 `requireModels()`。两次 `delete … where` 各自原子，
   * 而「Refresh 删了、Access 没删」这一格在**已过期**的前提下是无害的
   * （那几枚访问令牌各自有 `expires_time`，仍然会被 `/check-token` 与 `/user/*` 拒）。
   */
  private async purgeExpiredRefreshToken(refreshToken: string): Promise<void> {
    await this.db.deletes(REFRESH_TOKEN_MODEL).where({ refreshToken })
    await this.db.deletes(ACCESS_TOKEN_MODEL).where({ refreshToken })
  }

  /**
   * 一行 `expires_time` 是否已过 —— 由**库**判定。
   *
   * 为什么不在 JS 里比较：`expires_time` 是 `timestamp without time zone`，
   * 而 `grm-db` 的 PG 驱动把会话时区钉成 UTC（见 `driver/postgres.ts`）。
   * 在 JS 里比较要先知道「这一列的口径是哪条时区」，一旦哪天驱动换了口径，
   * 这里会静默地看着「所有令牌都不过期」（那比全过期更难发现）。
   * 交给库比较就只依赖列本身，与口径无关。
   */
  private async isExpired(expiresTime: unknown): Promise<boolean> {
    const connection = this.db.connection()
    // `Date` 也要走 {@link wallClockMillisOf}：`pg` 交回来的 `Date` 已经把
    // 「墙上时间」按**进程本地时区**折成过 epoch，直接用 `getTime()` 是二次换算
    // （见那个函数的注释，这是本文件最容易写错的一处）。
    const bound = expiresTime instanceof Date
      ? utcTimestampText(wallClockMillisOf(expiresTime))
      : String(expiresTime)
    /**
     * 两个方言两条语句，`::timestamp` 是 PostgreSQL **专有**语法
     * （SQLite 上直接是 `near ":": syntax error`）。
     *
     * 与 `grm-db/backend/clock.ts` 的 `databaseNowOf()` 同一条理由：`grm-db`
     * 同时支持 `postgres` 与 `sqljs` 两个驱动，而这层 SQL 由本服务自己写 ——
     * 不分支的话，sql.js 上这条判据**一次都跑不起来**（症状是「刷新令牌永远
     * 500」），而 PG 上的行为一字不动。
     *
     * `julianday()` 而不是字符串比较：`timestamp` 的文本比较只在两侧宽度完全
     * 相同时成立，而 sqlite 侧的 `strftime('%f')` 给三位、本服务写进去的是六位。
     */
    const sql = connection.dialect === 'sqlite'
      ? "select julianday($1) < julianday('now') as expired"
      : 'select $1::timestamp < now() as expired'
    const result = await connection.query<{ expired: unknown }>(sql, [bound])
    const value = result.rows[0]?.expired
    // `pg` 把 `bool` 解成 `true`/`false`，`sql.js` 解成 `1`/`0`。
    return value === true || value === 1 || value === 't' || value === '1'
  }

  /**
   * 落库并返回响应。
   *
   * ## 两个令牌都是 **32 位十六进制**（不是 JWT）
   *
   * 实测：`access_token = "357b369ba2b2479f9c8acc428c215b6c"`、
   * `refresh_token = "7aac202f7cd04a1889765dba7a1e639c"` —— 各 32 位。
   * `crypto.randomUUID()` 去掉连字符正好 32 位，但它们不是 UUID 分段
   * （没有 `-`），所以用 `randomBytes(16).toString('hex')` 生成：
   * 同一形状、同一熵（128 bit），且不依赖 UUID 的分段语义。
   *
   * 刷新走这条路时 `refreshToken` 由调用方给（**复用**，不轮换；理由见 `refresh()`）。
   *
   * ## `expires_in` 是**字符串**，且比配置**少 1**
   *
   * 实测：`default` 的 `access_token_validity_seconds = 1800`，
   * 而响应里 `expires_in` 是 `"1799"`。落库的 `expires_time` 比 now 正好晚
   * 1800 秒（实测 `2026-12-03 05:02:16.883172` 对 `04:32:16` + 30 分钟）。
   * 所以「少 1」是响应里的**展示**口径，不是有效期真的短 1 秒 ——
   * 不能为了对齐 `"1799"` 而把落库时间减 1 秒。
   *
   * ## `scopes` / `user_info` 必须**自己** `JSON.stringify`
   *
   * 这两列在库里是 `jsonb`，而本仓的 `EntityDescriptor` 把它们声明成
   * `simple-json` —— 在 `grm-db` 里 `simple-json` 是**文本列**
   * （见 `grm-db/backend/model.ts` 的 `basePropOf()`：`prop.str(255)`，不是
   * `prop.json(...)`）。
   *
   * 于是把 JS 数组 / 对象直接塞进 `values()` 会怎样？实测：`pg` 把数组序列化成
   * `{"user","read"}` 这种 **Postgres 数组字面量**，库在 `jsonb` 列上报
   * **`22P02 invalid input syntax for type json`**，接口回 `500 服务器内部错误`。
   * 症状看起来像「签发令牌坏了」，其实只是两个列没编码。
   *
   * 空数组也要写成 `'[]'` 而不是 `'{}'`：实测 JVM 落的是 `"[]"`（`jsonb_typeof`
   * 是 `array`），而 `'{}'` 是**对象** —— 读侧 `scopes.includes()` 会整个失效。
   */
  private async persist(
    client: OAuth2ClientRow,
    shape: {
      readonly userId: number
      readonly userType: number
      readonly tenantId: number | null
      readonly userInfo: Readonly<Record<string, string>>
      readonly scopes: readonly string[]
      /** 给定时**复用它**（刷新路径），不给时新生成一枚。 */
      readonly refreshToken?: string
    },
  ): Promise<OAuth2TokenResponse> {
    const accessToken = randomHex32()
    const refreshToken = shape.refreshToken ?? randomHex32()
    const accessSeconds = Number(client.accessTokenValiditySeconds)
    const refreshSeconds = Number(client.refreshTokenValiditySeconds)
    // 两列都是 `jsonb`（描述符里写的是 `simple-json`），**先编码再绑定**。
    const scopesText = JSON.stringify([...shape.scopes])
    const userInfoText = JSON.stringify(shape.userInfo)
    // 审计列也**必须**显式写：三张 OAuth2 表的 `id` 与 `create_time` 都**没有**
    // DEFAULT（实测 `information_schema.columns` 的 `column_default` 是空），
    // 不写就是 `23502 null value in column "create_time" ... violates not-null`。
    // 症状是「签发令牌 500」，与真正的权限/表结构问题同一副面孔。
    //
    // 一次 `nowText()` 同时供三列（两行的 `create_time` + 两个 `expires_time`）使用：
    // 分开取会让同一枚令牌的两个过期时刻差几微秒，而 JVM 那边两个时刻是同一刻度。
    const now = await this.nowText()
    const accessId = legacyIdGenerator.next()
    const refreshId = legacyIdGenerator.next()
    const accessExpires = this.plusSecondsText(now, accessSeconds)

    await this.db.inserts(ACCESS_TOKEN_MODEL).values({
      id: accessId,
      createTime: now,
      accessToken,
      refreshToken,
      clientId: client.clientId,
      userId: shape.userId,
      userType: shape.userType,
      tenantId: shape.tenantId,
      userInfo: userInfoText,
      scopes: scopesText,
      expiresTime: accessExpires,
    })
    // 刷新路径**不**写刷新令牌表：原行留着（实测刷新后原行的 `expires_time`
    // 一字不改），再插一行会让同值出现两条主键外的重复行，
    // 而 `selects().where({refreshToken})` 取 `rows[0]` 就成了随机的。
    if (shape.refreshToken === undefined) {
      await this.db.inserts(REFRESH_TOKEN_MODEL).values({
        id: refreshId,
        createTime: now,
        refreshToken,
        clientId: client.clientId,
        userId: shape.userId,
        userType: shape.userType,
        tenantId: shape.tenantId,
        scopes: scopesText,
        expiresTime: this.plusSecondsText(now, refreshSeconds),
      })
    }

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'bearer',
      expires_in: String(accessSeconds - 1),
      scope: shape.scopes.length === 0 ? null : shape.scopes.join(' '),
    }
  }

  /**
   * 「现在 + N 秒」的 `timestamp` 文本，**取库里的时钟**。
   *
   * ## 为什么不用 `now() + interval` 写进 INSERT
   *
   * `db.inserts().values({...})` 把每个值都当**绑定参数**（`insert ... values (?, ?)`），
   * 所以 `now() + interval '1800 seconds'` 会变成字面量字符串存进
   * `timestamp` 列 —— Postgres 会在那一列上报 `22007 invalid input syntax`，
   * 而症状是「签发令牌 500」，看起来像权限或表结构问题。
   *
   * ## 为什么不用 `databaseNowOf()`
   *
   * 那个函数承诺「截到秒」（见它的注释：截到秒是为了对拍不抖动）。而
   * `expires_time` 这一列在库里带 6 位小数秒（实测 `2026-12-03 05:03:24.294723`），
   * 用它会让同一秒内签发的两枚令牌得到**完全相同的过期时刻** ——
   * 那对「按过期时间排序」或「同一秒内批量签发」是个真实的坑。
   *
   * 所以这里单独取一次微秒精度的时钟，再在 JS 里加秒：
   * 会话时区由 `grm-db` 钉成 UTC（见 `driver/postgres.ts` 的 `sessionTimeZoneOf()`），
   * 于是 `to_char(now(), …)` 给出的就是 UTC 墙上时间，与列里既有值的口径一致。
   */
  /**
   * 「`now` 这个文本 + N 秒」→ 同样形状的文本（**UTC**）。
   *
   * `now` 一定是 {@link nowText} 的产物（形状已校验），所以这里只做算术。
   * 之所以放在 JS 里加而不是让库算 `now() + interval`：`db.inserts().values()`
   * 把每个值当**绑定参数**，写 `now() + interval '1800 seconds'` 会变成一个字面量
   * 字符串，Postgres 在 `timestamp` 列上报 `22007 invalid input syntax`。
   */
  private plusSecondsText(now: string, seconds: number): string {
    const base = Date.parse(`${now.replace(' ', 'T')}Z`)
    if (!Number.isFinite(base)) {
      throw new Error(`OAuth2：数据库时钟的文本无法解析（${now}）`)
    }
    return utcTimestampText(base + seconds * 1000)
  }

  private async nowText(): Promise<string> {
    const connection = this.db.connection()
    /**
     * 两个方言两条语句（与 {@link isExpired} 同一条理由）：`to_char(now(), …)`
     * 是 PostgreSQL 专有的。
     *
     * sqlite 侧的 `%f` 只给**三位**小数秒，而本方法的调用方（
     * {@link plusSecondsText} 与 `expires_time` 列里既有的值）都按六位工作 ——
     * 所以下面统一过一遍 {@link microsecondTextOf}，把宽度补齐。
     */
    const result = await connection.query<{ now_text: unknown }>(
      connection.dialect === 'sqlite'
        ? "select strftime('%Y-%m-%d %H:%M:%f', 'now') as now_text"
        : "select to_char(now(), 'YYYY-MM-DD HH24:MI:SS.US') as now_text",
    )
    const text = result.rows[0]?.now_text
    if (text === undefined || text === null) {
      throw new Error('OAuth2：取不到数据库当前时刻，无法签发令牌')
    }
    const value = microsecondTextOf(String(text))
    // 形状校验：`utcTimestampText()` 的调用方都按 `YYYY-MM-DD HH:MM:SS.ffffff` 解析，
    // 换一个 `DateStyle` 就会得到 `2026-12-03 05:03:24.294723+00` 这种带偏移的串 ——
    // 那时 `Date.parse` 仍然成功，但语义已经偏了。在这里挡住比在那里猜好。
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/.test(value)) {
      throw new Error(`OAuth2：数据库时钟的文本形状不认识（${value}）`)
    }
    return value
  }

  /**
   * 按**原始令牌串**取访问令牌行（`/user/*` 的令牌来源）。取不到回 `null`。
   *
   * 与 `checkToken()` 分开而不是复用它：那条要 `client_id` + `client_secret`
   * 并以「客户端不存在 / secret 错」为前置判据，而 `/user/*` 的调用方
   * **没有** client 凭据（它带的是用户自己的令牌）。两条的判据不同，
   * 合成一条会让 `/user/*` 多出一个「必须先知道 client_secret」的要求。
   */
  async tokenRowOf(accessToken: string): Promise<OAuth2AccessTokenRow | null> {
    const rows = await this.db
      .selects<RawAccessTokenRow>(ACCESS_TOKEN_MODEL, ACCESS_TOKEN_PROPERTIES)
      .where({ accessToken })
    const row = rows[0]
    return row === undefined ? null : accessTokenRowOf(row)
  }

  /**
   * 这一枚访问令牌是否**已过期** —— 由**库**判定（与 {@link isExpired} 同一条）。
   *
   * ## 为什么这条判据单独露出来，而不塞进 `tokenRowOf()`
   *
   * 两个调用点的**失败形状不同**，合并会把差别藏起来：
   *
   * | 调用点 | 过期了怎么办 |
   * | --- | --- |
   * | `/user/*`（`tokenRowOf` 的调用方） | **裸 HTTP 401 空体** —— 与「认不出令牌」同形 |
   * | `/check-token` | 业务信封 `{"code":401,"msg":"访问令牌已过期"}`（HTTP **200**） |
   *
   * 让 `tokenRowOf()` 直接把过期行当成「查不到」会让 `/check-token` 回
   * `访问令牌不存在` —— 那是一句错话：令牌存在，只是过期了。反之让 `checkToken()`
   * 复用 `/user/*` 的 401 出口，又会让调用方分不清「该换令牌」还是「令牌是假的」。
   *
   * ## 次序：**过期先于 scope**
   *
   * 实测（`:48098`，一枚过期的无 scope 令牌）：
   * `GET /user/get` 回 401 空体，**不是** `403 缺少授权范围`。
   * 也就是说认证（含有效性）在授权之前 —— 与「没有令牌」那一档同一个出口。
   * 所以控制器在进 service 之前就调用本方法，而不是在 `requireScope()` 里顺带判。
   *
   * ## 过期令牌的 `client_id` 指向禁用 / 不存在的客户端时**仍然可用**
   *
   * 实测：把令牌行的 `client_id` 指到 `c`（禁用）与 `ghostcli`（不存在）各试一次，
   * `GET /user/get` 都是 **200**，`PUT /user/update` 回 `true`。
   * 说明 `/user/*` 只看令牌行本身，业务上不回头校验客户端状态 ——
   * 这也是「客户端被禁用不该立刻掐掉已签出的令牌」的既有语义。
   */
  async isTokenExpired(row: OAuth2AccessTokenRow): Promise<boolean> {
    return this.isExpired(row.expiresTime)
  }

  // ------------------------------------------------------------- check-token

  /**
   * `POST /system/oauth2/check-token`：按 `client_id` + `token` 查访问令牌。
   *
   * 实测五档（`:48098`）：
   *
   * | 请求 | 结果 |
   * | --- | --- |
   * | 缺 `client_id` | 400 `请求参数 client_id 不能为空` |
   * | 缺 `client_secret` | 400 `请求参数 client_secret 不能为空` |
   * | 缺 `token` | 400 `请求参数 token 不能为空` |
   * | `client_id=x`（不存在） | `1002020000 OAuth2 客户端不存在` |
   * | 客户端存在、secret 对、token 不存在 | **`401 访问令牌不存在`** |
   *
   * 最后一行是 **业务码 401 + HTTP 200**（与其余 `100202xxxx` 一样走业务信封），
   * 不是 HTTP 401 —— 实测 `ci`、`secret='sec'`、`token=z` 时回的是
   * `{"code":401,"msg":"访问令牌不存在","data":null}` 且 HTTP 是 **200**。
   * 这与 `/user/*` 的「HTTP 401 空体」是两种结果，不能混。
   *
   * ## 过期是**第六档**，且与前两档各判一句话
   *
   * 实测（`:48098`，一枚 `expires_time='2020-01-01'` 的令牌）：
   *
   * | 请求 | 结果 |
   * | --- | --- |
   * | `default` + 对 secret + 过期令牌 | `{"code":401,"msg":"**访问令牌已过期**"}` |
   * | `default` + **错** secret + 过期令牌 | `1002020006 无效 client_secret: ******` |
   * | `nope`（客户端不存在）+ 过期令牌 | `1002020000 OAuth2 客户端不存在` |
   *
   * 三行合起来只有一个解：**client → secret → 令牌存在 → 令牌未过期**。
   *
   * 「已过期」与「不存在」是**两句不同的话**（不是同一句 `访问令牌不存在`）：
   * 第三方客户端靠它决定「重新换一枚」还是「这个 token 根本不认识我」。
   */
  async checkToken(
    clientId: string,
    clientSecret: string,
    token: string,
  ): Promise<OAuth2CheckTokenResponse> {
    await this.requireClientWithSecret(clientId, clientSecret)
    const rows = await this.db
      .selects<RawAccessTokenRow>(ACCESS_TOKEN_MODEL, ACCESS_TOKEN_PROPERTIES)
      .where({ accessToken: token })
    const row = rows[0]
    if (row === undefined) {
      throw businessError(OAUTH2_ACCESS_TOKEN_NOT_FOUND, '访问令牌不存在')
    }
    const shaped = accessTokenRowOf(row)
    if (await this.isTokenExpired(shaped)) {
      throw businessError(OAUTH2_ACCESS_TOKEN_EXPIRED, '访问令牌已过期')
    }
    /**
     * 响应是**另一个形状**（七个下划线键），不是令牌行的驼峰投影 ——
     * 七条差别逐条列在 {@link OAuth2CheckTokenResponse} 的注释里。
     *
     * 两处「空值的方向」与别处相反，都不要顺手统一：
     *
     * | 列 | 这里 | 为什么 |
     * | --- | --- | --- |
     * | `scopes=null` | **`[]`** | JVM 把 `null` 当「没有范围」渲染成空数组 |
     * | `tenant_id=null` | **`null`（键在）** | 手写 DTO 的 `Long?` 序列化成 `null`，不是缺键 |
     *
     * `scopes` **不去重、不排序**：造一枚 `["x","x","y"]` 实测回 `["x","x","y"]`。
     * 去重看起来「更干净」，但那会让「客户端登记的范围」与「令牌上的范围」
     * 在同一个响应里给出两个值。
     *
     * `exp` 是**秒级**（小数秒截断）的字符串，按 **UTC** 解释 `expires_time` ——
     * 与 `grm-db` 把会话时区钉成 UTC 是同一条口径。
     */
    return {
      user_id: String(shaped.userId),
      user_type: shaped.userType,
      tenant_id: shaped.tenantId === null ? null : String(shaped.tenantId),
      client_id: shaped.clientId,
      scopes: shaped.scopes ?? [],
      access_token: shaped.accessToken,
      exp: String(Math.floor(wallClockMillisOf(shaped.expiresTime) / 1000)),
    }
  }

  // ------------------------------------------------------------------ user

  /**
   * `GET /system/oauth2/user/{get,update}` 的 scope 判据。
   *
   * 实测（`:48098`）：不带 `scope` 签发令牌、用它打 `/user/get`，回
   * `403 缺少授权范围: user.read`（**HTTP 200**，业务信封）；签发时带
   * `scope=user.read` 就 200。`/user/update` 对应 `user.write`。
   *
   * scope 从**访问令牌行**取（`scopes` 列），不是从配置或请求头取 ——
   * 实测同一枚客户端签出的两枚令牌可以有不同的 scope，全看签发时的 `scope` 参数。
   */
  requireScope(row: OAuth2AccessTokenRow, scope: string): void {
    const scopes = row.scopes ?? []
    if (!scopes.includes(scope)) {
      throw businessError(403, `缺少授权范围: ${scope}`)
    }
  }

  /**
   * `GET /system/oauth2/user/get`：返回**令牌所属用户**。
   *
   * ## `userId` 参数是**装饰**，不参与查询
   *
   * 这一点实测推翻了一个很自然的猜测（「按 `userId` 查用户」）：
   *
   * ```
   * 同一枚令牌（属于 user_id=1），四个 userId 取值：
   *   (不给)        → data.id = 1
   *   ?userId=2     → data.id = 1
   *   ?userId=999999→ data.id = 1
   *   ?userId=abc   → data.id = 1
   * ```
   *
   * 四次全回 `1`，且 `data` 逐字节相同。所以这条端点的语义是
   * 「用令牌换它的用户信息」—— 那正是 OAuth2 的 `/userinfo` 该做的事
   * （RFC 7662 / OIDC 的 userinfo），`userId` 只是契约里声明了一个用不上的参数。
   *
   * **不能**照「查询参数」去实现它：那样 `?userId=2` 会返回别人的资料，
   * 而 scope 判据只判「有没有 `user.read`」，于是任何拿到 `user.read` 的
   * 第三方客户端都能读全租户的用户 —— 那是一处越权。
   *
   * ## 令牌属于哪个用户由 `user_id` 定；`0` 表示不属于任何用户
   *
   * `client_credentials` 签出的行实测是 `user_id = 0`，用它打这条端点回
   * `1002003003 用户不存在`（不是 401、也不是空对象）。
   *
   * ## 查用户带**令牌行**的租户，不是请求头
   *
   * 实测（`:48098`，用户 `tenant_id=1000`，三种 `tenant-id` 头各打一次）：
   *
   * | 令牌行的 `tenant_id` | 结果 |
   * | --- | --- |
   * | `1000` | 三种头都**查得到**（`tenantId: "1000"`） |
   * | `2002` | 三种头都回 `1002003003 用户不存在` |
   * | `NULL` | 同上（`tenant_id = NULL` 在三值逻辑下恒不成立） |
   *
   * 也就是说租户由**令牌**决定，与 `tenant-id` 请求头无关 —— 这也正是
   * 「第三方客户端拿 access_token 换 userinfo」该有的语义：客户端没有租户概念，
   * 令牌在签发那一刻已经绑定了租户。
   */
  async userInfo(row: OAuth2AccessTokenRow): Promise<OAuth2UserInfo> {
    this.requireScope(row, 'user.read')
    const userId = Number(row.userId)
    if (!Number.isFinite(userId) || userId === 0) {
      throw businessError(OAUTH2_USER_NOT_FOUND, '用户不存在')
    }
    return this.userInfoOfId(userId, row.tenantId)
  }

  /**
   * 按用户编号拼 `/system/oauth2/user/get` 的响应。
   *
   * ## 为什么不复用 `AuthRepository.findById()`
   *
   * | 字段 | 登录快照 | 本端点（JVM） |
   * | --- | --- | --- |
   * | `createTime` | `Date` → **epoch 毫秒**（`1793317495064`） | `"2026-10-30 07:44:55"` 文本，**截到秒** |
   * | `sex` | `sexOf()` 归一成 `0/1/2` | **库里原文**（`"男"` 也照原样） |
   * | 键 | 固定一组 | **NULL 的列整个键不出现**（见下） |
   *
   * ## 响应 = NON_NULL 序列化的固定字段表 —— 这一条推翻了两版实现
   *
   * 造 13 个探针用户（`nickname` / `sex` / `status` / `remark` / `email` / … 逐位
   * 摆出有值与 NULL 两种）之后，键数与键序**每行都不同**：
   *
   * | 探针 | 键数 | 多出/缺少 |
   * | --- | --- | --- |
   * | 只有必填列 | 11 | 无 `nickname`/`remark`/`sex`/`updateTime` |
   * | `+ nickname` | 12 | `nickname` |
   * | `+ remark=''`（空串也算有值） | 12 | `remark` |
   * | `sex='1'` | 13 | `sex` + `sex_dictText` |
   * | `sex='2'` | 13 | `sex` + `sex_dictText`（`女`） |
   * | `sex='男'`（字典里没有这一值） | 12 | `sex`，**没有** `sex_dictText` |
   * | `status=9`（字典里没有这一值） | 10 | **没有** `status_dictText` |
   * | 全字段 | 28 | 见下 |
   *
   * 所以「NULL 缺键」不是 `nickname`/`sex` 两列的特例，而是**每一列**的规则；
   * `*_dictText` 也一样 —— 字典里查不到标签时**整个键不出现**，而不是空串。
   * 上一版把这三种情况分别写成了「两列可缺 + `status_dictText` 恒在（查不到给
   * 空串）」，于是 `status=9` 的行会多出一个 `"status_dictText": ""`，
   * 而带 `email`/`mobile`/`workNo` 的行会少十几个键。
   *
   * ## 键序：`id`、两个时间戳、其余**按字母序**、关系块、两个 `*_dictText`
   *
   * 全字段探针给出的完整序（28 键，逐字）：
   *
   * ```
   * id, createTime, updateTime, avatar, detailAddress, email, entryDate, idCard,
   * loginDate, loginIp, mobile, nation, nativePlace, nickname, realname, remark,
   * sex, status, tenantId, userType, username, workNo,
   * depts, posts, deptIds, postIds, sex_dictText, status_dictText
   * ```
   *
   * 中段是**ASCII 字母序**（`userType` 在 `username` 前 —— `T`(84) < `n`(110)），
   * 关系四件与字典两件排在后面且自带次序。这不是本仓的风格选择：前端
   * 「改过哪些字段」的高亮按响应键序走，键序变了会让同一份数据在两版之间闪烁。
   *
   * ## 两个 `*_dictText` 的字典类型**不同**
   *
   * | 字段 | 字典类型 | 依据 |
   * | --- | --- | --- |
   * | `sex_dictText` | `system_user_sex` | 库里只登记了 `1 → 男`，但 `sex='2'` 回 `女`；把该表 `2` 的标签改成 `女X` 之后回 `女X` |
   * | `status_dictText` | `common_status` | 往 `common_status` 插 `9 → 九号` 之后，`status=9` 的行立刻有了 `status_dictText: "九号"` |
   *
   * 所以两者都**读库**，但读的不是同一张字典 —— 上一版两个都按 `common_status`
   * 查，`sex_dictText` 干脆没实现。
   */
  private async userInfoOfId(userId: number, tenantId: number | null): Promise<OAuth2UserInfo> {
    /**
     * 租户条件**只在令牌行有租户时**叠加。
     *
     * `tenantId === null` 时不能写成 `{ tenantId: null }`：那会渲染成
     * `tenant_id = NULL`，三值逻辑让它恒假（症状是「匿名签出的令牌反而查不到
     * 任何用户」）。实测：令牌行 `tenant_id` 为 NULL 时 JVM **不加**租户条件
     * —— `/user/update` 那一侧真的改到了 `tenant_id=1000` 的行。
     */
    const criteria: Record<string, unknown> = { id: String(userId) }
    if (tenantId !== null) criteria.tenantId = tenantId
    const rows = await this.db
      .selects<Record<string, unknown>>('SystemUser', USER_PROPERTIES)
      .where(criteria)
    const user = rows[0]
    if (user === undefined) {
      throw businessError(OAUTH2_USER_NOT_FOUND, '用户不存在')
    }
    const postRows = await this.postsOfId(userId)
    const deptRows = await this.departmentsOfId(userId)
    const statusLabel = statusLabelOf(
      textOrNull(user.status) ?? '',
      await this.dictLabelOf('common_status', textOrNull(user.status) ?? ''),
    )
    /**
     * `sex` **原样**（库里是 TEXT）：实测 `"男"` 就回 `"男"`，不做 0/1/2 归一；
     * 它的字典文本另走 `system_user_sex`，查不到标签时**整个键不出现**。
     */
    const sex = textOrNull(user.sex)
    const sexLabel = sex === null ? null : sexLabelOf(sex, await this.dictLabelOf('system_user_sex', sex))
    const info: Record<string, unknown> = { id: String(user.id) }
    // 下面这段的**书写顺序**就是线格式的键序（见方法注释里的 28 键表）。
    putText(info, 'createTime', secondTextOf(user.createTime))
    putText(info, 'updateTime', secondTextOf(user.updateTime))
    putText(info, 'avatar', textOrNull(user.avatar))
    putText(info, 'detailAddress', textOrNull(user.detailAddress))
    putText(info, 'email', textOrNull(user.email))
    putText(info, 'entryDate', dateTextOf(user.entryDate))
    putText(info, 'idCard', textOrNull(user.idCard))
    putText(info, 'loginDate', secondTextOf(user.loginDate))
    putText(info, 'loginIp', textOrNull(user.loginIp))
    putText(info, 'mobile', textOrNull(user.mobile))
    putText(info, 'nation', textOrNull(user.nation))
    putText(info, 'nativePlace', textOrNull(user.nativePlace))
    putText(info, 'nickname', textOrNull(user.nickname))
    putText(info, 'realname', textOrNull(user.realname))
    putText(info, 'remark', textOrNull(user.remark))
    if (sex !== null) info.sex = sex
    if (user.status !== null && user.status !== undefined) info.status = Number(user.status)
    putText(info, 'tenantId', textOrNull(user.tenantId))
    if (user.userType !== null && user.userType !== undefined) info.userType = Number(user.userType)
    putText(info, 'username', textOrNull(user.username))
    putText(info, 'workNo', textOrNull(user.workNo))
    info.depts = deptRows
    info.posts = postRows
    info.deptIds = deptRows.map((dept) => dept.id)
    info.postIds = postRows.map((post) => post.id)
    if (sexLabel !== null) info.sex_dictText = sexLabel
    if (statusLabel !== null) info.status_dictText = statusLabel
    return info as unknown as OAuth2UserInfo
  }

  /**
   * 用户所属岗位（`system_user_post` → `system_post`）。
   *
   * ## 元素形状同样是 NON_NULL 的固定字段表
   *
   * 探针（`sort` / `update_time` / `remark` / 名字全部 NULL，`status=9`）：
   *
   * ```json
   * {"id":"995120","createTime":"2026-12-03 13:56:51","code":"tn","status":1}
   * ```
   *
   * 也就是说「NULL 的列缺键」在这里也成立 —— 上一版恒写
   * `updateTime: null, remark: null, sort: null, status_dictText: ""`，与 JVM
   * 逐字节不同。字段序：`id, createTime, updateTime?, code, name?, remark?,
   * sort?, status, status_dictText?`（中段字母序）。
   */
  private async postsOfId(userId: number): Promise<readonly OAuth2PostInfo[]> {
    const edges = await this.db
      .selects<{ readonly postId: unknown }>('SystemUserPost', ['postId'])
      .where({ userId: String(userId) })
    const postIds = edges.map((edge) => String(edge.postId))
    if (postIds.length === 0) return []
    const rows = await this.db
      .selects<Record<string, unknown>>('Post', [
        'id', 'createTime', 'updateTime', 'code', 'name', 'remark', 'sort', 'status',
      ])
      .whereIn('id', postIds)
    const labelOf = await this.dictLabelsOf('common_status')
    // 行序**原样**保留查询返回序 —— 不按边表重排。实测见 `departmentsOfId()` 的注释。
    return [...rows].map((post) => {
        const info: Record<string, unknown> = { id: String(post.id) }
        putText(info, 'createTime', secondTextOf(post.createTime))
        putText(info, 'updateTime', secondTextOf(post.updateTime))
        putText(info, 'code', textOrNull(post.code))
        putText(info, 'name', textOrNull(post.name))
        putText(info, 'remark', textOrNull(post.remark))
        putNumber(info, 'sort', post.sort)
        if (post.status !== null && post.status !== undefined) info.status = Number(post.status)
        const statusCode = textOrNull(post.status) ?? ''
        const label = statusLabelOf(statusCode, labelOf.get(statusCode) ?? null)
        if (label !== null) info.status_dictText = label
        return info as unknown as OAuth2PostInfo
      })
  }

  /**
   * 用户所属部门：**完整对象数组**，元素形状同样 NON_NULL。
   *
   * 十一键的上限（全字段探针，逐字）：
   *
   * ```json
   * {"id":"102","createTime":"2021-01-05 17:03:47","updateTime":"2021-12-15 05:01:40",
   *  "email":"ry@qq.com","leafFlag":false,"name":"长沙分公司","phone":"15888888888",
   *  "sort":2,"status":1,"tenantId":"2002","status_dictText":"开启"}
   * ```
   *
   * 而 `update_time` / `email` / `phone` / `name` / `sort` / `tenant_id` 为 NULL 时
   * 只回五键：`{"id","createTime","leafFlag","status","status_dictText"}`。
   * `leaf_flag` 是 `NOT NULL` 的 `boolean`，**原样透出**（不转 `0/1`）。
   *
   * ## 行序是**查询返回序**，不按边表重排 —— 这是实测，与登录侧相反
   *
   * 三轮探针（每轮把「边表插入序」与「`system_dept` 插入序」摆成相反方向）：
   *
   * | `system_dept` 插入序 | 边表插入序 | JVM 的 `deptIds` |
   * | --- | --- | --- |
   * | `100,101,102` | `102,101,100` | `100,101,102` |
   * | `102,101,100` | `100,101,102` | `102,101,100` |
   * | `102,100`（两行） | `102,100` | `102,100` |
   *
   * 前两行说明它跟的是**部门表**的顺序，不是边表 —— 那是 PG 无 `ORDER BY` 时的
   * 堆扫描序，也就是「这一行什么时候被插进 `system_dept`」。`posts` 同一条（探针
   * 里把 `system_post` 的插入序与边表序反着摆，结果跟的是 `system_post`）。
   *
   * 这与登录侧（`system-auth` 的 `sortByEdgeOrder`）**相反**，所以这里刻意不做
   * 那个重排：照抄登录侧会让两版在「边表序 ≠ 部门表序」时给出不同数组，
   * 而第三方客户端按 `deptIds[0]` 取主部门的人会拿到不同的部门。
   *
   * 复刻这个行为不需要额外动作 —— 本层本来就是 `where in (…)` 直接映射，
   * 只要**不**排序就与 JVM 同源（两边都是 PG 的返回序）。
   */
  private async departmentsOfId(userId: number): Promise<readonly OAuth2DeptInfo[]> {
    const edges = await this.db
      .selects<{ readonly deptId: unknown }>('SystemUserDept', ['deptId'])
      .where({ userId: String(userId) })
    const ids = edges.map((edge) => String(edge.deptId))
    if (ids.length === 0) return []
    const rows = await this.db
      .selects<Record<string, unknown>>('SystemDept', [
        'id', 'createTime', 'updateTime', 'email', 'leafFlag', 'name', 'phone',
        'sort', 'status', 'tenantId',
      ])
      .whereIn('id', ids)
    const labelOf = await this.dictLabelsOf('common_status')
    return [...rows].map((dept) => {
        const info: Record<string, unknown> = { id: String(dept.id) }
        putText(info, 'createTime', secondTextOf(dept.createTime))
        putText(info, 'updateTime', secondTextOf(dept.updateTime))
        putText(info, 'email', textOrNull(dept.email))
        // `leafFlag` 是 **boolean**（库里 `boolean`），原样透出，不转 `0/1`。
        info.leafFlag = dept.leafFlag === true || dept.leafFlag === 1 || dept.leafFlag === 't'
        putText(info, 'name', textOrNull(dept.name))
        putText(info, 'phone', textOrNull(dept.phone))
        putNumber(info, 'sort', dept.sort)
        if (dept.status !== null && dept.status !== undefined) info.status = Number(dept.status)
        putText(info, 'tenantId', textOrNull(dept.tenantId))
        const statusCode = textOrNull(dept.status) ?? ''
        const label = statusLabelOf(statusCode, labelOf.get(statusCode) ?? null)
        if (label !== null) info.status_dictText = label
        return info as unknown as OAuth2DeptInfo
      })
  }

  /** 一条字典值 → 标签；查不到给 `null`（调用点据此**不写这个键**）。 */
  private async dictLabelOf(dictType: string, value: string): Promise<string | null> {
    return (await this.dictLabelsOf(dictType)).get(value) ?? null
  }

  /**
   * 整个字典的 `value → label`。一趟取回，不逐值查。
   *
   * ## 过滤是 `deleted <> 1`，不是 `deleted = 0`
   *
   * 实测（`:48098`）：往 `common_status` 插一行 `value=9, deleted=2`，`status=9`
   * 的用户**立刻**有了 `status_dictText: "九号-已删2"` —— 也就是说 `2` 参与匹配。
   * 再插一行 `deleted=1`（真正的逻辑删除），`status=1` 的标签仍然是原来的 `开启`。
   * 所以判据就是 `deleted <> 1`（`@LogicalDeleted("1")` 的原义），
   * 而不是 `system-contract-crud` 的 `dictionary.ts` 那份 `deleted = 0`
   * —— 两处写法不同是因为那边读的是**列表接口**（要把 `2` 也排除给前端看），
   * 这里读的是**标签解析**（JVM 的 `DictFrameworkUtils` 只排 `1`）。
   *
   * ## 同值多行时**先到的赢**
   *
   * JVM 侧是 `.first { it.value == value }`。这里用 `has()` 守住先到的那一行：
   * 反过来（后到的覆盖）在「同一字典有重复 value」的数据里会让两版给出不同标签，
   * 而那种数据本来就该被清理 —— 这里选与 JVM 同向的那一侧。
   */
  private async dictLabelsOf(dictType: string): Promise<Map<string, string>> {
    const rows = await this.db
      .selects<Record<string, unknown>>('DictData', ['value', 'label', 'deleted'])
      .where({ dictType })
    const labels = new Map<string, string>()
    for (const row of rows) {
      if (textOrNull(row.deleted) === '1') continue
      const value = textOrNull(row.value)
      if (value === null || labels.has(value)) continue
      labels.set(value, textOrNull(row.label) ?? '')
    }
    return labels
  }

  /**
   * `PUT /system/oauth2/user/update`：改**令牌所属用户**的资料。成功恒回 `true`。
   *
   * ## `userId` 参数同样被忽略
   *
   * 实测（同一枚属于 user_id=1 的令牌）：
   *
   * | 请求 | 结果 |
   * | --- | --- |
   * | （不给 `userId`） | `true`，user 1 的 nickname 变了 |
   * | `?userId=2` | `true`，**user 1** 的 nickname 变了（user 2 没变） |
   * | `?userId=999999` | `true`，user 1 变了 |
   * | `?userId=abc` | `true`，user 1 变了 |
   *
   * ## 判据次序：scope → 用户存在性 → 邮箱格式
   *
   * 四条实测钉死了这个次序：
   *
   * | 令牌 | 提交体 | 结果 |
   * | --- | --- | --- |
   * | 只有 `user.read` | `{"email":"a@b"}` | `403 缺少授权范围: user.write` |
   * | 令牌租户与用户不匹配 | `{"email":"a@b"}` | `1002003003 用户不存在` |
   * | 令牌 `user_id=0` | 任意 | `1002003003 用户不存在` |
   * | 用户存在 | `{"email":"a@b"}` | `400 邮箱格式不正确`，且 nickname 未改 |
   *
   * 上一版对前三种都回 `true`（「找不到就当成功」），于是「令牌租户不对」与
   * 「改成功了」在外部完全同形 —— 第三方客户端会一直重试一个永远不生效的写。
   *
   * ## 写的是**四列** + `update_time`，`avatar` **不写**
   *
   * 造一行把全部列填满，再 `PUT {"nickname":"after"}`，逐列对比（实测）：
   *
   * | 列 | 结果 |
   * | --- | --- |
   * | `nickname` | 变 `after` |
   * | `email` / `mobile` / `sex` | 变 **NULL**（提交体是**全量覆盖**，不是补丁） |
   * | `avatar` | **保持原值** —— 即使提交体里给了 `{"avatar":"newav"}` 也不变 |
   * | `remark` / `realname` / `workNo` / `nation` / … | 保持原值 |
   * | `update_time` | 变**现在**（每次调用都变，提交体是 `{}` 也变） |
   * | `updater` / `creator` | 保持原值 |
   *
   * 所以这一条**不能**走 `AuthRepository.updateProfile()`：那个方法的入参是
   * 个人中心那五列（含 `avatar`），照抄会把头像覆盖掉。这里直接按描述符写四列，
   * 与 `userInfoOfId()` 自己投影是同一条理由 —— 协议端点的读写形状与登录快照不同。
   *
   * ## `email` 的格式判据（实测五档）
   *
   * | 值 | 结果 |
   * | --- | --- |
   * | `""`（空串） | 通过（写成 NULL / 空） |
   * | `a` / `a@b` | 400 邮箱格式不正确 |
   * | `a@b.c` / `zz@zz.zz` | 通过 |
   *
   * ## 数字会**转成字符串**再写
   *
   * 实测 `{"nickname":123}` 之后库里是字符串 `"123"`，`{"sex":2}` / `{"mobile":13800000000}`
   * 同理。
   */
  async updateUser(
    row: OAuth2AccessTokenRow,
    input: Readonly<Record<string, unknown>>,
  ): Promise<boolean> {
    this.requireScope(row, 'user.write')
    requireScalarFields(input)
    const userId = Number(row.userId)
    if (!Number.isFinite(userId) || userId === 0) {
      throw businessError(OAUTH2_USER_NOT_FOUND, '用户不存在')
    }
    const criteria: Record<string, unknown> = { id: String(userId) }
    if (row.tenantId !== null) criteria.tenantId = row.tenantId
    const rows = await this.db.selects<{ readonly id: unknown }>('SystemUser', ['id']).where(criteria)
    if (rows.length === 0) {
      throw businessError(OAUTH2_USER_NOT_FOUND, '用户不存在')
    }
    /**
     * 校验次序（十三档实测，见方法注释的表）：
     * **邮箱长度 → 邮箱格式 → 手机号长度 → 邮箱唯一 → 手机号唯一**。
     *
     * 写成「先算好两个值、再按次序校验」而不是「边算边校验」：次序本身就是契约
     * （`{"email":"x"*60,"mobile":"1"}` 回的是邮箱长度而不是手机号长度），
     * 而交错写法会让次序藏进语句顺序，改动一行就悄悄换了判据。
     */
    const email = trimmedOrNull(input.email)
    const mobile = trimmedOrNull(input.mobile)
    if (email !== null && email.length > 50) {
      throw platformError('validation', '邮箱长度不能超过 50 个字符')
    }
    if (email !== null && !isMailText(email)) {
      throw platformError('validation', '邮箱格式不正确')
    }
    // 手机号只判**长度**，不判字符集：实测 `mobile=abcdefghijk`（11 个字母）通过，
    // 而 ` 1380000000`（trim 后 10 位）回长度错。判字符集会拒掉 JVM 收的值。
    if (mobile !== null && mobile.length !== 11) {
      throw platformError('validation', '手机号长度必须 11 位')
    }
    /**
     * 唯一性判据**带租户**，且与 `AuthRepository.findProfileDuplicates()` 同口径
     * （那边有完整的实测表，见 `system-auth/backend/types.ts`）。四条在本条端点上
     * 重测过：
     *
     * | 场景 | 结果 |
     * | --- | --- |
     * | 同租户里别人的 `email` | `1002003002 邮箱已经存在` |
     * | 同租户里别人的 `mobile` | `1002003001 手机号已经存在` |
     * | 跨租户同号 | 通过 |
     * | 对方 `tenant_id` 是 `NULL` | 通过（三值逻辑） |
     * | 自己那一行 | 通过 |
     *
     * **邮箱先于手机号**：两者同时撞时 JVM 回的是邮箱（实测 `{"mobile":"132…","email":"o1@x.y"}`
     * 两个都在别人手里 → `邮箱已经存在`）。
     *
     * 提交的是 `null`（键缺失）时**不查**：全量覆盖会把该列写成 NULL，
     * 而 NULL 不可能撞任何人。查一次只会让「只改昵称」多一次全表扫。
     */
    const duplicates = await this.duplicatesOf(userId, row.tenantId, email, mobile)
    if (duplicates.email) {
      throw businessError(OAUTH2_EMAIL_DUPLICATED, '邮箱已经存在')
    }
    if (duplicates.mobile) {
      throw businessError(OAUTH2_MOBILE_DUPLICATED, '手机号已经存在')
    }
    await this.db
      .updates('SystemUser')
      .where(criteria)
      .set({
        nickname: textOf(input.nickname),
        email,
        mobile,
        sex: textOf(input.sex),
        // `update_time` 用**库里的时钟**（与 `persist()` / `isExpired()` 同一条理由：
        // 进程时钟与库的会话时区不必相同，而 `nowText()` 已经把两个方言都盖住了）。
        updateTime: await this.nowText(),
      })
    return true
  }

  /**
   * 这两列在**同租户**里是否已被别人占用。
   *
   * 两条查询分开而不是一条 OR：两个布尔要分别回两个不同的错误码，
   * 而合成一条就只能拿到「至少有一个撞了」。查询本身都是 `limit 1` + 索引列，
   * 两次比一次多一个往返 —— 这条端点不是热路径（`/user/update` 是人工改资料）。
   *
   * `email` / `mobile` 为 `null` 时不发查询（见调用点的说明）。
   * `tenantId` 为 `null` 时**不带租户条件**：实测「自己没租户」时撞任何租户都报冲突
   * （与 `system-auth` 的 `findProfileDuplicates()` 同一条判据）。
   * 两个条件都排除自己（`id <> 自己`）：把 `< >` 写成 `!=` 在这里等价，
   * 但 `<>` 与 SQL 标准一致，读代码的人不必怀疑方言。
   */
  private async duplicatesOf(
    userId: number,
    tenantId: number | null,
    email: string | null,
    mobile: string | null,
  ): Promise<{ readonly email: boolean; readonly mobile: boolean }> {
    const probe = async (property: string, value: string): Promise<boolean> => {
      const match: Record<string, unknown> = { [property]: value }
      if (tenantId !== null) match.tenantId = tenantId
      const rows = await this.db
        .selects<{ readonly id: unknown }>('SystemUser', ['id'])
        .where(match)
      return rows.some((row) => String(row.id) !== String(userId))
    }
    return {
      email: email === null ? false : await probe('email', email),
      mobile: mobile === null ? false : await probe('mobile', mobile),
    }
  }
}

/**
 * 提交体里的一个值 → 文本或 `null`。
 *
 * 三种输入三种结果，全部有实测依据：
 *
 * | 输入 | 结果 |
 * | --- | --- |
 * | 键缺失 / `null` | `null` —— 「没提交」= 写成 NULL（这是全量覆盖语义） |
 * | 数字（`123`） | `"123"` —— 实测 `{"nickname":123}` 之后库里是字符串 |
 * | 字符串 | 原样（**不 trim**） |
 */
function textOf(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return null
}

/**
 * 五个已知字段必须是**标量**（字符串 / 数字 / 布尔 / `null`）。
 *
 * ## 实测：数组与对象回的是**请求体那句 400**，不是「值不合法」
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | `{"nickname":["a"]}` | 400 `请求体缺失、格式错误或 Content-Type 不受支持` |
 * | `{"nickname":{"a":1}}` | 同上 |
 * | `{"email":["a@b.c"]}` / `{"mobile":{}}` | 同上 |
 * | `{"zzz":[1,2]}`（**未知**键） | `200 true` |
 *
 * 前三行说明这一档发生在**反序列化**：Ktor 的 `receive<UserProfileUpdateReqVO>()`
 * 无法把数组塞进 `String?`，于是整个请求被判成格式错 —— 与「认不出 Content-Type」
 * 用的是同一个出口（`respondRequestBodyError()`）。第四行是它的对照：未知键在
 * DTO 里根本不存在，`Jackson` 默认忽略它们，于是数组也没人管。
 *
 * ## 为什么在 service 里判而不是在 controller 里
 *
 * 判据属于「这条端点收什么形状的体」，与 `textOf()` / `trimmedOrNull()` 的转换
 * 是同一族事实；放进 controller 会让「哪几列是已知字段」这份名单分散到两个文件。
 * 抛的错与 `receiveJsonBody()` 同 kind 同文案 —— 对调用方是同一句。
 */
function requireScalarFields(input: Readonly<Record<string, unknown>>): void {
  for (const key of ['nickname', 'email', 'mobile', 'sex', 'avatar'] as const) {
    const value = input[key]
    if (value === undefined || value === null) continue
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') continue
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
}

/**
 * 提交体里的一个值 → **trim 过的**文本或 `null`。
 *
 * 用于 `email` / `mobile` 这两列（`nickname` / `sex` / `avatar` 不走这里，见
 * {@link textOf}）：
 *
 * | 输入 | 结果 | 依据 |
 * | --- | --- | --- |
 * | `"  "` / `""` | `null`（写成 NULL） | 实测 `{"mobile":"  "}` 之后列是 NULL |
 * | `" 13800000000 "` | `"13800000000"` | 实测 13 字符带空格的手机号**通过**长度校验 |
 * | `123` / `true` | `"123"` / `"true"` | 实测 `{"mobile":13800000000}` 落成文本 |
 *
 * 与 {@link textOf} 分成两个函数而不是加一个开关参数：那两族的差别是
 * 「空白是否算有值」，把开关放进来会让每个调用点都要回答一次，而答案只有两种。
 */
function trimmedOrNull(value: unknown): string | null {
  const text = textOf(value)
  if (text === null) return null
  const trimmed = text.trim()
  return trimmed.length === 0 ? null : trimmed
}

/**
 * 邮箱格式：`x@y.z`（`.` 之后至少一位）。
 *
 * 实测五档定下的判据，见 `updateUser` 的注释表。用宽松的正则而不引一个
 * 完整的 RFC 5322 实现：判据只需要与 JVM 那一侧**同结论**，而 JVM 用的是
 * 一条简单的 `@` + 域名点号检查（`a@b` 被拒、`a@b.c` 通过）。
 */
function isMailText(text: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text)
}

/**
 * `scope` 参数 → 令牌行里的 `scopes` 数组（空格分隔、去空、**不去重**）。
 *
 * 不去重是实测的：`scope=user.read%20user.read` 落库是
 * `["user.read", "user.read"]`（两个元素），响应里的 `scope` 也是
 * `"user.read user.read"`。上一版这里做了 `new Set(...)` —— 症状不是报错，
 * 而是「响应里的 `scope` 比请求里少一段」，第三方客户端若按 `scope` 回读
 * 自己做过的授权就会对不上。
 */
function scopeOf(scope: string | null): readonly string[] {
  if (scope === null) {
    return []
  }
  return scope.split(/\s+/).map((part) => part.trim()).filter((part) => part.length > 0)
}

/**
 * 第 7 档：请求的 `scope` 每段都必须在客户端的 `scopes` 里。
 *
 * 实测三档（`:48098`，`default` 的 `scopes` 是 `["user.read","user.write"]`）：
 *
 * | `scope` | 结果 |
 * | --- | --- |
 * | 不带 / 空串 / 只有空白 | 通过（`scope: null`） |
 * | `user.read` / `user.write` / `user.read user.write` | 通过 |
 * | `other` / `user.read other` / `user.write zz` | `1002020004 授权范围过大` |
 *
 * 判据是**逐段**，不是「整串相等」：`user.read user.write` 两段都在
 * 白名单里就通过，而 `user.read other` 因为多了一段 `other` 而失败。
 *
 * `client.scopes` 为 `null`（实测 `c` / `cid1` / `m2cf27a` 三行）时**任何非空
 * `scope` 都过不了**，但**不带 `scope` 仍可通过** —— `null` 表示「没登记范围」，
 * 不是「全部允许」也不是「全部拒绝」。
 */
function requireScopeWithin(client: OAuth2ClientRow, scope: string | null): void {
  const requested = scopeOf(scope)
  if (requested.length === 0) {
    return
  }
  const allowed = client.scopes ?? []
  if (requested.some((part) => !allowed.includes(part))) {
    throw businessError(OAUTH2_SCOPE_TOO_BROAD, '授权范围过大')
  }
}

/**
 * 一条 `timestamp` 的**UTC 墙上时间** → 毫秒 epoch。
 *
 * ## 这个函数存在的唯一理由：`Date` 那条支路会错 8 小时
 *
 * 本仓的时间列在两种方言里都**无时区**（PostgreSQL `timestamp without time zone`、
 * sql.js `TEXT`），而全仓口径是「存进去的那串数字是 **UTC 墙上时间**」（见
 * `date-kit` 的 `utcDateTimeTextOfDate`，也与 JVM 容器 `Etc/UTC` 一致）。
 *
 * `pg` 把这样一列交给 JS 时**不是**给文本，而是先解析成 `Date` —— 而它用的时区是
 * **进程本地时区**，不是 UTC。实测（`2030-05-06 07:08:09.9995` 这一行）：
 *
 * | 进程 `TZ` | `Date.toISOString()` | `getTime()` | 本地 getter |
 * | --- | --- | --- | --- |
 * | `UTC` | `2030-05-06T07:08:09.999Z` | `1904281689999` | `2030-05-06 07:08:09.999` |
 * | `Asia/Shanghai` | `2030-05-05T23:08:09.999Z` | `**1904252889999**` | `2030-05-06 07:08:09.999` |
 *
 * 两行差 **28800000 ms（8 小时）**，而**本地 getter 两行相同**。也就是说
 * `Date` 里唯一还保真的信息是「本地 getter 读出来的墙上时间」——`getTime()` 与
 * `toISOString()` 都已经被本地时区折过一次。
 *
 * 所以：**要用 `Date.UTC(...)` 把本地 getter 重新拼成 epoch**，那正好是 `pg` 那次
 * 换算的逆运算，结果与进程时区无关。
 *
 * ## 上一版为什么在这里错了
 *
 * 上一版写的是 `value.getTime()`，于是同一份代码在 `TZ=UTC` 的容器里对、在
 * `TZ=Asia/Shanghai` 的开发机/CI 上整体偏 8 小时。更麻烦的是**它不报错**：
 * 症状是 `/check-token` 的 `exp` 小 28800、以及「刷新令牌明明还有 4 小时却回
 * `刷新令牌已过期`」—— 看起来像判据写反了，而判据是对的，只是时钟换算错。
 *
 * `bun test` 默认进程 `TZ=UTC`，所以夹具用例**测不出**这一档；这条判据只能靠
 * 真 PG 对拍或显式构造「像 `pg` 那样解的 `Date`」来守（见
 * `tests/protocol-token.test.ts` 的那条用例）。
 *
 * ## 三种输入
 *
 * | 输入 | 来源 | 处理 |
 * | --- | --- | --- |
 * | `Date` | `pg` 解析过的时间列（**真库主路径**） | 本地 getter → `Date.UTC` |
 * | 文本 | `sql.js` 交回来的原文、以及本服务自己写的值 | 补 `Z` 后 `Date.parse` |
 * | 数字 | `sql.js` 某些路径上把 `TIMESTAMP` 当数值给 | 原样 |
 *
 * 文本这条**必须显式补 `Z`**：`Date.parse('2030-05-06 07:08:09')`（无 `Z`）在 V8 上
 * 按**本地时区**解释，那是同一个 8 小时陷阱的另一个入口。
 *
 * 解析失败时抛错而不是回 `0`：`0` 是 1970，`exp` 会变成一个「早已过期」的时间戳，
 * 症状与真正的缺陷（解析失败）差得很远，且下一个读代码的人会去查时钟。
 *
 * 导出只为一个回归用例：`sql.js` 永远给**文本**，`Date` 那一支在包内测不到
 * （`tests/protocol-token.test.ts` 的「exp：Date 支路」）。同 `system-user` 的
 * `snapshotOf` 那一条。
 */
export function wallClockMillisOf(value: unknown): number {
  if (value instanceof Date) {
    // 逆运算：把「本地 getter 读到的墙上时间」按 UTC 重新拼成 epoch。
    return Date.UTC(
      value.getFullYear(),
      value.getMonth(),
      value.getDate(),
      value.getHours(),
      value.getMinutes(),
      value.getSeconds(),
      value.getMilliseconds(),
    )
  }
  if (typeof value === 'number') return value
  const text = String(value).replace('T', ' ')
  const millis = Date.parse(`${text}Z`)
  if (!Number.isFinite(millis)) {
    throw new Error(`OAuth2：expires_time 的文本无法解析（${String(value)}）`)
  }
  return millis
}

/**
 * 毫秒时间戳 → `YYYY-MM-DD HH:MM:SS.ffffff`（**UTC**，micro 位补零）。
 *
 * `Date.toISOString()` 给的是 `2026-12-03T05:03:24.294Z`，换个分隔符就成了
 * 本函数要的形状；但它的毫秒只有 3 位，而列里既有的值是 6 位（实测
 * `05:03:24.294723`）。补三位零之后两种来源的宽度一致 —— 否则
 * 「先插的令牌 3 位、后插的 6 位」会让按文本比较的排序抖动。
 */
function utcTimestampText(millis: number): string {
  const iso = new Date(millis).toISOString()
  // `2026-12-03T05:03:24.294Z` → `2026-12-03 05:03:24.294000`
  return iso.slice(0, 10) + ' ' + iso.slice(11, 19) + iso.slice(19, 23) + '000'
}

/**
 * 小数秒补/截到**恰好六位**。
 *
 * 两个方言给的宽度不同：PostgreSQL 的 `US` 恒给六位（`…24.294723`），
 * sqlite 的 `%f` 只给三位（`…33.862`）。{@link OAuth2ProtocolService} 的
 * `nowText()` 对它有一条形状断言，而且 `plusSecondsText()` 的结果会与列里
 * 既有的六位值按文本比较 —— 宽度不齐会让那条断言在两个方言上变成两条判据，
 * 所以归一放在这里，只做宽度、不碰语义。
 */
function microsecondTextOf(text: string): string {
  const dot = text.indexOf('.')
  if (dot === -1) return `${text}.000000`
  const head = text.slice(0, dot)
  const fraction = text.slice(dot + 1).replace(/[^0-9]/g, '').slice(0, 6)
  return `${head}.${fraction.padEnd(6, '0')}`
}

/** 32 位小写十六进制（128 bit 熵）。 */
function randomHex32(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * 往响应对象里写一个**非 NULL 才有**的文本键。
 *
 * `object` 的插入顺序就是 JSON 的键序（JS 保证字符串键按插入序序列化），
 * 所以调用点的书写顺序 = 线格式顺序。写成这样一个助手而不是
 * 「`...(value === null ? {} : { key: value })`」散在十几行里：后者在键名拼错时
 * 静默多/少一个键，而这里键名是同一个字面量传给 `set`。
 */
function putText(target: Record<string, unknown>, key: string, value: string | null): void {
  if (value !== null) target[key] = value
}

/**
 * `common_status` 的标签：**库里优先，查不到时用内置的两档**。
 *
 * ## 为什么需要回退（实测，两次独立的清库实验）
 *
 * 把 `common_status` 整个删掉之后，`status=0` 仍回 `关闭`、`status=1` 仍回 `开启`；
 * 而 `status=2` / `status=3` / `status=9` 回**缺键**。再把 `9 → 九号` 插回去，
 * `status=9` 立刻变成 `九号`。所以 JVM 是「`DictFrameworkUtils` 查库，查不到再走
 * 代码里那份 `CommonStatusEnum` 的枚举标签」。
 *
 * 只有 `0/1` 两档有内置标签（那两个值在枚举里存在）。**不能**把「查不到」当成
 * `关闭`：那会把 `status=9` 的用户标成已关闭，而 JVM 是让它缺键。
 *
 * ## 库里优先而不是枚举优先
 *
 * 把 `common_status` 的 `0` 标签改成别的值之后再查，回的是**改后的**标签 ——
 * 也就是说运维改字典立刻生效。这一点与「内置回退」不冲突：回退只在库里没有
 * 这一行时发生。
 */
function statusLabelOf(code: string, fromDictionary: string | null): string | null {
  if (fromDictionary !== null) return fromDictionary
  if (code === '0') return '关闭'
  if (code === '1') return '开启'
  return null
}

/**
 * `system_user_sex` 的标签：**库里优先，查不到时用内置 `1/2` 两档**。
 *
 * 实测：把 `system_user_sex` 整个删掉之后，`sex=1` 仍回 `男`、`sex=2` 仍回 `女`；
 * `sex=0` / `sex=3` / `sex=9` 回缺键。把 `2 → 乙` 插进字典，`sex=2` 立刻变 `乙`。
 * 与 {@link statusLabelOf} 同一条判据（JVM 的 `SexEnum` 有两档、`CommonStatusEnum`
 * 有两档，而两处都是「字典先、枚举兜底」）。
 */
function sexLabelOf(code: string, fromDictionary: string | null): string | null {
  if (fromDictionary !== null) return fromDictionary
  if (code === '1') return '男'
  if (code === '2') return '女'
  return null
}

/**
 * `date` 列 → `yyyy-MM-dd`，**复用 `system-api` 的混合历换算**。
 *
 * 为什么不写成 `secondTextOf()`：那一列是 `date`（没有时分秒），而
 * `secondTextOf()` 对字符串只截小数位、不补零 —— 看着也能用。真正的差别在
 * **1582-10-15 之前**：PostgreSQL 的 `date` 在那一区间用儒略历解释，`pg` 把它
 * 解析成 `Date` 之后按公历 getter 读出来会差 4~10 天。逐格证据与复刻方式见
 * `system-api/backend/legacy-rows.ts` 的 `legacyDateText()`。
 */
function dateTextOf(value: unknown): string | null {
  return legacyDateText(value) ?? null
}

/** 同上，数值列（`sort`）：NULL 时缺键，有值时是 **number**（不是文本）。 */
function putNumber(target: Record<string, unknown>, key: string, value: unknown): void {
  if (value === null || value === undefined) return
  target[key] = Number(value)
}

/**
 * 一个标量 → 文本或 `null`。
 *
 * 认 `unknown` 而不是 `string | number | undefined`：调用点的输入是
 * `db.selects<Record<string, unknown>>` 的行（描述符读出来的值类型本来就宽
 * —— `bigint` 走精确文本、`integer` 走 number、可空列可能是 `null`）。
 * 在签名上收窄只会逼调用点到处写断言，而这里的判据本来就只看三种情形。
 */
function textOrNull(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  if (value instanceof Date) return dateTimeText(value) ?? null
  return null
}

/**
 * 时间列 → `YYYY-MM-DD HH:MM:SS`（**截到秒**、不补零之外的任何修饰）。
 *
 * `/user/get` 的 `createTime` / `updateTime` 是**秒级**文本（实测
 * `"2026-10-30 07:44:55"`，而库里是 `… 07:44:55.064667`）—— 与 `token-read.ts`
 * 的 `secondTextOf()` 同一口径。所以这里不是「格式化」，是**截断**：
 * `date` 列（`2026-12-03`）原样返回，不会被补成 `… 00:00:00`。
 */
function secondTextOf(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    const text = dateTimeText(value)
    if (text === null) return null
    const dot = text.indexOf('.')
    return dot === -1 ? text : text.slice(0, dot)
  }
  const text = String(value).replace('T', ' ')
  const dot = text.indexOf('.')
  return dot === -1 ? text : text.slice(0, dot)
}

// ---------------------------------------------------------------- JSON 列的读写

/**
 * `simple-json` 列读回来的原文形状。
 *
 * 这两个类型只在本文件里用：它们是「**还没解**的原始行」，解完才是
 * `OAuth2ClientRow` / `OAuth2AccessTokenRow`。分成两个类型而不是给正式类型
 * 加 `unknown` 断言，是为了让「读侧一定要解一次」在类型上有个落点 ——
 * 正式类型上写着 `readonly string[] | null`，而库交回来的其实是文本，
 * 用同一个类型接就会让「忘了解」编译期也过。
 */
interface RawClientRow {
  readonly clientId: string
  readonly name: string
  readonly status: unknown
  readonly secret: string | null
  readonly accessTokenValiditySeconds: unknown
  readonly refreshTokenValiditySeconds: unknown
  readonly authorizedGrantTypes: unknown
  readonly scopes: unknown
  readonly autoApproveScopes: unknown
  readonly redirectUris: unknown
}

interface RawAccessTokenRow {
  readonly accessToken: string
  readonly refreshToken: string
  readonly clientId: string
  readonly userId: unknown
  readonly userType: unknown
  readonly tenantId: unknown
  readonly scopes: unknown
  readonly expiresTime: string
  readonly userInfo: unknown
}

/** 访问令牌行的投影列（三处读共用，`tokenRowOf` / `checkToken` / 刷新）。 */
const ACCESS_TOKEN_PROPERTIES: readonly string[] = [
  'accessToken', 'refreshToken', 'clientId', 'userId', 'userType', 'tenantId',
  'scopes', 'expiresTime', 'userInfo',
]

/** 原始行 → {@link OAuth2AccessTokenRow}（把两个 `jsonb` 列解回 JS 值）。 */
function accessTokenRowOf(row: RawAccessTokenRow): OAuth2AccessTokenRow {
  return {
    accessToken: row.accessToken,
    refreshToken: row.refreshToken,
    clientId: row.clientId,
    userId: Number(row.userId),
    userType: Number(row.userType),
    tenantId: row.tenantId === null || row.tenantId === undefined ? null : Number(row.tenantId),
    scopes: jsonArrayOf(row.scopes),
    expiresTime: row.expiresTime,
    userInfo: jsonObjectOf(row.userInfo),
  }
}

/**
 * `scopes` 列 → `string[]`，读不到就 `null`。
 *
 * 三种形态都要能读：库交回来的 **JSON 文本**（本仓描述符把 `jsonb` 声明成
 * `simple-json` = 文本列，这是主路径）、驱动已经解好的**数组**（`sql.js` 或
 * 将来换了列类型）、以及 SQL `NULL`。
 *
 * `JSON.parse` 失败时回 `null` 而不是抛：这一列的形状由库保证，解不开说明
 * 驱动给了别的东西，那时「当作没登记」比让整条端点 500 更有用 —— 副作用是
 * `1002020003 不支持该授权类型`，一个能被看见的拒绝，而不是 500。
 */
function jsonArrayOf(value: unknown): readonly string[] | null {
  if (value === null || value === undefined) return null
  const parsed = typeof value === 'string' ? tryParseJson(value) : value
  if (!Array.isArray(parsed)) return null
  return parsed.map((item) => (typeof item === 'string' ? item : String(item)))
}

/** `user_info` 列 → 对象，读不到就 `null`。判据与 {@link jsonArrayOf} 同一条。 */
function jsonObjectOf(value: unknown): Readonly<Record<string, string>> | null {
  if (value === null || value === undefined) return null
  const parsed = typeof value === 'string' ? tryParseJson(value) : value
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(parsed as Record<string, unknown>)) {
    result[key] = typeof item === 'string' ? item : String(item)
  }
  return result
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
