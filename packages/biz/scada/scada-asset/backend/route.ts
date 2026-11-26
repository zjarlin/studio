/**
 * `/iot/scada-asset` 的旧协议路由（本轮：发布页**读侧**三条 + 运行态一条）。
 *
 * ## 为什么这里直接是 Elysia
 *
 * 四条端点用 `defineRouteApp` 表达，它内部就是 `new Elysia({ prefix })`
 * （`packages/common/infra/platform-http/backend/route-app.ts` 的 `ELYSIA_OPTIONS`），
 * 端点是 `app.get(...)` 链式注册的，`routes` 由 `app.routes` 反查 —— 不再有
 * 「手抄一张端点表」的可能。适配器（`system-api` 的 `LegacyHttpApplication`）
 * 只剩信封、错误翻译、鉴权次序与 404/405 判定。
 *
 * 形态与 `PostController` / `AreaController` 一致：`@Single(ApiController)` +
 * `@inject` 两个服务 + 构造期建 `routeApp`，宿主只写
 * `root.di.useService(ScadaAssetController).routeApp`。
 *
 * ## 端点表与 Kotlin `IotScadaAssetController` 的对应
 *
 * | Kotlin | 这里 | 本轮 |
 * | --- | --- | --- |
 * | `GET /pages/resolve` | `GET /pages/resolve` | 实现 |
 * | `GET /pages/{code}` | `GET /pages/:code` | 实现 |
 * | `GET /pages/{code}/history` | `GET /pages/:code/history` | 实现 |
 * | `POST /pages` | `POST /pages` | **reserved**（发布，写侧未迁） |
 * | `POST /pages/{code}/rollback` | `POST /pages/:code/rollback` | **reserved** |
 * | `GET /runtime` | `GET /runtime` | 实现 |
 * | `PUT /runtime` | `PUT /runtime` | **reserved**（配置提交，写侧未迁） |
 * | `GET/PUT/POST /symbols…`、`/state`、`/drawings`、`/bundle`、`/flows`、`/actions`、`/variable-table`、`/function-table`、`/changes`、`/history`、`/archived`、`/delete-resource`、`/restore-resource`、`/default-apis`、`/apis/{code}`、`/preview`、`/control-preview`、`/resource` | 同上 | **reserved** |
 *
 * reserved 的语义是「路由存在、处理器回 `NOT_HANDLED`」：适配器因此对匿名请求回
 * 401、对带令牌请求回 404 `请求地址不存在`（与迁移前一致）。**不能干脆不注册** ——
 * 那两条都会变成 404，外部就能靠 401/404 的差别把「哪些端点还没迁」读出来。
 *
 * ## 动态段为什么不读 Elysia 的 `params.code`
 *
 * 与 `system-runtime-crud/backend/route.ts` 顶部同一条理由（那里有一张实测表）：
 * bun 1.4.2 + elysia 下 `/x/a%2Fb` 的 `params.code` 是 `"a%2Fb"`（**没解码**），
 * 而 `/x/%E0%A4%A` 与 `/x/%zz` 是 `undefined`（解码失败被丢掉）。
 * 后两种在 JVM 上给的是 400 `页面标识以小写字母开头…`，`undefined` 会让它退化成
 * 「页面标识非法」以外的形状（甚至 500）。所以从转发请求的 URL 原文里取段、
 * 自己 `decodeURIComponent`，解不开就保留原文交给 service 的 `PAGE_CODE_PATTERN`
 * 判 400 —— 与 Ktor 的次序一致（路由先匹配、再在处理器里校验形状）。
 */
