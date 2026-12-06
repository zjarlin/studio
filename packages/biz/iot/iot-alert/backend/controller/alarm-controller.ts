/**
 * `/iot/alarm-lifecycle` 的旧协议路由。
 *
 * JVM 基线：`AlarmLifecycleController` 的 `/detail` `/acknowledge` `/recover`。
 *
 * ## `/iot/fault-alarm/page` **不在这里**
 *
 * 它曾经在这里（`AlarmRepository.page()`），2026-12-03 交回
 * `system-contract-crud` 的契约内核。原因是手写版有三处与 JVM 不符，而契约内核
 * 三处都对 —— 逐条实测（同库 `wt_imp_jvm`，48099 JVM ↔ 48200 TS）：
 *
 * | 口径 | 手写版（已删） | JVM | 契约内核 |
 * | --- | --- | --- | --- |
 * | `pageSize` 上限 | `min(max(n,1), 100)` | 无上限，`101` 就回 101 行 | 无上限 ✓ |
 * | `pageSize=-1`/`0` | 钳成 1 行 | 回全量（194 行） | 回全量 ✓ |
 * | 逻辑删除 | `deleted = 0` | `deleted <> 1` | `deleted <> 1` ✓ |
 * | 租户 | **没有这一条** | `tenant_id = <访问租户>` | 同 ✓ |
 * | `device.categories` / `categoryIds` | 摘不出来 | 两个键都在 | 都在 ✓ |
 *
 * 手写版那四条缺陷里「租户」那条是越权读。所以这一条端点不再手写，
 * 由 `contract-spec.ts` 的 `HANDLED_ELSEWHERE` 放行给通用 CRUD。
 *
 * 另外两条**仍然**由契约内核注册，也不在本文件：
 * `POST /iot/fault-alarm/process` 与 `GET /iot/fault-alarm/statistics`
 * （`CONTRACT:iotFaultAlarmOperation`，实现在 `service/fault-alarm-operation.ts`）。
 * class 常量池还有 `/iot/fault-alarm/report/**` 四族（前端无调用，登记 reserved）。
 *
 * `routeAppsOf` 按 routeKey 认领，同 key 不能有两个类。
 */
import { visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  type RouteApp,
  type RouteSpec,
} from '@zjarlin/platform-http/backend'
import {
  legacyIdentifier,
  legacySingleParameter,
  requireLegacyPrincipal,
} from '@zjarlin/system-api/backend'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { AlarmRepository } from '../service/alarm-repository.ts'

const FAULT_ROUTE_KEY = '/iot/fault-alarm'
const LIFECYCLE_ROUTE_KEY = '/iot/alarm-lifecycle'
const ALARM_TAG = '告警中心'
/** report 族 JVM 有、前端无人调用，但接口库是「所有端点」的清单，仍要分栏。 */
const REPORT_TAG = '告警报表'

const DOCS = {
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

/**
 * `/iot/fault-alarm` 上**只剩** JVM 有、前端不调用的 report 族四条。
 *
 * `/page` 已交回 `system-contract-crud`（理由见文件头），`/process` 与
 * `/statistics` 归 `CONTRACT:iotFaultAlarmOperation`。所以这个类不注入任何
 * 服务 —— 它只负责让那四条 reserved 路径在接口库的清单里出现。
 */
@Single(ApiController)
export class FaultAlarmController extends ApiController {
  readonly routeKey = FAULT_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor() {
    super()
    this.routeApp = defineRouteApp<HttpContext>(this.routeKey, (app) => app, reportReserved())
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
          return this.store.detail(idOf(request, 'alarmId'), tenantOf(context))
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

/**
 * 本次请求实际访问的租户号。`HttpContext` 上没有 `tenantId` 字段，统一用
 * `visitTenantIdOf()`（全仓唯一口径）从 `visitTenantId` / `principal.tenantId` 取。
 */
function tenantOf(context: HttpContext): string | null {
  const tenant = visitTenantIdOf(context)
  return tenant === null || tenant === undefined ? null : String(tenant)
}

