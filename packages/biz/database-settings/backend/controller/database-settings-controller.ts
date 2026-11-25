import { optionalInject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type RouteApp, type RouteHttpContext } from '@zjarlin/platform-http/backend'
import type { ConnectionSettingsService } from '../connection-settings-service.ts'
import { DATABASE_SETTINGS_DEPENDENCIES } from '../dependencies.ts'
import { databaseConnectionRouteApp, type DatabaseConnectionRouteDependencies } from '../route.ts'

/**
 * `/system/database-connection`：当前连接、下次启动生效的连接、重启提示。
 *
 * ## 这个 Controller 是「可选 Controller」的样板
 *
 * 三条端点全都依赖**宿主专属**的服务：`ConnectionSettingsService` 要读覆盖文件
 * （`node:fs`），而 `accounts` 那道复核要查真库。于是它只在服务端入口存在 ——
 * 契约夹具**没有**这个服务（它不给覆盖文件，也不需要重启提示）。
 *
 * 处理方式是让 `routeApp` 为 `undefined`（不贡献路由），由 `routeAppsOf` 跳过：
 * 用 `@optionalInject` 收依赖，缺了就置空。**不要**改成「注册空路由」——
 * 空 `defineRouteApp` 会注册出一个真实前缀，把 `/system/database-connection/**`
 * 从 404 变成 405，匿名探测就能据此判断「这台机器有没有这个端点」。
 *
 * 而另一条路也走不通：如果这里用 `@inject`，缺绑定时 `BINDING_NOT_FOUND` 会让
 * `root.di.getAll(ApiController)` **整体抛出** —— 其余十六个 Controller 一条路由
 * 都挂不上，症状是「整站 404」，根因却是「这台机器没有数据库连接设置功能」。
 */
@Single(ApiController)
export class DatabaseSettingsController extends ApiController {
  readonly routeKey = '/system/database-connection'

  /**
   * 缺依赖时为 `undefined`，语义是「本 Controller 这次不贡献路由」。
   *
   * 必须是 `readonly` 且**在构造函数里**赋值：字段初始化器阶段 `this.dependencies`
   * 还是 `undefined`（TS 求值顺序 `super()` → 字段初始化器 → 参数属性赋值），
   * 那会让「服务其实在、却判成缺依赖」变成静默的 404 —— 比直接报错难查得多。
   */
  readonly routeApp: RouteApp<RouteHttpContext> | undefined

  constructor(
    @optionalInject(DATABASE_SETTINGS_DEPENDENCIES)
    private readonly dependencies: DatabaseConnectionDependencies | undefined,
  ) {
    super()
    this.routeApp = this.dependencies === undefined
      ? undefined
      : databaseConnectionRouteApp(this.dependencies)
  }
}

/**
 * 三条端点要的整组依赖。
 *
 * 收成一个对象而不是三个 token：它们**同生同死**（都由 `backend-ts/src/index.ts`
 * 在服务端入口一次性组装），拆开只会让「绑了两个、漏了第三个」成为可能，
 * 而那一条漏掉的会以「匿名 401 变成 500」的形式出现在线上。
 * 宿主用 `bindInstance(DATABASE_SETTINGS_DEPENDENCIES, { settings, ownerTenant, accounts })`
 * 一次绑完。
 */
export type DatabaseConnectionDependencies = DatabaseConnectionRouteDependencies

/**
 * 为什么不 `Pick<AuthRepository, 'findById'>`。
 *
 * 那会给本包加一条指向 `@zjarlin/system-auth` 的**真实** import 边 —— 而
 * `route.ts` 早就刻意避开了它：`accounts` 是结构类型（只要一个 `findById`），
 * 判据写在那边「本包不该为了一个 `findById` 而依赖 `system-auth`」。
 * 用 `AuthRepository` 让「谁能管理数据库连接」的判据跟着认证包的实现走，
 * 认证包加一个必需方法就会让这里编译不过 —— 而它与本功能毫无关系。
 *
 * 复用 `route.ts` 的导出类型还带来一条：`bindInstance` 传错形状在宿主侧
 * **编译期**就红，不必等到匿名探测发现「403 变成 500」。
 */
