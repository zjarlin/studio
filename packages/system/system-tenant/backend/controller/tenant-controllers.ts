import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type RouteApp, type RouteHttpContext } from '@zjarlin/platform-http/backend'
import { TenantPackageReadService, TenantReadService } from '../tenant-read.ts'
import { TenantSiteService } from '../tenant-site.ts'
import { TenantPackageWriteService, TenantWriteService } from '../tenant-write.ts'
import { tenantPackageRouteApp, tenantRouteApp } from '../route.ts'

/**
 * `/system/tenant` 与 `/system/tenant-package` 的两个 Controller。
 *
 * ## 为什么 `get-by-website` 的匿名性不出现在这里
 *
 * 它由 `tenantRouteApp` 内部的 `defineRouteApp` detail 标注（`anonymous: true`），
 * 本文件不重复声明。两处各写一遍的话，「标了但没生效」不会有任何报错 ——
 * 适配器只读 `routeApp.routes` 里那份，而人看的是这里。所以唯一事实源留在
 * `route.ts`，本文件只回答「这个 Controller 从容器要哪几个服务」。
 *
 * ## 写服务必须注入，不能传 `undefined`
 *
 * `TenantWriteService` / `TenantPackageWriteService` 带契约解析器的进程级缓存，
 * 每请求 new 一个会让每条 `create` / `update` 多一次契约查询。容器里的单例
 * 与 `Application` 同生命周期，正好满足这条要求。
 */
@Single(ApiController)
export class TenantController extends ApiController {
  readonly routeKey = '/system/tenant'
  readonly routeApp: RouteApp<RouteHttpContext>

  constructor(
    @inject(TenantReadService) private readonly read: TenantReadService,
    @inject(TenantSiteService) private readonly site: TenantSiteService,
    @inject(TenantWriteService) private readonly write: TenantWriteService,
  ) {
    super()
    this.routeApp = tenantRouteApp(this.read, this.site, this.write)
  }
}

@Single(ApiController)
export class TenantPackageController extends ApiController {
  readonly routeKey = '/system/tenant-package'
  readonly routeApp: RouteApp<RouteHttpContext>

  constructor(
    @inject(TenantPackageReadService) private readonly read: TenantPackageReadService,
    @inject(TenantPackageWriteService) private readonly write: TenantPackageWriteService,
  ) {
    super()
    this.routeApp = tenantPackageRouteApp(this.read, this.write)
  }
}