import {
  ApiController,
  defineRouteApp,
  requirePrincipalOf,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { HttpContext } from '@zjarlin/platform-http/shared'
import type { RouteSpec } from '@zjarlin/platform-http/backend'
import { ScadaPageService } from './page-service.ts'
import { ScadaRuntimeService } from './runtime-service.ts'

/** 与 Kotlin `IotScadaAssetController.routeKey` 逐字一致。 */
const ROUTE_KEY = '/iot/scada-asset'

/**
 * 页面标识在路径里的段下标（0 起，按 `/` 切）。
 *
 * 转发进来的路径是**去掉 `API_PREFIX` 之后**的（`platform-http` 的 `urlOf`），
 * 所以 `/iot/scada-asset/pages/<code>` 切出来是
 * `['', 'iot', 'scada-asset', 'pages', '<code>']` —— 标识在第 **4** 段。
 *
 * 写错下标不会报错：取到 `scada-asset` 之后 `PAGE_CODE_PATTERN` 恰好也过不了，
 * 于是每条请求都变成 400「页面标识非法」或落进 `notFound`，看起来像「路由没注册」。
 */
const PAGE_CODE_SEGMENT = 4

/**
 * 请求路径的某一段，已百分号解码；解不开保留原文。
 *
 * 段号是**去掉 routeKey 后**的（`/iot/scada-asset/pages/home_overview` → 段 2 是
 * `home_overview`）。用 `pathname` 而不是 Elysia 的 `params`（见文件头）。
 */
function segmentOf(request: Request, index: number): string {
  const segment = new URL(request.url).pathname.split('/')[index] ?? ''
  try {
    return decodeURIComponent(segment)
  } catch {
    // 解不开（`%ZZ` / 截断 UTF-8）交给 `PAGE_CODE_PATTERN` 判 400，
    // 与 Ktor「路由命中、处理器里报标识非法」同一个次序。
    return segment
  }
}

/**
 * 发布页读侧三条 + 写侧两条 reserved。
 *
 * `resolve` 必须注册在 `:code` **之前**：Elysia 按注册顺序匹配，`/pages/:code`
 * 在前会把 `GET /pages/resolve` 当成 `code = "resolve"` 吃掉，于是首页跳转
 * 拿到的是一个「页面 resolve 尚未发布」的 404，而不是解析结果。
 */
/**
 * `/iot/scada-asset` 的 Controller。
 *
 * 与 `PostController` / `AreaController` 同一个形态（`@Single(ApiController)` +
 * `@inject` 两个服务 + 构造期建 `routeApp`），所以宿主的组合根只需要
 * `root.di.useService(ScadaAssetController).routeApp`，不再
 * `new ScadaPageService(new ScadaPageRepository(options.db))`。
 *
 * 后者不只是「写法丑」：`options.db` 是 `platform-db` 的 TypeORM 连接，而两个仓库
 * 现在要的是 ts-grm 的 `Db`，类型上直接报
 *
 * ```
 * error TS2345: Argument of type 'DbConnection' is not assignable to parameter
 *   of type 'ScadaAssetDbConnection'. Property 'queries' is missing …
 * ```
 */
@Single(ApiController)
export class ScadaAssetController extends ApiController {
  /** 与 Kotlin `IotScadaAssetController.routeKey` 逐字一致。 */
  readonly routeKey = ROUTE_KEY

  /**
   * 已注册但未实现的端点。
   *
   * 从 `ApiController` 的抽象成员落实成字段：适配器会把它们并进路由表，匿名请求
   * 得到 401、带令牌得到 `NOT_HANDLED` → 404（见 {@link SCADA_PAGE_RESERVED}）。
   */
  override readonly reserved: readonly RouteSpec[] = SCADA_PAGE_RESERVED

  /**
   * 四条已实现端点的路由树。
   *
   * **必须在构造函数里赋值**：TS 的求值顺序是 `super()` → 字段初始化器 →
   * 参数属性赋值，字段初始化器阶段 `this.pages` / `this.runtime` 还是 `undefined`
   * （`studio/AGENTS.md` 的「Controller 写法」第 2 条）。
   */
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(ScadaPageService) private readonly pages: ScadaPageService,
    @inject(ScadaRuntimeService) private readonly runtime: ScadaRuntimeService,
  ) {
    super()
    this.routeApp = this.defineRoutes()
  }

  private defineRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(
      this.routeKey,
      (app) =>
        app
          .get('/pages/resolve', ({ request, context }) => {
            requirePrincipalOf(context)
            // 缺参在 JVM 上是**业务 400**（Kotlin 的 `?: orEmpty()` 之后由
            // `resolve` 的长度校验抛出），不是 Ktor 的 500。`orEmpty()` 的等价物
            // 就是 `?? ''`，空串再被判成「1 到 160 个字符」。
            return this.pages.resolve(context, searchParamOf(request, 'screen') ?? '')
          })
          .get('/pages/:code', ({ request, context }) => {
            requirePrincipalOf(context)
            return this.pages.read(context, segmentOf(request, PAGE_CODE_SEGMENT))
          })
          .get('/pages/:code/history', ({ request, context }) => {
            requirePrincipalOf(context)
            return this.pages.history(context, segmentOf(request, PAGE_CODE_SEGMENT))
          })
          // 运行态视图：画布登录后轮询这一条（实测首页 7 次）。
          // 只要求租户上下文、**不要求工程权限** —— 普通账号要能在画布上看到读数。
          .get('/runtime', ({ context }) => {
            requirePrincipalOf(context)
            return this.runtime.view(context)
          }),
      SCADA_PAGE_RESERVED,
    )
  }
}

/**
 * 查询参数，重复键取最后一个。
 *
 * `screen` 在 Kotlin 侧是 `call.queryParameters["screen"]`，Ktor 对重复键取
 * **第一个**；这里取第一个也是为了逐字对齐（`URLSearchParams.get()` 就是第一个）。
 */
