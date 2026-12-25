/**
 * `/iot/general-rule-engine` 的完整旧协议路由（S3 补全）。
 *
 * JVM `RuleEngineController` 的 class 常量池共 14 条：catalog / page / get /
 * create / update / validate / simulate / publish / enable / disable / delete /
 * versions / executions，另有前端契约未暴露的 `/run`。本文件全部实现。
 *
 * 数据桥接 `/iot/data-bridge/**` 与场景联动 `/iot/scene-rule/**` 都是已退役入口，
 * 本包不再注册任何占位路由（`reserved` 会在带令牌时回 404，等价于不存在）。
 */
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  ApiController,
  createRoutePlugin,
  receiveJsonBody,
  type AnyElysia,
  defineRuntimeRoutes,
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
const RULE_TAG = '规则引擎'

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
} as const satisfies Record<string, LegacyRouteDetail>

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

/** Kotlin `RuleEngineController.validateStatus()`：先 trim，再按枚举名解析。 */
const RULE_LIFECYCLE_STATES: readonly RuleLifecycleState[] = ['DRAFT', 'VALIDATED', 'PUBLISHED', 'DISABLED', 'ARCHIVED']

function validatedStatus(query: URLSearchParams): RuleLifecycleState | undefined {
  const raw = legacySingleParameter(query, 'status')
  if (raw === null) return undefined
  const status = raw.trim()
  if (status === '') return undefined
  if (!(RULE_LIFECYCLE_STATES as readonly string[]).includes(status)) {
    throw platformError('validation', '规则状态不合法')
  }
  return status as RuleLifecycleState
}

/**
 * 本次请求的访问租户，统一为十进制字符串。
 *
 * `visitTenantIdOf()` 已直接返回十进制字符串；这里保留一次显式归一，
 * 让规则包内部只接触字符串租户，不在任何入口出现 `Number()`。
 * 未登录由 `requireLegacyPrincipal()` 先拦，走到这里只会是已登录请求。
 */
function tenantOf(context: HttpContext): string | null {
  const tenantId = visitTenantIdOf(context)
  return tenantId === null ? null : String(tenantId)
}

@Single(ApiController)
export class RuleEngineController extends ApiController {
  readonly routeKey = RULE_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(@inject(RuleEngineService) private readonly service: RuleEngineService) {
    super()
    this.routeApp = createRoutePlugin<HttpContext>(this.routeKey, (app) => { defineRuntimeRoutes(app)
        .get('/catalog', ({ context }) => {
            requireLegacyPrincipal(context)
            return this.service.catalog(tenantOf(context))
          }, DOCS.catalog)
          .get('/page', ({ context, request }) => {
            requireLegacyPrincipal(context)
            const query = queryOf(request)
            const keyword = optionalText(legacySingleParameter(query, 'keyword'))
            // 冻结 Kotlin 对非空 `status` 先做枚举校验，非法值报 `规则状态不合法`；
            // 此前这里是裸 `as RuleLifecycleState`，拼错的枚举会被静默带去 SQL，
            // 结果是「查到了 0 条」而不是「参数不合法」。
            const statusText = validatedStatus(query)
            return this.service.page({
              pageNo: legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? 1,
              pageSize: legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? 10,
              tenantId: tenantOf(context),
              ...(keyword === undefined ? {} : { keyword }),
              ...(statusText === undefined ? {} : { status: statusText }),
            })
          }, DOCS.page)
          .get('/get', ({ context, request }) => {
            requireLegacyPrincipal(context)
            return this.service.get(
              legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
              tenantOf(context),
            )
          }, DOCS.get)
          .post('/create', ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            const body = jsonBody<{ readonly dsl: RuleDsl }>(rawBody, request)
            return this.service.create(body.dsl, tenantOf(context))
          }, DOCS.create)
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
          }, DOCS.update)
          .delete('/delete', ({ context, request }) => {
            requireLegacyPrincipal(context)
            return this.service.delete(
              legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
              tenantOf(context),
            )
          }, DOCS.remove)
          // `validate` 双形态：id 查询参数优先；否则用 body 里的 dsl。
          .post('/validate', ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            const idText = optionalText(legacySingleParameter(queryOf(request), 'id'))
            const body = typeof rawBody === 'string' && rawBody.length > 0
              ? jsonBody<{ readonly dsl?: RuleDsl }>(rawBody, request)
              : {}
            return this.service.validate(idText ?? null, body.dsl ?? null, tenantOf(context))
          }, DOCS.validate)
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
          }, DOCS.simulate)
          .post('/publish', ({ context, request }) => {
            requireLegacyPrincipal(context)
            const query = queryOf(request)
            return this.service.publish(
              legacyIdentifier(legacySingleParameter(query, 'id'), 'id'),
              legacyOptionalInt(legacySingleParameter(query, 'expectedVersion'), 'expectedVersion') ?? 0,
              tenantOf(context),
            )
          }, DOCS.publish)
          .post('/enable', ({ context, request }) => {
            requireLegacyPrincipal(context)
            return this.service.enable(
              legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
              tenantOf(context),
            )
          }, DOCS.enable)
          .post('/disable', ({ context, request }) => {
            requireLegacyPrincipal(context)
            return this.service.disable(
              legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
              tenantOf(context),
            )
          }, DOCS.disable)
          .get('/versions', ({ context, request }) => {
            requireLegacyPrincipal(context)
            return this.service.versions(
              legacyIdentifier(legacySingleParameter(queryOf(request), 'id'), 'id'),
              tenantOf(context),
            )
          }, DOCS.versions)
          .get('/executions', ({ context, request }) => {
            requireLegacyPrincipal(context)
            const query = queryOf(request)
            return this.service.executions(
              legacyIdentifier(legacySingleParameter(query, 'id'), 'id'),
              legacyOptionalInt(legacySingleParameter(query, 'limit'), 'limit') ?? 100,
              tenantOf(context),
            )
          }, DOCS.executions)
          .post('/run', ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            const query = queryOf(request)
            const bodyLimit = typeof rawBody === 'string' && rawBody.length > 0
              ? jsonBody<{ readonly limit?: number }>(rawBody, request).limit
              : undefined
            const mode = optionalText(legacySingleParameter(query, 'mode'))
            // 未传 limit 时不要在这里写死数字：默认上限只保留在 RuleEngineService，
            // 否则控制器会再次把扫描截断到旧值 50，绕过服务侧的 10,000 口径。
            const limit = legacyOptionalInt(legacySingleParameter(query, 'limit'), 'limit') ?? bodyLimit
            return this.service.run({
              versionId: legacyIdentifier(legacySingleParameter(query, 'versionId'), 'versionId'),
              from: legacySingleParameter(query, 'from') ?? '',
              to: legacySingleParameter(query, 'to') ?? '',
              ...(mode === undefined ? {} : { mode }),
              ...(limit === undefined ? {} : { limit }),
              tenantId: tenantOf(context),
            })
          }, DOCS.run)
    return app },
    )
  }
}
