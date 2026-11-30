import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  ApiController,
  type RouteApp,
  type RouteHttpContext,
} from '@zjarlin/platform-http/backend'
import { RuntimeCrud } from '../database-runtime.ts'
import { runtimeCrudRouteApp } from '../route.ts'

/**
 * `/runtime-crud/**`：由 `runtime_resource` 登记表驱动的六条端点。
 *
 * 没有静态实体、没有 Service 编排 —— 端点直接读描述符并落库，所以这里注入的
 * 就是 {@link RuntimeCrud} 本身。它现在是 `@Single()`，与业务插件通过
 * `ctx.system.runtime` 拿到的是**同一个实例**（见该类的构造注释）。
 */
@Single(ApiController)
export class RuntimeCrudController extends ApiController {
  readonly routeKey = '/runtime-crud'
  readonly routeApp: RouteApp<RouteHttpContext>

  constructor(@inject(RuntimeCrud) private readonly runtime: RuntimeCrud) {
    super()
    this.routeApp = this.defineRoutes()
  }

  private defineRoutes(): RouteApp<RouteHttpContext> {
    // **不在这里再写一遍六条路由**：`runtimeCrudRouteApp` 才是唯一的声明点
    // （它同时被用例直测、被 `./backend` 出口导出给外部装配方）。
    //
    // 这里曾经是那份实现的**第二份副本**（同一个 `defineRouteApp` 链、同一套
    // `resourceCodeOf` / `queryRecordOf` 私有方法），两份的差别只有 `this.` 前缀。
    // 它俩能一直保持一致纯属运气：加第七个端点时改了一处、忘了另一处，
    // 症状是「包内用例说六条、宿主运行时是七条」——而两边都绿。
    // 接口文档字段（`summary` / `tags`）落地时这条重复立刻变成缺陷：
    // 真正被挂上去的是 Controller 那一份，元数据写在 `route.ts` 里等于没写。
    return runtimeCrudRouteApp(this.runtime)
  }
}
