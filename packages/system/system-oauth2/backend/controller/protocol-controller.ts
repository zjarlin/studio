/**
 * `/system/oauth2/**` 的 **OAuth2 协议端点**：五条。
 *
 * ## 与 `token-controller.ts` 是两族，不要合并
 *
 * | 文件 | 端点 | 谁调 |
 * | --- | --- | --- |
 * | `token-controller.ts` | `/system/oauth2-token/{page,delete,delete-list}` | 本仓前端（管理端令牌列表） |
 * | 本文件 | `/system/oauth2/{authorize,check-token,token}` 与 `/system/oauth2/user/{get,update}` | **第三方 OAuth2 客户端** |
 *
 * 两族的入参形状、鉴权方式、失败文案全都不同（前者要登录令牌 + 分页参数，
 * 后者要 client 凭据 + OAuth2 令牌 + scope），合在一个类里会让两者的判据
 * 互相污染。这一点在台账第六十九轮与第七十轮各记过一次。
 *
 * ## 入参解析：缺参 400 的文案是**框架**给的，不是业务给的
 *
 * 实测（`:48098`）：
 *
 * ```
 * POST /system/oauth2/token                      → 400 请求参数 grant_type 不能为空
 *        ?grant_type=authorization_code          → 400 请求参数 client_id 不能为空
 *        ?grant_type=…&client_id=x               → (client 不存在) 1002020000
 * ```
 *
 * 也就是说 `grant_type` / `client_id` / `client_secret` / `token` / `username` /
 * `password` / `code` / `redirect_uri` / `response_type` / `auto_approve`
 * 这十个参数**都走框架的缺参校验**（`请求参数 <name> 不能为空`），业务层
 * 只看到已经填好的值。所以这里全部用 `legacySingleParameter()` 取，
 * 缺键就抛同一句文案 —— 与 `token-controller.ts` 的 `requiredIntOf` 同一个来源。
 *
 * ## 为什么 `authorize` 恒不重定向
 *
 * RFC 6749 的 `/authorize` 在成功时回 **302 + Location**，而 JVM 实测
 * （`:48098`，带齐参数 + `auto_approve=false`）回的是
 * `1002020003 不支持该授权类型` —— 它没有实现「回 redirect_uri」这条路，
 * 只做了参数校验与客户端校验。照抄它：这里也不重定向。
 */
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import {
  businessError,
  jsonResponse,
  legacySingleParameter,
  successEnvelope,
} from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { OAuth2ProtocolService } from '../service/protocol-service.ts'

/** `/system/oauth2`，与 Kotlin `OAuth2Controller` 的 `routeKey` 逐字一致。 */
const PROTOCOL_ROUTE_KEY = '/system/oauth2'

/** 接口库的分栏名。五条同属「OAuth2 协议」，与令牌管理那栏分开。 */
const PROTOCOL_DOC_TAG = 'OAuth2 协议'

/**
 * 一条端点的文档字段。
 *
 * 四条端点（`/authorize`、`/check-token`、`/token`、`/user/*`）**全部**标
 * `anonymous: true`，理由见文件头「匿名」那一节 —— 它们各自的凭据是 OAuth2
 * 自己的（client 凭据 / OAuth2 访问令牌），而不是本仓的登录 JWT。
 */
function docOf(summary: string): { readonly summary: string; readonly tags: string[] } {
  return { summary, tags: [PROTOCOL_DOC_TAG] }
}

/**
 * 匿名端点的文档字段：文档字段与 `anonymous` **合成同一个 `detail`**。
 *
 * 不能写成两个对象字面量（`{ detail: docOf(…), anonymous: true }`）：
 * Elysia 的 `detail` 是**单槽**，后者会整个替换前者，症状是「标了匿名却仍然
 * 401」而且没有任何报错。`system-auth` 的 `route.ts` 里记过同一条。
 */
function anonymousDocOf(summary: string): {
  readonly summary: string
  readonly tags: string[]
  readonly anonymous: true
} {
  return { ...docOf(summary), anonymous: true }
}

/**
 * 五条 OAuth2 协议路由。
 *
 * `@Single(ApiController)`：容器里一份，`routeAppsOf()` 在装配期一次取齐
 * （与 `TokenController` 同一条路径）。
 */
