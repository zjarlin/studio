/**
 * 设备列表页的批量总览端点 `GET /iot/device/assembly-overview?ids=1,2,3`。
 *
 * 与 `/iot/device/assembly/**` 分开一个 Controller：那二十六条是「单台装配」的
 * 旧协议端点（设备/产品两条链），这里是「一批设备」的列表页支撑端点，挂在同一
 * `/iot/device` 路由前缀下但路径不重叠，`routeAppsOf()` 的端点唯一性不受影响。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, createRoutePlugin, queryText, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { AssemblyOverviewService } from '../service/assembly-overview-service.ts'

const MAX_IDS = 200

const DETAIL: LegacyRouteDetail = {
  summary: '批量查询设备采集总览',
  tags: ['物联网装配'],
}

function idsOf(raw: string | null): readonly string[] {
  if (raw === null || raw.trim() === '') return []
  const ids = [...new Set(raw.split(',').map((part) => part.trim()).filter((part) => part !== ''))]
  if (ids.length > MAX_IDS) {
    throw platformError('validation', `一次最多查询 ${MAX_IDS} 台设备`)
  }
  return ids
}

@Single(ApiController)
export class AssemblyOverviewController extends ApiController {
  readonly routeKey = '/iot/device'
  readonly routeApp: AnyElysia

  constructor(@inject(AssemblyOverviewService) private readonly service: AssemblyOverviewService) {
    super()
    this.routeApp = createRoutePlugin<HttpContext>('/iot/device', (app: AnyElysia) => { defineRuntimeRoutes(app)
  .get('/assembly-overview', ({ query, context }) => {
          return this.service.overview(idsOf(queryText(query, 'ids')), visitTenantIdOf(context))
        }, DETAIL)
    return app })
  }
}
