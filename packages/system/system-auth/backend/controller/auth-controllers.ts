import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { ApiController, type AnyElysia } from '@zjarlin/platform-http/backend'
import { RegistrationProvider } from '../ports.ts'
import { AuthenticationServiceImpl } from '../service.ts'
import { AuthSmsService } from '../service/auth-sms.ts'
import { authHttpPlugin, captchaHttpPlugin, profileHttpPlugin } from '../route.ts'

/**
 * 认证、个人中心与验证码配置的三个 Controller。
 *
 * ## `routeKey` 必须与 `route.ts` 里工厂的 `createRoutePlugin` 基址逐字一致
 *
 * 适配器按 `routeKey` 做最长前缀**先分流、再**问各模块。两处不一致时不会报错，
 * 而是「这条请求从不进这个模块」—— `moduleDispatch` 的 `filter` 用的是
 * `controller.routeKey`，而路由表里的路径来自 `createRoutePlugin` 的 prefix。
 * 于是 `routeKey` 写错一个字符，表现是那几条端点全 404，路由表里却「明明有」。
 *
 * 三处都写作字面量（不互相引用）是刻意的：`route.ts` 的常量是 `const` 且不导出，
 * 导出去只会诱惑别人直接改它而不改这里。两份字面量由本包的
 * `tests/controllers.test.ts` 逐条比对 `routeApp.routes` 的路径前缀来守 ——
 * 那比「让人记得改两处」可靠。
 */

@Single(ApiController)
export class AuthController extends ApiController {
  /** `/system/auth`：登录、刷新、注销、权限信息，以及短信三条。 */
  readonly routeKey = '/system/auth'
  readonly routeApp: AnyElysia

  /**
   * 两个服务：口令侧 {@link AuthenticationServiceImpl}、短信侧 {@link AuthSmsService}。
   *
   * 它们**不是**可合并的：令牌签发（密钥、撤销表）在口令侧，短信侧只借用它的
   * `issueFor()`；而三条短信端点的判据（频率、每日上限、核销）在短信侧。
   * 合并任意一半都会让「短信登录的令牌跟注销后的状态不一致」或「验证码判据
   * 与登录判据缠在一起」。
   *
   * 两条注入都必须**显式** `@inject`（本仓四条 DI 硬约束之一）：Cordis 的注解
   * provider 扫描靠装饰器元数据，漏写时症状不是编译错，而是 `getAll` 抛出、
   * 整个站点的 Controller 一起消失（全站 404）。
   *
   * 注册实现是**可选**端口，因此在构造期用 `resolveService` 现取，不用 `@inject`：
   * `@inject(RegistrationProvider)` 缺绑定时会让整站路由一起消失，而 Kotlin 的语义
   * 是「没有 provider 就不挂这条路由」；`@optionalInject` 又会把 `undefined` 钉死在
   * eager 单例里。`resolveService` 在调用期读全局解析器，未装配返回 `undefined`。
   */
  constructor(
    @inject(AuthenticationServiceImpl) private readonly auth: AuthenticationServiceImpl,
    @inject(AuthSmsService) private readonly sms: AuthSmsService,
  ) {
    super()
    this.routeApp = authHttpPlugin(this.auth, this.sms, getServiceOptional(RegistrationProvider))
  }
}

/**
 * `/system/user/profile`（个人中心三条）。
 *
 * 与 {@link AuthController} 分开而不是合进一个 app：Kotlin 侧它们就是不同的
 * Controller（`AuthController` vs `UserProfileController`）。合成一个会让
 * `/system/user/**` 下的其它模块全部落在这一个 `routeKey` 之下 ——
 * 适配器按最长前缀分流，那等于给「个人中心的 app」加了一个过宽的前缀。
 */
@Single(ApiController)
export class ProfileController extends ApiController {
  readonly routeKey = '/system/user/profile'
  readonly routeApp: AnyElysia

  constructor(@inject(AuthenticationServiceImpl) private readonly auth: AuthenticationServiceImpl) {
    super()
    this.routeApp = profileHttpPlugin(this.auth)
  }
}

/**
 * `/system/captcha`：**只有 `config` 一条**。
 *
 * 这个 Controller 没有服务依赖 —— `captchaElysia 插件()` 不收参数，端点返回的是
 * 一行静态配置。它存在的理由不是「要注入什么」，而是「不写它这条路由就没人挂」：
 * 自动装载的判据是 `getAll(ApiController)`，没有类就没有路由。迁移前它靠宿主
 * `modules: [captchaElysia 插件()]` 一行，那正是「加一个包要改装配文件」的形态。
 *
 * **不要**给它补 `reserved` 去覆盖 `get` / `check`：那两个端点在 JVM 上
 * 根本不存在（四种方法全 404 信封，实测见 `route.ts` 的 `captchaElysia 插件` 注释），
 * 补进路由表会让任一方法变成 405，与 JVM 分叉。
 */
@Single(ApiController)
export class CaptchaController extends ApiController {
  readonly routeKey = '/system/captcha'
  readonly routeApp: AnyElysia

  constructor() {
    super()
    this.routeApp = captchaHttpPlugin()
  }
}