@Single(ApiController)
export class OAuth2ProtocolController extends ApiController {
  readonly routeKey = PROTOCOL_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(OAuth2ProtocolService) private readonly protocol: OAuth2ProtocolService) {
    super()
    // 在构造函数末尾赋值而不是字段初始化器：与 `TokenController` 同一条理由
    // （字段初始化器阶段 `this.protocol` 还是 `undefined`）。
    this.routeApp = this.defineRoutes()
  }

  private defineRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(this.routeKey, (app: AnyElysia) =>
      app
      .post('/authorize', ({ request }) => {
        const query = queryOf(request)
        // 四档次序按实测：`response_type` → `client_id` → `redirect_uri` → `auto_approve`。
        // 实测 `?response_type=bogus&client_id=x` 报的是 `redirect_uri`（不是 grant 非法），
        // 说明它在拿到三个必填参数**之前**不判 `response_type` 的取值。
        const responseType = requiredOf(query, 'response_type')
        const clientId = requiredOf(query, 'client_id')
        requiredOf(query, 'redirect_uri')
        const autoApprove = requiredOf(query, 'auto_approve')
        if (autoApprove !== 'true' && autoApprove !== 'false') {
          throw platformError('validation', '请求参数 auto_approve 必须是布尔值')
        }
        return this.authorize(clientId, responseType)
      }, {
        // `/authorize` **不是**匿名的：实测匿名 + 全参回 `401 未登录或令牌已失效`
        // （信封），而带登录令牌才走到 `1002020003`。它是「确认授权页」的后端 ——
        // 浏览器此时是登录态，`client_id` 只决定授权给谁。
        detail: docOf('确认 OAuth2 授权'),
      })
      .post('/check-token', ({ request }) => {
        const query = queryOf(request)
        const clientId = requiredOf(query, 'client_id')
        const clientSecret = requiredOf(query, 'client_secret')
        const token = requiredOf(query, 'token')
        return this.protocol.checkToken(clientId, clientSecret, token)
      }, { detail: anonymousDocOf('校验访问令牌') })
      .post('/token', ({ request }) => {
        const query = queryOf(request)
        // 三档必填全部**先判**（次序 `grant_type` → `client_id` → `client_secret`）：
        // 实测 `client_id=nope` 且不给 secret 回的是 `请求参数 client_secret 不能为空`，
        // 而不是 `OAuth2 客户端不存在` —— 缺参校验先于任何业务判定，且与 grant 无关
        // （`refresh_token` 也一样：`cid1` + 不给 secret 是缺参 400）。
        const grantType = requiredOf(query, 'grant_type')
        const clientId = requiredOf(query, 'client_id')
        const clientSecret = requiredOf(query, 'client_secret')
        return this.protocol.exchangeToken({
          grantType,
          clientId,
          clientSecret,
          scope: optionalOf(query, 'scope'),
          username: optionalOf(query, 'username'),
          password: optionalOf(query, 'password'),
          code: optionalOf(query, 'code'),
          refreshToken: optionalOf(query, 'refresh_token'),
          redirectUri: optionalOf(query, 'redirect_uri'),
        })
      }, { detail: anonymousDocOf('OAuth2 令牌交换') })
      /**
       * 这两条**没有** `userId` 必填参数：JVM 忽略它（实测四个取值回同一份响应），
       * 用户由**令牌的 `user_id`** 决定。把它写成必填会让「不给就 400」，
       * 而 JVM 上不给是正常的（第三方客户端拿 `access_token` 换 userinfo 是
       * 这条端点的唯一用法）。判据详见 `protocol-service.ts` 的 `userInfo`。
       */
      .get('/user/get', ({ request }) =>
        this.withToken(request, (row) => this.protocol.userInfo(row)),
      { detail: { ...anonymousDocOf('按 scope 取令牌所属用户'), rawResponse: true } })
      .put('/user/update', ({ request, rawBody }) =>
        // **先认令牌、再判 scope、最后读请求体**，三层次序全部实测钉过：
        //
        // | 令牌 | 请求体 | JVM |
        // | --- | --- | --- |
        // | 不带 / 登录 JWT / 过期 OAuth2 | 坏 JSON | **HTTP 401 空体** |
        // | 只有 `user.read` | 坏 JSON / 空体 | `403 缺少授权范围: user.write` |
        // | 有 `user.write`、用户不存在 | 坏 JSON | **400 请求体缺失…** |
        //
        // 三行合起来只有一个解：**认证（过滤器）→ scope → 请求体 → 用户存在性**。
        // 上一版把读体放在 scope 之前，于是「只有 `user.read` + 坏 JSON」从 403
        // 变成 400 —— 那会向一个**没有写权限**的调用方确认「这条端点收 JSON 体」。
        //
        // 读体走 `receiveJsonBody()` 而不是 `receiveObjectBody()`：后者是本仓
        // 运行期 CRUD 那条**宽容**通道（坏 JSON 说 `JSON 格式非法`、空体说
        // `请求必须是 JSON 对象`、且不看 `Content-Type`），而 JVM 上这一条是
        // Ktor 的严格通道 —— 四档（坏 JSON / 空体 / 无 Content-Type / 数组）
        // **同一句** `请求体缺失、格式错误或 Content-Type 不受支持`。
        // 实测 `PUT ... -H 'content-type:'`（不带）在 JVM 上是 400，用宽容通道
        // 会回 `true`。
        this.withToken(request, async (row) => {
          this.protocol.requireScope(row, 'user.write')
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          return this.protocol.updateUser(row, body)
        }),
      { detail: { ...anonymousDocOf('按 scope 改令牌所属用户'), rawResponse: true } }),
    )
  }

  /**
   * `/authorize` 的业务层：**只有两档**。
   *
   * 实测（`:48098`，带齐四个参数）：
   *
   * | `client_id` | 结果 |
   * | --- | --- |
   * | 不存在（`nope`） | `1002020000 OAuth2 客户端不存在` |
   * | `status=0`（`default`） | `1002020002 OAuth2 客户端已禁用` |
   * | `status=1`（`cid1`）+ `auto_approve=false` | `1002020003 不支持该授权类型` |
   * | `status=1` + `auto_approve=true` | 同上（`1002020003`） |
   *
   * 最后一列说明 JVM 的 `/authorize` **不签发 code**：它走到「授权类型」这一档就
   * 断了。`implicit` 与 `code` 两种 `response_type` 都是这个结果，所以这一档
   * 与 `response_type` 的取值无关 —— 判据是「客户端必须存在且启用」。
   */
  private async authorize(clientId: string, responseType: string): Promise<unknown> {
    await this.protocol.requireClient(clientId)
    // `responseType` 只影响文案里的诊断，不影响判据；保留形参是为了让
    // 「它确实是入参之一」在签名上可见（JVM 侧必填校验过它）。
    void responseType
    throw businessUnsupportedGrant()
  }

  /**
   * `/user/*` 的令牌解析：**OAuth2 令牌**，不是本仓的登录 JWT。
   *
   * 实测（`:48098`，两条端点各自）：
   *
   * | 传的令牌 | 结果 |
   * | --- | --- |
   * | 本仓登录 JWT（`/system/auth/login` 拿的） | **HTTP 401 空体** |
   * | 不带令牌 | HTTP 401 空体 |
   * | OAuth2 访问令牌（`/system/oauth2/token` 拿的） | 200；scope 不够时 `403 缺少授权范围: …` |
   *
   * 两种 401 形状不同（空体 vs 信封）说明第一条是**认证过滤器**拦的、
   * 第二条是业务层判的。所以这里先用登录令牌以外的通道取 OAuth2 行：
   * `Authorization` 里的值直接当 OAuth2 的 `access_token` 去查。
   */
  private async withToken(
    request: Request,
    run: (row: import('../model/protocol-model.ts').OAuth2AccessTokenRow) => Promise<unknown>,
  ): Promise<Response> {
    const raw = request.headers.get('authorization') ?? ''
    const token = raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw.trim()
    if (token.length === 0) {
      return unauthenticatedResponse()
    }
    const row = await this.protocol.tokenRowOf(token)
    if (row === null) {
      return unauthenticatedResponse()
    }
    /**
     * **过期也走这条 401 出口**（认证先于授权，更先于读体）。
     *
     * 实测（`:48098`，一枚 `expires_time='2020-01-01'` 的令牌）：
     *
     * | 请求 | JVM |
     * | --- | --- |
     * | `GET /user/get` + 过期令牌 | **401 空体**（不是 `403 缺少授权范围`） |
     * | 过期令牌 + 无 scope | 401 空体（不是 403 —— 过期先于 scope） |
     * | `PUT /user/update` + 过期令牌 + 坏 JSON | 401 空体（过期先于读体） |
     *
     * 三行说明它属于**过滤器**那一层：形状与「不带令牌」「带登录 JWT」完全相同，
     * 所以这里复用同一个 {@link unauthenticatedResponse()}，而不是给一句话。
     * 上一版漏了这条判据，过期令牌能一路读到用户资料 —— 那是「令牌永不过期」。
     *
     * 顺带实测过两格边界（不另加判据，但要记下来）：令牌行的 `client_id`
     * 指到**禁用**（`c`）或**不存在**（`ghostcli`）的客户端时，`/user/*` 仍然 200 ——
     * 这两条端点只看令牌行本身，不回头校验客户端状态。
     */
    if (await this.protocol.isTokenExpired(row)) {
      return unauthenticatedResponse()
    }
    // 成功与业务错误（`403 缺少授权范围` / `400 邮箱格式不正确`）都**回到信封**：
    // 这两条端点标了 `rawResponse`，所以本方法必须自己把成功响应包成信封。
    // 业务错误直接 `throw` —— 路由层的 `onError` 会打上「这是错误」的标记，
    // `defineRouteApp` 见到标记就不再走 rawResponse 那一支，于是照样是 200 信封。
    return jsonResponse(successEnvelope(await run(row)))
  }
}

