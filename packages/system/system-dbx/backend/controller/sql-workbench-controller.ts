import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type RouteApp } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { SqlWorkbenchService } from '../service/sql-workbench-service.ts'
import { sqlWorkbenchRouteApp } from '../route.ts'

/**
 * SQL 工作台的唯一协议入口。
 *
 * ## 形态与其它功能包一致
 *
 * `@Single(ApiController)` + `@inject` 服务 + 构造期建 `routeApp`。宿主组合根只需要
 * `root.di.get(SqlWorkbenchController).routeApp`，不必知道这个包有几个服务
 * （`backend-ts/scripts/bundle-controllers.ts` 扫 `package.json` 的 `./controllers`
 * 出口，副作用 import 就求值了这条 Controller）。
 *
 * ## 为什么只有一个 Controller
 *
 * 四条端点共一个 `routeKey`，且它们是同一个工作台的四步。拆成「读 Controller +
 * 写 Controller」会让 `routeKey` 变成两个前缀（`/system/dbx` 与
 * `/system/dbx/write` 之类），而前端要按「这条是读还是写」选前缀 —— 那是把
 * 服务端的语句分类**复制到客户端**，第一次漏判就是「写语句打到只读前缀」。
 *
 * ## `routeApp` 必须在构造函数里赋值
 *
 * 不能写成字段初始化器：TS 的求值顺序是 `super()` → 字段初始化器 → 参数属性赋值，
 * 初始化器阶段 `this.service` 还是 `undefined`（`ApiController` 的注释里有同一条）。
 */
@Single(ApiController)
export class SqlWorkbenchController extends ApiController {
  readonly routeKey = '/system/dbx'
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(SqlWorkbenchService) private readonly service: SqlWorkbenchService) {
    super()
    this.routeApp = sqlWorkbenchRouteApp(this.service)
  }
}
