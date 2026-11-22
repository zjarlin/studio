import {
  defineRouteApp,
  queryText,
  receiveObjectBody,
  requirePrincipalOf,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import type { AuthenticationServiceImpl } from './service.ts'

/** 三个 `routeKey`，与 Kotlin 各 Controller 的 `routeKey` 逐字一致。 */
const AUTH_ROUTE_KEY = '/system/auth'
const PROFILE_ROUTE_KEY = '/system/user/profile'
const CAPTCHA_ROUTE_KEY = '/system/captcha'

/**
 * `/system/auth` 的旧协议路由。
 *
 * ## 为什么这里终于是 `new Elysia()`（`defineRouteApp`）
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
 * `login` / `refresh-token` / `captcha/config` 用 `detail: { anonymous: true }`
 * 标出来，`defineRouteApp` 从 `app.routes[i].hooks.detail` 反查后写进
 * `RouteSpec.anonymous`（实测该槽原样保留），适配器据此走 `anonymous()`
 * 而不是 `authenticated()`。这不是「先判 HTTP 方法再判路径」那种两处真相 ——
 * 标注就在注册那一行。
 *
 * ## 请求体
 *
 * 三条通道必须分开（见 `platform-http` 的 `receiveObjectBody` 对照表）：
 * 认证与资料端点在 JVM 上走的是 `request.json()` 那一套，所以这里用
 * `receiveObjectBody`，**不是** `receiveJsonBody`（`receive<T>()` 的固定文案）
 * 也**不是** `receiveTextBody`（宽容那条）。
 */
export function authRouteApp(auth: AuthenticationServiceImpl): RouteApp {
  return defineRouteApp(AUTH_ROUTE_KEY, (app) =>
    app
      // 登录：`body.username` / `body.password` 原样交给 Service，由它做
      // 「非空 → 查用户 → 校验口令 → 禁用判定」四步。非法值在这里不预判，
      // 否则同一件事会有两套文案。
      .post(
        '/login',
        ({ rawBody }) => {
          const body = receiveObjectBody(rawBody)
          return auth.login(body.username, body.password)
        },
        // 匿名：登录页没有令牌，适配器不能对它要求主体。
        { detail: { anonymous: true } },
      )
      // 刷新令牌走**查询参数**而不是请求体（Kotlin `call.queryParameters`）。
      // 缺失时 Service 抛「刷新令牌不能为空」，所以这里 `?? ''` 而不是预判。
      .post(
        '/refresh-token',
        ({ query }) => auth.refresh(queryText(query, 'refreshToken')),
        { detail: { anonymous: true } },
      )
      // 注销：令牌从**已验签上下文**取，不接受客户端传。`accessToken` 为 null
      // 时 Service 直接返回 true —— 无令牌注销是幂等的，不是错误。
      .post('/logout', ({ context }) => auth.revoke(context.accessToken ?? null))
      // 权限信息：userId 只认上下文里的主体，不接受查询参数。
      .get('/get-permission-info', ({ context }) =>
        auth.permissionInfo(requirePrincipalOf(context).userId)),
  )
}

/**
 * `/system/user/profile` 的旧协议路由（个人中心三条）。
 *
 * 单独一个 `routeKey` 而不是塞进 `authRouteApp`：Kotlin 侧它们就是不同的
 * Controller（`AuthController` vs `UserProfileController`），前缀不同，
 * 适配器按最长前缀分发，混进一个 app 会让 `/system/user/**` 的其它模块
 * 全部落在这个 `routeKey` 之下。
 */
export function profileRouteApp(auth: AuthenticationServiceImpl): RouteApp {
  return defineRouteApp(PROFILE_ROUTE_KEY, (app) =>
    app
      .get('/get', ({ context }) => auth.profile(requirePrincipalOf(context).userId))
      .put('/update', ({ context, rawBody }) => auth.updateProfile(
        requirePrincipalOf(context).userId,
        receiveObjectBody(rawBody),
      ))
      .put('/update-password', ({ context, rawBody }) => auth.updatePassword(
        requirePrincipalOf(context).userId,
        // 三个参数逐个交给 Service：它要在**同一处**做「新旧相同 → 校验旧口令 →
        // 写新口令 → 撤销当前令牌」这一整串。在路由层拆开会让「旧口令错」与
        // 「新口令不合策略」的报错次序变得依赖参数求值顺序。
        ...passwordPair(receiveObjectBody(rawBody)),
        context.accessToken ?? null,
      )),
  )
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
export function captchaRouteApp(): RouteApp {
  return defineRouteApp(CAPTCHA_ROUTE_KEY, (app) =>
    app.get(
      '/config',
      () => ({ enabled: false, type: 'blockPuzzle' }),
      // 匿名：登录页在**没有令牌**时就要读它决定渲染哪种验证码。
      // 少了这个标注，适配器会按「受保护路由」走 `authenticated()`，
      // 于是匿名探测从 JVM 的 `200|0` 变成 `200|401`。
      { detail: { anonymous: true } },
    ))
}

/** `oldPassword` / `newPassword` 两列的取值，保持 Kotlin 的读取顺序。 */
function passwordPair(body: Readonly<Record<string, unknown>>): [unknown, unknown] {
  return [body.oldPassword, body.newPassword]
}
