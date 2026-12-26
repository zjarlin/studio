import { clientIpOf, createRoutePlugin, defineRuntimeRoutes, queryText, receiveJsonBody, requireCurrentPrincipal, type AnyElysia } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import type { AuthenticationServiceImpl } from './service.ts'
import type { AuthSmsApi, RegistrationApi } from './types.ts'

/** 三个 `routeKey`，与 Kotlin 各 Controller 的 `routeKey` 逐字一致。 */
const AUTH_ROUTE_KEY = '/system/auth'
const PROFILE_ROUTE_KEY = '/system/user/profile'
const CAPTCHA_ROUTE_KEY = '/system/captcha'

/**
 * 三条 `routeKey` 在接口库里的分栏名（OpenAPI `tags`）。
 *
 * 三处**共用同一个词**：`/system/auth`、`/system/user/profile`、`/system/captcha/config`
 * 全是「登录这一件事」的不同阶段（登录前读验证码配置、登录、刷新、登出、
 * 忘记密码、登录后改自己的资料）。按前缀分成「认证 / 个人中心 / 验证码」三栏
 * 会让「我要改密码」的人在两处找 —— 而且 `/system/user/profile` 这个前缀
 * 属于认证包，不是 `system-user` 包的 `/system/user` 那一族。
 */
const DOC_TAG = '认证'

/**
 * 一条端点的文档字段（`summary` + `tags`）。
 *
 * ## 为什么这里不用 `crudDetailOf`
 *
 * 那九句动作词表是给标准 CRUD 表的（「新建 / 分页查询 / 导出…」）。认证这十一条
 * 一条 CRUD 都没有：`POST /login` 是换令牌、`PUT /update-password` 是改口令并撤销
 * 当前令牌。硬套只会得到「新建登录」这种标题。
 *
 * ## 为什么必须是「合并」而不是第二个 `detail`
 *
 * 十一条里有六条是**匿名**的，而匿名标注也写在 `detail.anonymous` 上 ——
 * Elysia 的 `detail` 是**单槽**，同一行写两个对象字面量时后者整个替换前者，
 * 「`anonymous` 还在、只是没生效」这种缺陷在类型上是合法的、在用例里只表现为
 * 匿名探测从 `200|0` 变成 `200|401`。所以下面每一条都用对象展开把文档字段
 * 与 `anonymous` 合成**一个** `detail`。
 */
function authDetailOf(summary: string): LegacyRouteDetail {
  return { summary, tags: [DOC_TAG] }
}

/** 匿名端点的文档字段：文档字段与 `anonymous` 合成同一个 `detail`。 */
function anonymousDetailOf(summary: string): LegacyRouteDetail & { readonly anonymous: true } {
  return { ...authDetailOf(summary), anonymous: true }
}