function searchParamOf(request: Request, name: string): string | null {
  return new URL(request.url).searchParams.get(name)
}

/**
 * 已注册、未实现的端点。
 *
 * 这张表**手写**是必须的：`defineRouteApp` 从 `app.routes` 反查实现，反查不到
 * 没实现的东西。每一条都在 `tests/route.test.ts` 里有一条「带令牌 404、匿名 401」
 * 的断言 —— 没有断言的 reserved 会变成「声明了、既没实现也没报错」。
 *
 * 顺序照抄 `IotScadaAssetController.installEndpoints()`，方便与源码逐条对读。
 */
const SCADA_PAGE_RESERVED: readonly RouteSpec[] = [
  // 发布与回滚：写侧依赖 `ScadaAssetStore.readState()` 的聚合修订与
  // `lockAggregate`（`iot.scada:<tenant>`），以及 16 MiB 的体积上限。
  // 半搬会让「发布不可变」看起来已经实现。
  { method: 'POST', path: `${ROUTE_KEY}/pages` },
  { method: 'POST', path: `${ROUTE_KEY}/pages/:code/rollback` },
  // 图元库：读侧（`GET /symbols`）也需要 `readSymbols()` 的「同标识冲突」判定与
  // 全局唯一索引语义，属于资产库整体，与发布页读侧不是同一轮。
  { method: 'GET', path: `${ROUTE_KEY}/symbols` },
  { method: 'PUT', path: `${ROUTE_KEY}/symbols` },
  { method: 'POST', path: `${ROUTE_KEY}/symbols/delete` },
  { method: 'POST', path: `${ROUTE_KEY}/symbols/restore` },
  { method: 'GET', path: `${ROUTE_KEY}/symbols/archived` },
  { method: 'GET', path: `${ROUTE_KEY}/symbols/bundle` },
  { method: 'POST', path: `${ROUTE_KEY}/symbols/bundle` },
  { method: 'POST', path: `${ROUTE_KEY}/symbols/bundle/preview` },
  { method: 'GET', path: `${ROUTE_KEY}/symbols/changes` },
  { method: 'GET', path: `${ROUTE_KEY}/symbols/changes/:changeId` },
  // 资产库状态与保存。
  { method: 'GET', path: `${ROUTE_KEY}/state` },
  { method: 'PUT', path: `${ROUTE_KEY}/drawings` },
  { method: 'PUT', path: `${ROUTE_KEY}/resource` },
  { method: 'POST', path: `${ROUTE_KEY}/delete-resource` },
  { method: 'POST', path: `${ROUTE_KEY}/restore-resource` },
  { method: 'GET', path: `${ROUTE_KEY}/archived` },
  // 打包导出/导入。
  { method: 'GET', path: `${ROUTE_KEY}/bundle` },
  { method: 'POST', path: `${ROUTE_KEY}/bundle` },
  { method: 'POST', path: `${ROUTE_KEY}/bundle/preview` },
  // 预览与运行时动作。
  { method: 'POST', path: `${ROUTE_KEY}/preview` },
  { method: 'POST', path: `${ROUTE_KEY}/control-preview` },
  { method: 'POST', path: `${ROUTE_KEY}/actions` },
  // 接口资产。
  { method: 'GET', path: `${ROUTE_KEY}/apis/:code` },
  { method: 'POST', path: `${ROUTE_KEY}/default-apis` },
  // 点表（变量/函数）。
  { method: 'GET', path: `${ROUTE_KEY}/variable-table` },
  { method: 'PUT', path: `${ROUTE_KEY}/variable-table` },
  { method: 'POST', path: `${ROUTE_KEY}/variable-table` },
  { method: 'GET', path: `${ROUTE_KEY}/function-table` },
  { method: 'PUT', path: `${ROUTE_KEY}/function-table` },
  { method: 'POST', path: `${ROUTE_KEY}/function-table` },
  // 变更历史与版本。
  { method: 'GET', path: `${ROUTE_KEY}/changes` },
  { method: 'GET', path: `${ROUTE_KEY}/changes/:changeId` },
  // 运行时配置与采样历史（`GET /runtime` 已实现，见上面；
  // `PUT /runtime` 是写侧配置提交，依赖 `lockAggregate` 与乐观锁，本轮未迁）。
  { method: 'PUT', path: `${ROUTE_KEY}/runtime` },
  { method: 'GET', path: `${ROUTE_KEY}/history` },
  // 流程。
  { method: 'GET', path: `${ROUTE_KEY}/flows` },
  { method: 'GET', path: `${ROUTE_KEY}/flows/:code` },
  { method: 'POST', path: `${ROUTE_KEY}/flows/:code/run` },
]
