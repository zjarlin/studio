/**
 * `/iot/fault-alarm` 与 `/iot/alarm-lifecycle` 的旧协议路由。
 *
 * JVM 基线：`IotFaultAlarmController`（通用 CRUD 的 page）+ `IotFaultAlarmOperationController`
 * 的 `/process` + `AlarmLifecycleController` 的 `/detail` `/acknowledge` `/recover`。
 * `/process` 与 `/statistics` 仍由 `CONTRACT:iotFaultAlarmOperation` 的契约内核注册
 * （`service/fault-alarm-operation.ts` 有逐条实测的 JVM 判据），本 Controller 不再重复装 ——
 * 两个都注册会让 `routeAppsOf()` 在装配期抛端点冲突。
 * class 常量池还有 `/iot/fault-alarm/report/**` 四族（前端无调用，登记 reserved）。
 *
 * 两个 routeKey 各自一个 `@Single(ApiController)`：`routeAppsOf` 按 routeKey 认领，
 * 同 key 不能有两个类；不同 key 拆类互不干扰。
 */
import type { HttpContext } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  type RouteApp,
  type RouteSpec,
} from '@zjarlin/platform-http/backend'
import {
  legacyIdentifier,
  legacyOptionalInt,
  legacySingleParameter,
  requireLegacyPrincipal,
} from '@zjarlin/system-api/backend'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { FaultAlarmPageQuery } from '../../shared/index.ts'
import { AlarmRepository } from '../service/alarm-repository.ts'

const FAULT_ROUTE_KEY = '/iot/fault-alarm'
const LIFECYCLE_ROUTE_KEY = '/iot/alarm-lifecycle'
const ALARM_TAG = '告警中心'
/** report 族 JVM 有、前端无人调用，但接口库是「所有端点」的清单，仍要分栏。 */
const REPORT_TAG = '告警报表'

const DOCS = {
  page: { summary: '分页查询故障告警', tags: [ALARM_TAG] },
  records: { summary: '查询告警上报记录（预留）', tags: [REPORT_TAG] },
  target: { summary: '查询告警上报指标（预留）', tags: [REPORT_TAG] },
  reportStatistics: { summary: '查询告警统计（预留）', tags: [REPORT_TAG] },
  reportStatisticsByMetric: { summary: '按指标统计告警（预留）', tags: [REPORT_TAG] },
  detail: { summary: '查询告警详情', tags: [ALARM_TAG] },
  acknowledge: { summary: '确认告警', tags: [ALARM_TAG] },
  recover: { summary: '恢复告警', tags: [ALARM_TAG] },
} as const satisfies Record<string, LegacyRouteDetail>

/** JVM 注册但前端不调用的 report 族（`javap` 常量池抽取）。 */
function reportReserved(): readonly RouteSpec[] {
  return [
    { method: 'GET', path: `${FAULT_ROUTE_KEY}/report/records`, ...DOCS.records },
    { method: 'GET', path: `${FAULT_ROUTE_KEY}/report/target`, ...DOCS.target },
    { method: 'GET', path: `${FAULT_ROUTE_KEY}/report/statistics`, ...DOCS.reportStatistics },
    { method: 'GET', path: `${FAULT_ROUTE_KEY}/report/statistics/by-metric`, ...DOCS.reportStatisticsByMetric },
  ]
}

@Single(ApiController)
export class FaultAlarmController extends ApiController {
  readonly routeKey = FAULT_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AlarmRepository) private readonly store: AlarmRepository) {
    super()
    this.routeApp = defineRouteApp<HttpContext>(this.routeKey, (app) =>
      app
        .get('/page', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.page(pageQueryOf(new URL(request.url).searchParams))
        }, { detail: DOCS.page }),
      reportReserved(),
    )
  }
}

@Single(ApiController)
export class AlarmLifecycleController extends ApiController {
  readonly routeKey = LIFECYCLE_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AlarmRepository) private readonly store: AlarmRepository) {
    super()
    this.routeApp = defineRouteApp<HttpContext>(this.routeKey, (app) =>
      app
        .get('/detail', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.detail(idOf(request, 'alarmId'))
        }, { detail: DOCS.detail })
        .post('/acknowledge', ({ context, rawBody, request }) => {
          const principal = requireLegacyPrincipal(context)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type')) as { readonly alarmId?: unknown }
          return this.store.acknowledge(bodyOf(body), String(principal.userId))
        }, { detail: DOCS.acknowledge })
        .post('/recover', ({ context, rawBody, request }) => {
          const principal = requireLegacyPrincipal(context)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type')) as { readonly alarmId?: unknown }
          return this.store.recover(bodyOf(body), String(principal.userId))
        }, { detail: DOCS.recover }),
    )
  }
}

function idOf(request: Request, name: string): string {
  return legacyIdentifier(legacySingleParameter(new URL(request.url).searchParams, name), name)
}

function bodyOf(body: { readonly alarmId?: unknown }): string {
  return legacyIdentifier(body.alarmId === undefined || body.alarmId === null ? null : String(body.alarmId), 'alarmId')
}

function pageQueryOf(query: URLSearchParams): FaultAlarmPageQuery {
  // exactOptionalPropertyTypes：可选键只有拿到真实值时才出现，不能显式赋 undefined。
  const deviceCode = text(query, 'deviceCode')
  const deviceName = text(query, 'deviceName')
  const ruleName = text(query, 'ruleName')
  const alarmLevel = text(query, 'alarmLevel')
  const processStatus = text(query, 'processStatus') as FaultAlarmPageQuery['processStatus']
  return {
    pageNo: legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? 1,
    pageSize: legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? 10,
    ...(deviceCode === undefined ? {} : { deviceCode }),
    ...(deviceName === undefined ? {} : { deviceName }),
    ...(ruleName === undefined ? {} : { ruleName }),
    ...(alarmLevel === undefined ? {} : { alarmLevel }),
    ...(processStatus === undefined ? {} : { processStatus }),
  }
}

function text(query: URLSearchParams, name: string): string | undefined {
  return legacySingleParameter(query, name) ?? undefined
}
