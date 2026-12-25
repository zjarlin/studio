/**
 * 计算点位的端点（`/iot/device/computed/**`）。
 *
 * 五个动作对应页面上的五件事，不做「一资源一套 CRUD」的机械展开：
 *
 * | 端点 | 页面上的动作 |
 * | --- | --- |
 * | `GET /page` | 打开设备详情里的「计算点」页签 |
 * | `GET /detail` | 点开一条看公式、当前值与积分/窗口状态 |
 * | `POST /save` | 新建或改公式（键不可改，见业务层） |
 * | `POST /delete` | 删掉一条 |
 * | `POST /test` | 填公式时按当前值试算，或按给定量试算 |
 *
 * `id` 一律是设备资产 id（与 `/iot/{kind}/assembly?id=` 同一口径），由
 * `assemblyOwnerText()` 取出并交给业务的归属校验——它已经把「缺失/重复」判在前面，
 * 与装配工作台报同一句中文。
 */
import { ApiController, createRoutePlugin, receiveJsonBody, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { businessError, type LegacyRouteDetail } from '@zjarlin/system-api/backend'
import {
  COMPUTED_POINT_KINDS,
  type ComputedExpression,
  type ComputedPointKind,
  type ComputedPointSaveInput,
} from '../../shared/computed-point.ts'
import { assemblyOwnerText } from './assembly-parameters.ts'
import { ComputedPointService } from '../service/computed-point-service.ts'

const ROUTE_KEY = '/iot/device/computed'
/** 与装配工作台同一分栏：计算点是设备装配页里的一个页签，不是独立资源域。 */
const COMPUTED_TAG = '物联网装配'

const PAGE_DETAIL: LegacyRouteDetail = { summary: '计算点位分页', tags: [COMPUTED_TAG] }
const DETAIL_DETAIL: LegacyRouteDetail = { summary: '计算点位详情', tags: [COMPUTED_TAG] }
const SAVE_DETAIL: LegacyRouteDetail = { summary: '保存计算点位', tags: [COMPUTED_TAG] }
const DELETE_DETAIL: LegacyRouteDetail = { summary: '删除计算点位', tags: [COMPUTED_TAG] }
const TEST_DETAIL: LegacyRouteDetail = { summary: '试算计算点位', tags: [COMPUTED_TAG] }

@Single(ApiController)
export class ComputedPointController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(@inject(ComputedPointService) private readonly points: ComputedPointService) {
    super()
    this.routeApp = createRoutePlugin<HttpContext>(ROUTE_KEY, (app: AnyElysia) => { defineRuntimeRoutes(app)
  .get('/page', ({ request, context }) => {
          const query = new URL(request.url).searchParams
          return this.points.list(assemblyOwnerText(request), visitTenantIdOf(context), {
            keyword: query.get('keyword'),
            pageNo: integerOf(query.get('pageNo'), 1, 'pageNo'),
            pageSize: integerOf(query.get('pageSize'), 20, 'pageSize'),
          })
        }, PAGE_DETAIL)
        .get('/detail', ({ request, context }) => {
          const query = new URL(request.url).searchParams
          return this.points.detail(
            assemblyOwnerText(request),
            visitTenantIdOf(context),
            requiredQuery(query.get('pointId'), 'pointId'),
          )
        }, DETAIL_DETAIL)
        .post('/save', ({ request, context, rawBody }) => {
          const owner = assemblyOwnerText(request)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          return this.points.save(owner, visitTenantIdOf(context), saveInputOf(body))
        }, SAVE_DETAIL)
        .post('/delete', ({ request, context, rawBody }) => {
          const owner = assemblyOwnerText(request)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          return this.points.remove(owner, visitTenantIdOf(context), requiredText(body, 'pointId'))
        }, DELETE_DETAIL)
        .post('/test', ({ request, context, rawBody }) => {
          const owner = assemblyOwnerText(request)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          return this.points.test(owner, visitTenantIdOf(context), {
            pointId: optionalText(body, 'pointId'),
            kind: optionalText(body, 'kind'),
            expression: body.expression,
            values: plainValues(body.values),
            baseline: plainValues(body.baseline),
            windowSeconds: optionalNumber(body, 'windowSeconds'),
            rateWindowSeconds: optionalNumber(body, 'rateWindowSeconds'),
            precision: optionalNumber(body, 'precision'),
            durationSeconds: optionalNumber(body, 'durationSeconds'),
          })
        }, TEST_DETAIL)
    return app })
  }
}

/**
 * 保存请求体 → 业务输入。
 *
 * `expression` 原样传下去，由业务层的 `parseComputedExpression()` 逐层校验：
 * 在这里做一层 `as` 只是把「未知形状」变成「看起来对」的假象。
 */
function saveInputOf(body: Record<string, unknown>): ComputedPointSaveInput {
  const kind = String(body.kind ?? '').trim().toUpperCase()
  if (!(COMPUTED_POINT_KINDS as readonly string[]).includes(kind)) {
    throw businessError(400, `不支持的计算类型：${String(body.kind)}`)
  }
  const deviceId = requiredText(body, 'deviceId')
  return {
    id: optionalText(body, 'id'),
    deviceId,
    key: requiredText(body, 'key'),
    title: requiredText(body, 'title'),
    kind: kind as ComputedPointKind,
    expression: body.expression as ComputedExpression,
    unit: optionalText(body, 'unit'),
    precision: optionalNumber(body, 'precision'),
    windowSeconds: optionalNumber(body, 'windowSeconds'),
    rateWindowSeconds: optionalNumber(body, 'rateWindowSeconds'),
    staleMillis: optionalNumber(body, 'staleMillis'),
    historyPrecision: optionalNumber(body, 'historyPrecision'),
    enabled: body.enabled === undefined ? true : body.enabled === true,
    expectedRevision: optionalText(body, 'expectedRevision'),
  }
}

function requiredText(body: Record<string, unknown>, field: string): string {
  const value = body[field]
  if (typeof value !== 'string' || value.trim() === '') {
    throw businessError(400, `请求参数 ${field} 不能为空`)
  }
  return value.trim()
}

function optionalText(body: Record<string, unknown>, field: string): string | null {
  const value = body[field]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw businessError(400, `请求参数 ${field} 格式错误`)
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function optionalNumber(body: Record<string, unknown>, field: string): number | null {
  const value = body[field]
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) throw businessError(400, `请求参数 ${field} 格式错误`)
  return parsed
}

/** 试算覆盖值 / 窗口起点值：只接受数值或 `null`，字符串数字按数字收，其余一律拒绝。 */
function plainValues(value: unknown): Readonly<Record<string, number | null>> | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw businessError(400, '请求参数 values 格式错误')
  const values: Record<string, number | null> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === null) {
      values[key] = null
      continue
    }
    const parsed = typeof item === 'number' ? item : Number(item)
    if (!Number.isFinite(parsed)) throw businessError(400, `试算值 ${key} 不是数字`)
    values[key] = parsed
  }
  return values
}

function requiredQuery(value: string | null, field: string): string {
  if (value === null || value.trim() === '') throw platformError('validation', `请求参数 ${field} 不能为空`)
  return value.trim()
}

function integerOf(value: string | null, fallback: number, field: string): number {
  if (value === null || value.trim() === '') return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed)) throw platformError('validation', `请求参数 ${field} 格式错误`)
  return parsed
}
