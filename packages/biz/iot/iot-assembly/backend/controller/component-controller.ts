/**
 * 组件库（`/iot/component`）的旧协议路由：一个 `RouteApp`，七个端点，
 * 与 Kotlin `IotComponentController.routeKey` 逐字一致。
 *
 * 鉴权只校验登录（`requirePrincipalOf`），与 Kotlin `CrudController` 一致；
 * 细粒度权限在菜单层。租户取 `visitTenantIdOf(context)`（访问租户优先、回落主体租户）。
 *
 * 路径段自己从 `request.url` 取而不是用 Elysia 的 `params`（见 scada-asset 路由
 * 文件头：`bun` 下 `%2F` 不解码、非法编码直接丢段）。
 */
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  requirePrincipalOf,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import { ComponentCatalogService } from '../service/component-catalog-service.ts'
import { visibleDrivers } from '../driver-catalog.ts'
import type { ComponentSaveInput, ModelPublishInput, ProtocolConfiguration } from '../model/component-model.ts'

const ROUTE_KEY = '/iot/component'

@Single(ApiController)
export class ComponentController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(ComponentCatalogService) private readonly service: ComponentCatalogService) {
    super()
    // 根端点必须写空串而不是 `'/'`：Elysia 把 `'/'` 注册成 `/iot/component/`，
    // 而旧协议适配器在分发前用 `routes` 表对请求路径做**精确**匹配（`matchRoute`），
    // 前端发的是 `/iot/component`（无尾斜杠）→ 在路由表阶段就被判 404，
    // 根本走不到 Elysia（它自己其实两种都匹配）。空串注册成 `/iot/component`，
    // 与 Kotlin `routeKey` + `get("/")` 的实际对外路径一致。
    this.routeApp = defineRouteApp<HttpContext>(ROUTE_KEY, (app: AnyElysia) => app
      .get('', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        return this.service.list(query.get('keyword'), visitTenantIdOf(context))
      })
      .get('/protocols', ({ context }) => {
        requirePrincipalOf(context)
        return { drivers: visibleDrivers() }
      })
      .get('/models', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        const keyword = query.get('keyword')
        const latestOnly = query.get('latestOnly') === 'true'
        const limit = optionalIntOf(query.get('limit')) ?? 500
        return this.service.models(keyword, latestOnly, limit, visitTenantIdOf(context))
      })
      .get('/models/:modelId', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.service.model(segmentOf(request, 4), visitTenantIdOf(context))
      })
      .post('/models', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        const body = jsonOf(rawBody, request)
        return this.service.publishModel(
          { key: requiredText(body, 'key'), document: requiredText(body, 'document') } satisfies ModelPublishInput,
          visitTenantIdOf(context),
        )
      })
      .post('', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        return this.service.save(saveInputOf(jsonOf(rawBody, request)), visitTenantIdOf(context))
      })
      .delete('/:id', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.service.remove(segmentOf(request, 3), visitTenantIdOf(context))
      }))
  }
}

// -------------------------------------------------------------------- helper

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/** 路径段下标（含 pathname 开头的空段）：`/iot/component/models/<id>` → 4，`/iot/component/<id>` → 3。 */
function segmentOf(request: Request, index: number): string {
  const raw = new URL(request.url).pathname.split('/')[index] ?? ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

function jsonOf(rawBody: string, request: Request): Readonly<Record<string, unknown>> {
  return receiveJsonBody(rawBody, request.headers.get('content-type'))
}

function requiredText(body: Readonly<Record<string, unknown>>, field: string): string {
  const value = body[field]
  if (typeof value === 'string' && value.length > 0) return value
  throw platformError('validation', `请求参数 ${field} 不能为空`)
}

function optionalIntOf(value: string | null): number | null {
  if (value === null || value.trim().length === 0) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}

/**
 * `POST /iot/component` 的入参；`id` 为空/draft 视作新建，`key` 前端传了也丢弃。
 *
 * 缺席用 `null` 而不是省略键：`ComponentSaveInput.id` 是 `string | null`
 * （`exactOptionalPropertyTypes` 下 `undefined` 与 `null` 不通用），而 service 侧
 * 判的是 `id !== undefined && id !== null && id.length > 0 && !id.startsWith('draft:')`
 * —— 给 `null` 与给 `undefined` 同样落进「新建」分支。
 */
function saveInputOf(body: Readonly<Record<string, unknown>>): ComponentSaveInput {
  const rawProtocol = body.protocol
  if (rawProtocol === null || typeof rawProtocol !== 'object' || Array.isArray(rawProtocol)) {
    throw platformError('validation', '请求参数 protocol 不能为空')
  }
  const protocol = rawProtocol as Record<string, unknown>
  const properties = Array.isArray(protocol.properties) ? protocol.properties : []
  return {
    id: typeof body.id === 'string' ? body.id : null,
    title: typeof body.title === 'string' ? body.title : null,
    modelId: requiredText(body, 'modelId'),
    protocol: {
      driverId: String(protocol.driverId ?? ''),
      protocolCode: String(protocol.protocolCode ?? ''),
      properties: properties.map((item) => {
        const point = (item !== null && typeof item === 'object' && !Array.isArray(item))
          ? item as Record<string, unknown>
          : {}
        return {
          key: String(point.key ?? ''),
          ...(typeof point.readAddress === 'string' ? { readAddress: point.readAddress } : {}),
          ...(typeof point.writeAddress === 'string' ? { writeAddress: point.writeAddress } : {}),
          scale: Number.isFinite(point.scale) ? Number(point.scale) : 1,
          offset: Number.isFinite(point.offset) ? Number(point.offset) : 0,
        }
      }),
    } satisfies ProtocolConfiguration,
  }
}
