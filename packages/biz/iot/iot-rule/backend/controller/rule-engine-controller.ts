/**
 * `/iot/general-rule-engine` 的完整旧协议路由（S3 补全）。
 *
 * JVM `RuleEngineController` 的 class 常量池共 14 条：catalog / page / get /
 * create / update / validate / simulate / publish / enable / disable / delete /
 * versions / executions，另有前端契约未暴露的 `/run`。本文件全部实现。
 *
 * `/iot/data-bridge/**` 的菜单已停用，6 条端点整族 reserved，由独立 Controller
 * 认领另一个 routeKey。场景联动 `/iot/scene-rule/**` 属 iot-alert 包（reserved）。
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
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { RuleDsl, RuleLifecycleState } from '../../shared/index.ts'
import { RuleEngineService } from '../service/rule-engine-service.ts'

const RULE_ROUTE_KEY = '/iot/general-rule-engine'
const BRIDGE_ROUTE_KEY = '/iot/data-bridge'

function bridgeReserved(): readonly RouteSpec[] {
  const key = BRIDGE_ROUTE_KEY
  return [
    { method: 'GET', path: `${key}/page` },
    { method: 'GET', path: `${key}/get` },
    { method: 'POST', path: `${key}/create` },
    { method: 'PUT', path: `${key}/update` },
    { method: 'DELETE', path: `${key}/delete` },
    { method: 'GET', path: `${key}/export-excel` },
  ]
}

function jsonBody<T>(rawBody: unknown, request: Request): T {
  const text = typeof rawBody === 'string' ? rawBody : ''
  return receiveJsonBody(text, request.headers.get('content-type')) as T
}

function queryOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

function optionalText(value: string | null): string | undefined {
  return value === null ? undefined : value
}

@Single(ApiController)
export class RuleEngineController extends ApiController {
  readonly routeKey = RULE_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(RuleEngineService) private readonly service: RuleEngineService) {
    super()
    this.routeApp = defineRouteApp<HttpContext>(this.routeKey, (app) =>
      app
        .get('/catalog', ({ context }) => {
          const principal = requireLegacyPrincipal(context)
          return this.service.catalog(principal.tenantId ?? null)
        })
        .get('/page', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const query = queryOf(request)
          const keyword = optionalText(legacySingleParameter(query, 'keyword'))
          const statusText = optionalText(legacySingleParameter(query, 'status'))
          return this.service.page({
            pageNo: legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? 1,
            pageSize: legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? 10,
            ...(keyword === undefined ? {} : { keyword }),
            ...(statusText === undefined ? {} : { status: statusText as RuleLifecycleState }),
          })
        })
        .get('/get', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.service.get(legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'))
        })
        .post('/create', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const body = jsonBody<{ readonly dsl: RuleDsl }>(rawBody, request)
          return this.service.create(body.dsl)
        })
        .put('/update', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const body = jsonBody<{
            readonly dsl: RuleDsl
            readonly expectedVersion: number
          }>(rawBody, request)
          return this.service.update(
            legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
            body.dsl,
            Number(body.expectedVersion),
          )
        })
        .delete('/delete', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.service.delete(legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'))
        })
        // `validate` 双形态：id 查询参数优先；否则用 body 里的 dsl。
        .post('/validate', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const idText = optionalText(legacySingleParameter(queryOf(request), 'id'))
          const body = typeof rawBody === 'string' && rawBody.length > 0
            ? jsonBody<{ readonly dsl?: RuleDsl }>(rawBody, request)
            : {}
          return this.service.validate(idText ?? null, body.dsl ?? null)
        })
        .post('/simulate', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.service.simulate(jsonBody<{
            readonly dsl?: RuleDsl
            readonly ruleId?: string
            readonly from: string
            readonly to: string
            readonly limit?: number
          }>(rawBody, request))
        })
        .post('/publish', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const query = queryOf(request)
          return this.service.publish(
            legacyIdentifier(legacySingleParameter(query, 'id'), 'id'),
            legacyOptionalInt(legacySingleParameter(query, 'expectedVersion'), 'expectedVersion') ?? 0,
          )
        })
        .post('/enable', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.service.enable(legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'))
        })
        .post('/disable', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.service.disable(legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'))
        })
        .get('/versions', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.service.versions(legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'))
        })
        .get('/executions', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const query = queryOf(request)
          return this.service.executions(
            legacyIdentifier(legacySingleParameter(query, 'id'), 'id'),
            legacyOptionalInt(legacySingleParameter(query, 'limit'), 'limit') ?? 100,
          )
        })
        .post('/run', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const query = queryOf(request)
          const bodyLimit = typeof rawBody === 'string' && rawBody.length > 0
            ? jsonBody<{ readonly limit?: number }>(rawBody, request).limit
            : undefined
          const mode = optionalText(legacySingleParameter(query, 'mode'))
          return this.service.run({
            versionId: legacyIdentifier(legacySingleParameter(query, 'versionId'), 'versionId'),
            from: legacySingleParameter(query, 'from') ?? '',
            to: legacySingleParameter(query, 'to') ?? '',
            ...(mode === undefined ? {} : { mode }),
            limit: legacyOptionalInt(legacySingleParameter(query, 'limit'), 'limit') ?? bodyLimit ?? 50,
          })
        }),
    )
  }
}

/** 数据桥接：菜单已停用，整族 reserved，不实现任何端点。 */
@Single(ApiController)
export class DataBridgeController extends ApiController {
  readonly routeKey = BRIDGE_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor() {
    super()
    this.routeApp = defineRouteApp<HttpContext>(this.routeKey, (app) => app, bridgeReserved())
  }
}