/**
 * `/system/auth` 的旧协议路由。
 *
 * ## 为什么这里终于是 `new Elysia()`（`createRoutePlugin`）
 *
 * 迁移前这四条端点写在 `system-api/backend/legacy-app.ts` 的 `builtinRequest` 里，
 * 是一串 `if (request.method === 'POST' && path === '/system/auth/login')`。那是
 * **协议适配器**在做业务路由：
 *
 * - 端点表（`BUILTIN_ROUTES`）与分支是两份手写代码，只能靠一条用例守同步；
 * - 每加一个认证端点都要改适配器 —— 与「一个功能一个包」直接冲突；
 * - 404/405 的判定散在适配器的 `matchRoute` 里，功能包无从表达「这个路径存在、
 *   只是方法不对」。
 *
 * 现在端点表由 `app.routes` 反查，适配器只做信封与分发。认证仍然是
 * **适配器级**能力（它在 `system-auth` 包里，而不是 `backend-ts` 宿主里），
 * 但路由形状与其它功能包一致。
 *
 * ## 匿名访问
 *
 * 六条（`login` / `refresh-token` / 三条短信 / `captcha/config`）用
 * `detail.anonymous = true` 标出来，`createRoutePlugin` 从 `app.routes[i].hooks.detail`
 * 反查后写进 `RouteSpec.anonymous`（实测该槽原样保留），适配器据此走 `anonymous()`
 * 而不是 `authenticated()`。这不是「先判 HTTP 方法再判路径」那种两处真相 ——
 * 标注就在注册那一行。
 *
 * 同一个 `detail` 槽还装着接口文档字段（`summary` / `tags`，见 {@link anonymousDetailOf}）：
 * Elysia 的 `detail` 是**单槽**，匿名标注与文档字段必须在**同一份对象**里合并 ——
 * 拆成两处写会让后者整个替换前者，症状是「标了匿名却仍然 401」。
 *
 * ## 请求体：十一条**全部**走严格通道
 *
 * 修前这里把 `login` / `profile/*` 接在 `receiveObjectBody`（旧宿主
 * `jsonObjectBody()`）上，注释还写着「三条短信端点与它们不同」。实测（`:48099`，
 * `authch.py`：5 种 `Content-Type` × 7 种体 × 3 条端点）**整个方向是反的** ——
 *
 * | 端点 | JVM 侧 | 判据 |
 * | --- | --- | --- |
 * | `login` / `profile/update` / `profile/update-password` | `call.receive<…>()` | `receiveJsonBody` |
 * | `send-sms-code` / `sms-login` / `reset-password` | `call.receive<…Command>()` | `receiveJsonBody` |
 *
 * 十二条端点走**同一条**通道。判据是 `request.json()` 与 `call.receive<T>()` 的分界
 * 不在「哪个 Controller」，而在**那一行 Kotlin 读请求体时调了哪个函数**：
 * `receive<T>()` 会先看 `Content-Type`（必须是 `application/json`，参数段与大小写
 * 容忍，`+json` 后缀**不**容忍），再解析；任何一步失败都回 `PlatformWeb.kt` 的
 * 那一句固定文案。
 *
 * 修前的分叉是双向的：同一份 `text/plain` + `{"username":"a","password":"b"}` 打到
 * `login`，JVM 回 `400 请求体缺失…`、TS 回 `400 登录账号不能为空`（把「请求体通道
 * 不对」说成了「你没填账号」）；反过来空体在 `runtime-crud` 上 JVM 是
 * `400 请求必须是 JSON 对象`、`receiveObjectBody` 修前给的是 `JSON 格式非法`。
 * 两句话都有各自正确的落点，只是**落在这两组端点上时正好相反**。
 *
 * ## 客户端地址
 *
 * 三条短信端点要写 `create_ip` / `used_ip`，取自 `clientIpOf(request)`
 * —— 监听器给的**套接字对端**，经适配器挂到转发请求的符号上（handler 的入参里
 * **没有** `clientIp` 字段：`createRoutePlugin` 的 `derive` 只暴露
 * `context` / `rawBody` / `rawBytes`，地址是 `Request` 上的符号）。取不到时传空串而不是跳过：`system_sms_code.create_ip`
 * 是 NOT NULL，为了少一个 IP 把「发一条验证码」变成 500 不划算 —— 详见
 * `service/auth-sms.ts` 的类注释。
 */
