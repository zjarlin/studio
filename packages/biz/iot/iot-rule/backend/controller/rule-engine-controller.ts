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
  legacyOptionalInt,
  legacySingleParameter,
  requireLegacyPrincipal,
} from '@zjarlin/system-api/backend'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { RuleDsl, RuleLifecycleState } from '../../shared/index.ts'
import { RuleEngineService } from '../service/rule-engine-service.ts'

const RULE_ROUTE_KEY = '/iot/general-rule-engine'
const BRIDGE_ROUTE_KEY = '/iot/data-bridge'
const RULE_TAG = '规则引擎'
/** 数据桥接的菜单已停用，但端点仍在路由表里（reserved），文档必须能分栏。 */
const BRIDGE_TAG = '数据桥接'

const DOCS = {
  catalog: { summary: '查询规则支持的算子与常量目录', tags: [RULE_TAG] },
  page: { summary: '分页查询规则', tags: [RULE_TAG] },
  get: { summary: '查询规则详情', tags: [RULE_TAG] },
  create: { summary: '新建规则', tags: [RULE_TAG] },
  update: { summary: '修改规则', tags: [RULE_TAG] },
  remove: { summary: '删除规则', tags: [RULE_TAG] },
  validate: { summary: '校验规则 DSL', tags: [RULE_TAG] },
  simulate: { summary: '按时间窗回放模拟规则', tags: [RULE_TAG] },
  publish: { summary: '发布规则新版本', tags: [RULE_TAG] },
  enable: { summary: '启用规则', tags: [RULE_TAG] },
  disable: { summary: '停用规则', tags: [RULE_TAG] },
  versions: { summary: '查询规则版本历史', tags: [RULE_TAG] },
  executions: { summary: '查询规则执行记录', tags: [RULE_TAG] },
  run: { summary: '立即求值并写告警', tags: [RULE_TAG] },
  bridgePage: { summary: '分页查询数据桥接（预留）', tags: [BRIDGE_TAG] },
  bridgeGet: { summary: '查询数据桥接详情（预留）', tags: [BRIDGE_TAG] },
  bridgeCreate: { summary: '新建数据桥接（预留）', tags: [BRIDGE_TAG] },
  bridgeUpdate: { summary: '修改数据桥接（预留）', tags: [BRIDGE_TAG] },
  bridgeRemove: { summary: '删除数据桥接（预留）', tags: [BRIDGE_TAG] },
  bridgeExport: { summary: '导出数据桥接（预留）', tags: [BRIDGE_TAG] },
} as const satisfies Record<string, LegacyRouteDetail>

function bridgeReserved(): readonly RouteSpec[] {
  const key = BRIDGE_ROUTE_KEY
  return [
    { method: 'GET', path: `${key}/page`, ...DOCS.bridgePage },
    { method: 'GET', path: `${key}/get`, ...DOCS.bridgeGet },
    { method: 'POST', path: `${key}/create`, ...DOCS.bridgeCreate },
    { method: 'PUT', path: `${key}/update`, ...DOCS.bridgeUpdate },
    { method: 'DELETE', path: `${key}/delete`, ...DOCS.bridgeRemove },
    { method: 'GET', path: `${key}/export-excel`, ...DOCS.bridgeExport },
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

/**
 * 本次请求的访问租户，统一为十进制字符串。
 *
 * `visitTenantIdOf()` 的平台类型当前是 `number | null`；这里仍先转字符串，
 * 避免规则包内部在租户号上出现任何 `Number()`，并为后续平台类型升级留出口。
 * 未登录由 `requireLegacyPrincipal()` 先拦，走到这里只会是已登录请求。
 */
function tenantOf(context: HttpContext): string | null {
  const tenantId = visitTenantIdOf(context)
  return tenantId === null ? null : String(tenantId)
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
          requireLegacyPrincipal(context)
          return this.service.catalog(tenantOf(context))
        }, { detail: DOCS.catalog })
        .get('/page', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const query = queryOf(request)
          const keyword = optionalText(legacySingleParameter(query, 'keyword'))
          const statusText = optionalText(legacySingleParameter(query, 'status'))
          return this.service.page({
            pageNo: legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? 1,
            pageSize: legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? 10,
            tenantId: tenantOf(context),
            ...(keyword === undefined ? {} : { keyword }),
            ...(statusText === undefined ? {} : { status: statusText as RuleLifecycleState }),
          })
        }, { detail: DOCS.page })
        .get('/get', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.service.get(
            legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
            tenantOf(context),
          )
        }, { detail: DOCS.get })
        .post('/create', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const body = jsonBody<{ readonly dsl: RuleDsl }>(rawBody, request)
          return this.service.create(body.dsl, tenantOf(context))
        }, { detail: DOCS.create })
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
            tenantOf(context),
          )
        }, { detail: DOCS.update })
        .delete('/delete', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.service.delete(
            legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
            tenantOf(context),
          )
        }, { detail: DOCS.remove })
        // `validate` 双形态：id 查询参数优先；否则用 body 里的 dsl。
        .post('/validate', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const idText = optionalText(legacySingleParameter(queryOf(request), 'id'))
          const body = typeof rawBody === 'string' && rawBody.length > 0
            ? jsonBody<{ readonly dsl?: RuleDsl }>(rawBody, request)
            : {}
          return this.service.validate(idText ?? null, body.dsl ?? null, tenantOf(context))
        }, { detail: DOCS.validate })
        .post('/simulate', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.service.simulate({
            ...jsonBody<{
              readonly dsl?: RuleDsl
              readonly ruleId?: string
              readonly from: string
              readonly to: string
              readonly limit?: number
            }>(rawBody, request),
            tenantId: tenantOf(context),
          })
        }, { detail: DOCS.simulate })
        .post('/publish', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const query = queryOf(request)
          return this.service.publish(
            legacyIdentifier(legacySingleParameter(query, 'id'), 'id'),
            legacyOptionalInt(legacySingleParameter(query, 'expectedVersion'), 'expectedVersion') ?? 0,
            tenantOf(context),
          )
        }, { detail: DOCS.publish })
        .post('/enable', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.service.enable(
            legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
            tenantOf(context),
          )
        }, { detail: DOCS.enable })
        .post('/disable', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.service.disable(
            legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
            tenantOf(context),
          )
        }, { detail: DOCS.disable })
        .get('/versions', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.service.versions(
            legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
            tenantOf(context),
          )
        }, { detail: DOCS.versions })
        .get('/executions', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const query = queryOf(request)
          return this.service.executions(
            legacyIdentifier(legacySingleParameter(query, 'id'), 'id'),
            legacyOptionalInt(legacySingleParameter(query, 'limit'), 'limit') ?? 100,
            tenantOf(context),
          )
        }, { detail: DOCS.executions })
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
            tenantId: tenantOf(context),
          })
        }, { detail: DOCS.run }),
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
