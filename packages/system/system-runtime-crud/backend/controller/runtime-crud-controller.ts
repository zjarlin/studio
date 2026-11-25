import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type RouteApp, type RouteHttpContext } from '@zjarlin/platform-http/backend'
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
    this.routeApp = runtimeCrudRouteApp(this.runtime)
  }
}