export function authHttpPlugin(
  auth: AuthenticationServiceImpl,
  sms: AuthSmsApi,
  /**
   * 注册能力的可选端口。
   *
   * 缺席时不注册 `/register` —— 与 Kotlin `registrationProviders.singleOrNull()
   * ?: return` 逐字同义。**不能**先注册一条永远 404 的路：`createRoutePlugin` 里
   * 存在路径会让其它方法变成 405，而 JVM 上那条路径根本不存在（四方法全 404）。
   */
  registration?: RegistrationApi,
): AnyElysia {
  return createRoutePlugin(AUTH_ROUTE_KEY, (app) => {
    const routes = defineRuntimeRoutes(app)
      // 登录：`body.username` / `body.password` 原样交给 Service，由它做
      // 「非空 → 查用户 → 校验口令 → 禁用判定」四步。非法值在这里不预判，
      // 否则同一件事会有两套文案。
      .post(
        '/login',
        ({ rawBody, request }) => {
          const body = jsonBody(rawBody, request)
          return auth.login(body.username, body.password)
        },
        // 匿名：登录页没有令牌，适配器不能对它要求主体。
        anonymousDetailOf('账号密码登录'),
      )
      // 刷新令牌走**查询参数**而不是请求体（Kotlin `call.queryParameters`）。
      // 缺失时 Service 抛「刷新令牌不能为空」，所以这里 `?? ''` 而不是预判。
      .post(
        '/refresh-token',
        ({ query }) => auth.refresh(queryText(query, 'refreshToken')),
        anonymousDetailOf('刷新访问令牌'),
      )
      // 注销：令牌从**已验签上下文**取，不接受客户端传。`accessToken` 为 null
      // 时 Service 直接返回 true —— 无令牌注销是幂等的，不是错误。
      .post(
        '/logout',
        ({ context }) => auth.revoke((context as HttpContext).accessToken ?? null),
        authDetailOf('登出并撤销令牌'),
      )
      // 权限信息：userId 只认上下文里的主体，不接受查询参数。
      .get(
        '/get-permission-info',
        () => auth.permissionInfo(requireCurrentPrincipal().userId),
        authDetailOf('读取当前用户权限信息'),
      )
      // 以下三条是**短信认证**：Kotlin 侧与上面四条同属一个 `AuthController`
      // （`installAuthEndpoints` 里挨着注册），所以留在同一个 app、同一个 `routeKey`。
      // 服务不同（`AuthSmsServiceImpl`），但路由归属不分家 —— 拆成第二个 Controller
      // 会让「`/system/auth` 下有几条端点」这件事又变成两处真相。
      //
      // `.post('/send-sms-code')`：`mobile` / `scene` **原样**交给服务，路由层不判空、
      // 不判格式。判据顺序是可见行为（`p1.py`：先「手机号不能为空」再「格式不正确」
      // 再「不支持的短信发送场景」），在路由层预判会让次序取决于参数求值顺序。
      .post(
        '/send-sms-code',
        ({ rawBody, request }) => {
          const body = jsonBody(rawBody, request)
          return sms.sendCode(body.mobile, body.scene, clientIpOf(request) ?? '')
        },
        // 匿名：登录页在**没有令牌**时就要发码（注册场景 22 更是「还没有这个用户」）。
        anonymousDetailOf('发送短信验证码'),
      )
      .post(
        '/sms-login',
        ({ rawBody, request }) => {
          const body = jsonBody(rawBody, request)
          return sms.login(body.mobile, body.code, clientIpOf(request) ?? '')
        },
        anonymousDetailOf('短信验证码登录'),
      )
      .post(
        '/reset-password',
        ({ rawBody, request }) => {
          const body = jsonBody(rawBody, request)
          return sms.resetPassword(
            body.mobile,
            body.code,
            body.password,
            clientIpOf(request) ?? '',
          )
        },
        // 匿名：忘记密码时用户手上没有令牌 —— 这条端点的**全部**凭据是短信验证码。
        anonymousDetailOf('按短信验证码重置密码'),
      )

    if (registration === undefined) {
      return app
    }
    // 注册入口与其它认证端点同 key、也匿名（还没登录的人就是来注册的）。
    // 四个字段原样交给注册服务，判据与文案全部在用户包 —— 路由层预判会让
    // 「字段缺失」与「类型不对」拆成两套错误，而 JVM 只有一套。
    routes.post(
      '/register',
      ({ rawBody, request }) => {
        const body = jsonBody(rawBody, request)
        return auth.register(registration, body)
      },
      anonymousDetailOf('用户注册'),
    )
    return app
  })
}

/**
 * 本文件**十二条端点共用**的请求体判据：`call.receive<T>()` 那一套。
 *
 * 单独一个函数而不是逐条 `receiveJsonBody(rawBody, …)`：解析要拿 `Content-Type`，
 * 而它是**头部**而不是 `rawBody` 的一部分 —— 调用点各拼一遍，漏一个就会让那条端点
 * 在缺头时从 400 变成 200。十一条全走同一条通道，所以名字里不再带 `sms`：
 * 那个名字会让下一个人以为「短信与其它端点不同」。
 */
