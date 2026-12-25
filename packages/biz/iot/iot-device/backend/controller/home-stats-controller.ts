/**
 * `/iot/home` 的首页统计端点。
 *
 * 冻结 Kotlin 把这一条挂在独立的 `IotHomeStatsController` 上，而四个仪表盘查询
 * 挂在 `IotStatsController`：同一条路径前缀不能由两个 `ApiController` 共同认领，
 * 因此这里保留独立的 `routeKey`，不复用 `/iot/stats`。
 *
 * 当前只迁 `GET /iot/home/statusCount`。设备状态计数与仪表盘共用同一份分组查询
 * （`IotStatsService.deviceStatusCount()`），没有第二套状态常量或租户判据。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, createRoutePlugin, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { IotStatsService } from '../service/stats-service.ts'

const ROUTE_KEY = '/iot/home'
const TAG = '物联网首页'

const DETAILS = {
  STATUS_COUNT: { summary: '查询设备状态数量', tags: [TAG] },
} as const satisfies Record<string, LegacyRouteDetail>

@Single(ApiController)
export class IotHomeStatsController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(@inject(IotStatsService) private readonly service: IotStatsService) {
    super()
    // 与 Kotlin `getMapping("/statusCount")` 的路径大小写逐字一致。
    this.routeApp = createRoutePlugin<HttpContext>(ROUTE_KEY, (app: AnyElysia) => { defineRuntimeRoutes(app)
        .get('/statusCount', ({ context }) => this.service.deviceStatusCount(visitTenantIdOf(context)),
          DETAILS.STATUS_COUNT)
    return app })
  }
}