/**
 * `/user/*` 认不出令牌时的响应：**裸 HTTP 401、空体、零长度**。
 *
 * ## 为什么不能走信封
 *
 * 本仓旧协议几乎全部把拒绝塞进 `200 + {code:401}`，但有**一处**例外 ——
 * OAuth2 的认证过滤器。实测（`:48098`，两条端点各自、四种令牌各一次）：
 *
 * ```
 * GET /system/oauth2/user/get  （不带令牌）        → HTTP 401, Content-Length: 0, WWW-Authenticate: Bearer
 * GET /system/oauth2/user/get  （带登录 JWT）      → 同上（逐字节相同）
 * GET /system/oauth2/user/get  （带过期 OAuth2 令牌）→ 同上
 * PUT /system/oauth2/user/update（不带令牌 + 坏 JSON）→ 同上（401 先于读体）
 * ```
 *
 * 四种输入一个形状，说明它是**过滤器**在进处理器之前拦的，没有经过任何
 * 「业务码 → 信封」的翻译层。所以这里必须给一个真 `Response`，而这两条路由
 * 标了 `rawResponse: true` 正是为了让 `Response` 原样出去。
 *
 * `content-length: 0` 显式写出来：与 `MethodNotAllowed` 那条同一条理由
 * （`legacy-app.ts` 的注释），进程内与真 `Bun.serve` 下才同源。
 *
 * `WWW-Authenticate: Bearer` 不能省：RFC 6750 §3 要求 401 带这个头，
 * 而实测 JVM 真的发了它。第三方客户端按它决定「要不要换个令牌再试」。
 */
function unauthenticatedResponse(): Response {
  return new Response(null, {
    status: 401,
    headers: { 'www-authenticate': 'Bearer', 'content-length': '0' },
  })
}

/** 把「/authorize 不支持任何 response_type」表达成业务码。 */
function businessUnsupportedGrant(): Error {
  // 与 `/token` 的 `1002020003` 同码同文案（实测两处一致）。
  return businessError(1002020003, '不支持该授权类型')
}

function queryOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/** 必填的委托参数：缺键 / 重复键都回框架的缺参文案（实测两档同句）。 */
function requiredOf(query: URLSearchParams, name: string): string {
  const raw = legacySingleParameter(query, name)
  if (raw === null || raw.trim().length === 0) {
    throw platformError('validation', `请求参数 ${name} 不能为空`)
  }
  return raw
}

/** 可选的委托参数：缺键回 `null`（不是空串 —— 两者在业务层语义不同）。 */
function optionalOf(query: URLSearchParams, name: string): string | null {
  return legacySingleParameter(query, name)
}
