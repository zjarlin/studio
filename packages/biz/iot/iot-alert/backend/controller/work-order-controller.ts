/**
 * `/iot/work-order` 轻量待办工单路由：分页、详情、认领、关闭。
 *
 * 与规则引擎 Controller 同一套旧协议口径：`requireLegacyPrincipal` 鉴权、
 * `visitTenantIdOf` 取访问租户、雪花号全程字符串不经 Number。
 */
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import {
  legacyIdentifier,
  legacyOptionalInt,
  legacySingleParameter,
  requireLegacyPrincipal,
  type LegacyRouteDetail,
} from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { WorkOrderPageQuery, WorkOrderPriority, WorkOrderState } from '../../shared/index.ts'
import { WorkOrderStore } from '../service/work-order-store.ts'

const WORK_ORDER_ROUTE_KEY = '/iot/work-order'
const WORK_ORDER_TAG = '待办工单'

const DOCS = {
  page: { summary: '分页查询待办工单', tags: [WORK_ORDER_TAG] },
  get: { summary: '查询工单详情', tags: [WORK_ORDER_TAG] },
  claim: { summary: '认领工单', tags: [WORK_ORDER_TAG] },
  close: { summary: '处理并关闭工单', tags: [WORK_ORDER_TAG] },
} as const satisfies Record<string, LegacyRouteDetail>

const STATES: readonly WorkOrderState[] = ['OPEN', 'CLAIMED', 'CLOSED']
const PRIORITIES: readonly WorkOrderPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT']

function tenantOf(context: HttpContext): string | null {
  const tenantId = visitTenantIdOf(context)
  return tenantId === null ? null : String(tenantId)
}

function validatedState(value: string | null): WorkOrderState | undefined {
  if (value === null || value === '') return undefined
  if (!(STATES as readonly string[]).includes(value)) throw platformError('validation', '工单状态不合法')
  return value as WorkOrderState
}

function validatedPriority(value: string | null): WorkOrderPriority | undefined {
  if (value === null || value === '') return undefined
  if (!(PRIORITIES as readonly string[]).includes(value)) throw platformError('validation', '工单优先级不合法')
  return value as WorkOrderPriority
}

@Single(ApiController)
export class WorkOrderController extends ApiController {
  readonly routeKey = WORK_ORDER_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(WorkOrderStore) private readonly store: WorkOrderStore) {
    super()
    this.routeApp = defineRouteApp<HttpContext>(this.routeKey, (app) =>
      app
        .get('/page', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const query = new URL(request.url).searchParams
          const pageNo = legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? 1
          const pageSize = legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? 10
          const params: WorkOrderPageQuery = {
            pageNo,
            pageSize,
            ...(validatedState(legacySingleParameter(query, 'state')) !== undefined
              ? { state: validatedState(legacySingleParameter(query, 'state')) }
              : {}),
            ...(validatedPriority(legacySingleParameter(query, 'priority')) !== undefined
              ? { priority: validatedPriority(legacySingleParameter(query, 'priority')) }
              : {}),
            ...(legacySingleParameter(query, 'keyword')?.trim()
              ? { keyword: legacySingleParameter(query, 'keyword')!.trim() }
              : {}),
          }
          return this.store.page(params, tenantOf(context))
        }, { detail: DOCS.page })
        .get('/get', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const id = legacyIdentifier(legacySingleParameter(new URL(request.url).searchParams, 'id'), 'id')
          return this.store.get(id, tenantOf(context))
        }, { detail: DOCS.get })
        .post('/claim', ({ context, rawBody, request }) => {
          const principal = requireLegacyPrincipal(context)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type')) as { readonly id?: unknown }
          const id = legacyIdentifier(body.id === undefined ? null : String(body.id), 'id')
          return this.store.claim(id, String(principal.userId), tenantOf(context))
        }, { detail: DOCS.claim })
        .post('/close', ({ context, rawBody, request }) => {
          const principal = requireLegacyPrincipal(context)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type')) as {
            readonly id?: unknown
            readonly handleNote?: unknown
          }
          const id = legacyIdentifier(body.id === undefined ? null : String(body.id), 'id')
          const handleNote = typeof body.handleNote === 'string' ? body.handleNote : ''
          return this.store.close(id, handleNote, String(principal.userId), tenantOf(context))
        }, { detail: DOCS.close }),
    )
  }
}
