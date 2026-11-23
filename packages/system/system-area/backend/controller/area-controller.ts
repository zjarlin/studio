import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  queryFirst,
  queryText,
  receiveJsonBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
// Controller 只依赖**服务**：不碰库、不碰 SQL、不碰实体。
//
// token 是 `AreaService`（类自身，与 Koin `@Single` 默认行为一致），但声明类型写成
// 契约 `AreaApi` —— 两者只在「谁来注入」这件事上有区别：容器给的是真实实现，
// 用例给的是 stub。少了这层设计，路由层测试就得 `as unknown as AreaService`
// 才能绕开类的私有字段，那正是「用断言掩盖设计缺陷」。
import { AreaService, type AreaApi } from '../service/area-service.ts'

/**
 * `GET /system/area/get-by-ip` 的请求参数名。
 *
 * 名字叫 `ip`，实际是地区编号：Kotlin `val ip: Long by call.queryParameters`
 * 之后直接 `findById(Area, ip)`。保留这个参数名是为了不改前端契约
 * （`system-api/system/area` 的 `getAreaByIp`），不是因为这里真的解析 IP。
 */
const IP_PARAMETER = 'ip'

/**
 * `/system/area` 的旧协议路由。
 *
 * 端点集合与 Kotlin `AreaController.installAreaEndpoints` 一一对应，**少一个不加**：
 * 前端 `system-api/system/area` 只用了 `tree` 与 `get-by-ip`，另外三个
 * （`breadcrumb` / `change-parent` / `move`）是同一 Controller 上已有的能力，
 * 迁移要整只 Controller 一起搬，否则「迁了一半」比不迁更难判断。
 *
 * ## 为什么是 `new Elysia()`
 *
 * 路由、方法匹配、请求体解析都由 Elysia 负责，**不再手写 `if (method === … && path === …)`
 * 与手抄的路由表**：
 *
 * - `routes` 由 `defineRouteApp` 从 `app.routes` 反查，于是不存在「声明了没实现」
 *   或「实现了忘了声明」这一整类缺陷 —— 旧设计里这张表只能靠用例守；
 * - 路径常量只在 `app.get("/tree", …)` 写一次，不再出现「声明表写
 *   `/system/area/tree`、分支里又拼一遍」的双份真相。
 *
 * 旧协议的**响应形状**（信封、404/405 的区别、错误翻译）一件都没搬进来：
 * 那部分归 `system-api` 的适配器。本文件只表达「这只 Controller 有哪些端点、
 * 每个端点做什么」。
 *
 * ## 与 Kotlin 的对应关系
 *
 * | Kotlin `AreaController.kt` | 这里 |
 * | --- | --- |
 * | `@Single class AreaController(private val sqlClient: KSqlClient) : Controller` | `@Single(ApiController) class AreaController extends ApiController` |
 * | `override val routeKey: String = "/system/area"` | `readonly routeKey = AREA_ROUTE_KEY` |
 * | `override fun install(route: Route)` + `route.installAreaEndpoints(sqlClient)` | `readonly routeApp = defineRouteApp(...)` |
 * | 构造参数由 Koin 注入 `KSqlClient` | 构造参数由容器注入 `AreaService`（`@inject`） |
 *
 * 唯一的形态差异：Kotlin 的 Controller 主动往 Ktor `Route` 上装端点，这里的
 * Controller 产出 `RouteApp` 交给平台适配器。端点表仍由实现反查
 * （`app.routes`），所以「声明了没实现」结构上不存在。
 */
@Single(ApiController)
export class AreaController extends ApiController {
  /** `/system/area`，与 Kotlin `AreaController.routeKey` 逐字一致。 */
  readonly routeKey = AREA_ROUTE_KEY

  /**
   * 五个端点的路由树。
   *
   * **必须在构造函数里赋值**：TS 的求值顺序是 `super()` → 字段初始化器 →
   * 参数属性赋值，字段初始化器阶段 `this.area` 还是 `undefined`
   * （`studio/AGENTS.md` 的「Controller 写法」第 2 条）。
   */
  readonly routeApp: RouteApp

  constructor(@inject(AreaService) private readonly area: AreaApi) {
    super()
    this.routeApp = this.defineRoutes()
  }

  private defineRoutes(): RouteApp {
    return defineRouteApp(AREA_ROUTE_KEY, (app: AnyElysia) =>
      app
        // 182 逐个方法探过：五个端点各自只认一个方法；`create` / `page` /
        // `simple-list` 这类没挂的路径连静态前缀都不存在 → 404。
        .get('/tree', ({ query }) => this.area.tree(queryFirst(query, 'keyword')))
        .get('/get-by-ip', ({ query }) => this.area.nameByIp(queryText(query, IP_PARAMETER)))
        .get('/breadcrumb', ({ query }) => this.area.breadcrumb(queryText(query, 'nodeId')))
        // 两个 `call.receive<T>()` 端点：**不用** Elysia 的 `body`（它恒为 undefined，
        // 见 `forwardedRequest` 的说明），改用 `rawBody` + `receiveJsonBody`。
        //
        // 为什么非要原字节：`receive<T>()` 的判据里有「Content-Type 必须正好是
        // `application/json`」（`text/plain` + 合法 JSON 也 400）。Elysia 在
        // `text/plain` 下会给出**字符串**，看起来「拿到了体」，那条 400 就静默变成 200。
        .put('/change-parent', ({ rawBody, request }) => {
          const input = receiveJsonBody(rawBody, request.headers.get('content-type'))
          return this.area.changeParent({
            nodeId: requiredText(input, 'nodeId'),
            parentId: optionalText(input, 'parentId'),
          })
        })
        .put('/move', ({ rawBody, request }) => {
          const input = receiveJsonBody(rawBody, request.headers.get('content-type'))
          return this.area.move({
            sourceId: requiredText(input, 'sourceId'),
            targetId: requiredText(input, 'targetId'),
            dropType: requiredText(input, 'dropType'),
          })
        }),
    )
  }
}

/** `/system/area`，与 Kotlin `AreaController.routeKey` 一致。 */
const AREA_ROUTE_KEY = '/system/area'

/**
 * 编号字段按字符串读。
 *
 * 这一层只判**取值形状**，不判请求体形状 —— 后者由 `receiveJsonBody` 在更早一步
 * 做掉了（文案也不同：那边是 `请求体缺失、格式错误或 Content-Type 不受支持`，
 * 这边是 `请求参数 nodeId 不能为空`）。
 *
 * 前端 Avue / `el-table-v2` 会把它当 number 提交，而雪花与外键在协议里是字符串；
 * 两种形状都要接住，但**不能**用 `String(value)` 兜底任意对象 —— 那样
 * `{"nodeId": {"$gt": 0}}` 会变成 `"[object Object]"` 再被当成编号。
 */
function requiredText(body: Readonly<Record<string, unknown>>, field: string): string {
  const value = textOf(body[field])
  if (value === null) {
    throw platformError('validation', `请求参数 ${field} 不能为空`)
  }
  return value
}

function optionalText(body: Readonly<Record<string, unknown>>, field: string): string | null {
  return textOf(body[field])
}

/** 数字与字符串都是合法编号形状；其余（对象、数组、布尔、null）一律 `null`。 */
function textOf(value: unknown): string | null {
  if (typeof value === 'string') return value.length === 0 ? null : value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}
