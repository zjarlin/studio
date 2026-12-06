import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type RouteApp } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http/shared'
import { TunnelService } from '../service/tunnel-service.ts'
import { tunnelRouteApp } from '../route.ts'

/**
 * 隧道门户的唯一协议入口。
 *
 * `routeApp` 在构造函数里赋值（不能写成字段初始化器：`super()` → 初始化器 →
 * 参数属性，初始化器阶段 `this.service` 还是 `undefined`）。
 */
@Single(ApiController)
export class TunnelController extends ApiController {
  readonly routeKey = '/tunnel'
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(TunnelService) private readonly service: TunnelService) {
    super()
    this.routeApp = tunnelRouteApp(this.service)
  }
}
