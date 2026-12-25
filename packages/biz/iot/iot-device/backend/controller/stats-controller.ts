/**
 * `/iot/stats` 的四条仪表盘查询端点。
 *
 * 端点集合与冻结 Kotlin `IotStatsController` 一致：
 *
 * - `GET /iot/stats/dashboard?startTime=&endTime=`
 * - `GET /iot/stats/overview`
 * - `GET /iot/stats/message-trend?startTime=&endTime=`
 * - `GET /iot/stats/device-distribution`
 *
 * `startTime` / `endTime` 是 epoch 毫秒。参数缺省时交给服务补默认窗口；出现时必须
 * 是 Java `Long` 范围内的十进制整数，非法值回 validation 400。重复键按第一个值读取，
 * 与旧协议 `queryParameters.get()` 一致。
 *
 * `IotHomeStatsController` 的 `GET /iot/home/statusCount` 不在本 Controller 内，
 * 由 `home-stats-controller.ts` 独立注册。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, createRoutePlugin, queryFirst, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { javaLongOrNullOf } from '@zjarlin/scalar-kit'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { IotStatsService } from '../service/stats-service.ts'

const ROUTE_KEY = '/iot/stats'
const TAG = '物联网仪表盘'
/** JS `Date` 能表示的最晚时刻；超出时交给 SQL 会得到 `Invalid Date` 或错误桶。 */
const MAX_DATE_MILLIS = 8_640_000_000_000_000

const DETAILS = {
  DASHBOARD: { summary: '查询仪表盘统计', tags: [TAG] },
  OVERVIEW: { summary: '查询统计总览', tags: [TAG] },
  MESSAGE_TREND: { summary: '查询消息趋势', tags: [TAG] },
  DEVICE_DISTRIBUTION: { summary: '查询设备分布', tags: [TAG] },
} as const satisfies Record<string, LegacyRouteDetail>

@Single(ApiController)
export class IotStatsController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(@inject(IotStatsService) private readonly service: IotStatsService) {
    super()
    this.routeApp = createRoutePlugin<HttpContext>(ROUTE_KEY, (app: AnyElysia) => { defineRuntimeRoutes(app)
  .get('/dashboard', ({ query, context }) => this.service.dashboard(
          optionalLongOf(queryFirst(query, 'startTime'), 'startTime'),
          optionalLongOf(queryFirst(query, 'endTime'), 'endTime'),
          visitTenantIdOf(context),
        ), DETAILS.DASHBOARD)
        .get('/overview', ({ context }) => this.service.overview(visitTenantIdOf(context)),
          DETAILS.OVERVIEW)
        .get('/message-trend', ({ query, context }) => this.service.messageTrendQuery(
          optionalLongOf(queryFirst(query, 'startTime'), 'startTime'),
          optionalLongOf(queryFirst(query, 'endTime'), 'endTime'),
          visitTenantIdOf(context),
        ), DETAILS.MESSAGE_TREND)
        .get('/device-distribution', ({ context }) => this.service.deviceDistribution(visitTenantIdOf(context)),
          DETAILS.DEVICE_DISTRIBUTION)
    return app })
  }
}

/**
 * 可选 epoch 毫秒参数：缺省为 `null`，非法值回现有协议格式的 400。
 *
 * `javaLongOrNullOf()` 按 `Long.parseLong` 的判据归一，保留完整 int64 范围
 * 与十进制字符串；不用 `Number` 判 int64，否则合法的 19 位值会被误拒。
 * 随后按 JS `Date` 的可表示范围再判一次，避免把 `Invalid Date` 交给 SQL。
 */
function optionalLongOf(value: string | undefined, name: string): string | null {
  if (value === undefined) return null
  const parsed = javaLongOrNullOf(value)
  if (parsed === null) {
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  const millis = Number(parsed)
  if (!Number.isFinite(millis) || Math.abs(millis) > MAX_DATE_MILLIS) {
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  return parsed
}