function jsonBody(
  rawBody: string,
  request: Request,
): Readonly<Record<string, unknown>> {
  return receiveJsonBody(rawBody, request.headers.get('content-type'))
}

/**
 * `/system/user/profile` 的旧协议路由（个人中心三条）。
 *
 * 单独一个 `routeKey` 而不是塞进 `authHttpPlugin`：Kotlin 侧它们就是不同的
 * Controller（`AuthController` vs `UserProfileController`），前缀不同，
 * 适配器按最长前缀分发，混进一个 app 会让 `/system/user/**` 的其它模块
 * 全部落在这个 `routeKey` 之下。
 */
export function profileHttpPlugin(auth: AuthenticationServiceImpl): AnyElysia {
  return createRoutePlugin(PROFILE_ROUTE_KEY, (app) => {
    defineRuntimeRoutes(app)
      .get(
        '/get',
        () => auth.profile(requireCurrentPrincipal().userId),
        authDetailOf('读取个人资料'),
      )
      .put(
        '/update',
        ({ rawBody, request }) => auth.updateProfile(
          requireCurrentPrincipal().userId,
          jsonBody(rawBody, request),
        ),
        authDetailOf('修改个人资料'),
      )
      .put(
        '/update-password',
        ({ context, rawBody, request }) => auth.updatePassword(
          requireCurrentPrincipal().userId,
          // 三个参数逐个交给 Service：它要在**同一处**做「新旧相同 → 校验旧口令 →
          // 写新口令 → 撤销当前令牌」这一整串。在路由层拆开会让「旧口令错」与
          // 「新口令不合策略」的报错次序变得依赖参数求值顺序。
          ...passwordPair(jsonBody(rawBody, request)),
          (context as HttpContext).accessToken ?? null,
        ),
        authDetailOf('修改个人密码'),
      )
    return app
  })
}

/**
 * `/system/captcha/config` 的旧协议路由。
 *
 * **只注册这一条。** Kotlin 的 `captcha` 模块只有 `config` 一个端点有 TS 实现，
 * 而 `get` / `check` 在 JVM 上**也根本不存在** —— 不是「存在但未迁」。
 * 实测（`tests/contracts/anonymous-matrix.test.ts` 的 JVM 快照）：
 *
 * ```
 * "/system/captcha/get":   "404|404 404|404 404|404 404|404"
 * "/system/captcha/check": "404|404 404|404 404|404 404|404"
 * ```
 *
 * 四种方法**全部** 404 信封 —— 如果它们真的注册过（哪怕是空实现），
 * `GET /system/captcha/get` 会是 200/401 而 `PUT` 会是 405 空体。全 404 只可能
 * 来自「这条路径没有叶子」。所以这里**不能**用 `reserved` 把它们补进路由表：
 * 那会让任一方法都变成 405（路径存在、方法不对），与 JVM 分叉。
 *
 * 这条约束对「未迁移」与「JVM 上不存在」是**两种**情况：
 * 前者用 `reserved`（端点确实存在，只是没实现），后者一个字都不写。
 */
export function captchaHttpPlugin(): AnyElysia {
  return createRoutePlugin(CAPTCHA_ROUTE_KEY, (app) => {
    defineRuntimeRoutes(app)
      .get(
        '/config',
        () => ({ enabled: false, type: 'blockPuzzle' }),
        // 匿名：登录页在**没有令牌**时就要读它决定渲染哪种验证码。
        // 少了这个标注，适配器会按「受保护路由」走 `authenticated()`，
        // 于是匿名探测从 JVM 的 `200|0` 变成 `200|401`。
        anonymousDetailOf('读取验证码配置'),
      )
    return app
  })
}

/** `oldPassword` / `newPassword` 两列的取值，保持 Kotlin 的读取顺序。 */
function passwordPair(body: Readonly<Record<string, unknown>>): [unknown, unknown] {
  return [body.oldPassword, body.newPassword]
}
