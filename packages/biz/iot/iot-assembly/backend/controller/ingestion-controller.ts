/**
 * 协议接入面板的四条路由组：`/iot/driver`、`/iot/driver-binding`、
 * `/iot/thing-binding`、`/iot/ingestion`。
 *
 * Kotlin 侧它们分属 `DriverController`、`IotDriverBindingController` /
 * `IotThingBindingController`（通用 CrudController）与 `ThingModelIngestionController`。
 * 前端 `HttpIotIngestionService.bootstrap()` 一次性并发取 capabilities + 两类绑定
 * + 两份通用 schema，所以这里把四个前缀集中在一个装配单元里注册。
 *
 * 两类 binding 除分页读外还补 `/create` / `/update` / `/delete`：Kotlin 的通用
 * CrudController 有这三条，TS 宿主此前只注册 `/page`，导致上报接入面板保存 404、
 * 两表始终为空。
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
import { genericSchemas, listCapabilities } from '../capability-catalog.ts'
import { BindingPageService } from '../service/binding-page-service.ts'
import { BindingWriteService, type BindingWriteInput } from '../service/binding-write-service.ts'

/** 四条前缀与 Kotlin 的四个 `routeKey` 逐字一致。 */
const DRIVER_ROUTE_KEY = '/iot/driver'
const DRIVER_BINDING_ROUTE_KEY = '/iot/driver-binding'
const THING_BINDING_ROUTE_KEY = '/iot/thing-binding'
const INGESTION_ROUTE_KEY = '/iot/ingestion'

@Single()
export class IngestionRoutes {
  readonly driverRouteApp: RouteApp<HttpContext>
  readonly driverBindingRouteApp: RouteApp<HttpContext>
  readonly thingBindingRouteApp: RouteApp<HttpContext>
  readonly ingestionRouteApp: RouteApp<HttpContext>

  constructor(
    @inject(BindingPageService) private readonly bindings: BindingPageService,
    @inject(BindingWriteService) private readonly writes: BindingWriteService,
  ) {
    this.driverRouteApp = defineRouteApp<HttpContext>(DRIVER_ROUTE_KEY, (app: AnyElysia) => app
      .get('/capabilities', ({ context }) => {
        requirePrincipalOf(context)
        return listCapabilities()
      }))

    this.driverBindingRouteApp = this.defineBindingRoutes(DRIVER_BINDING_ROUTE_KEY, 'connection')
    this.thingBindingRouteApp = this.defineBindingRoutes(THING_BINDING_ROUTE_KEY, 'thing')

    this.ingestionRouteApp = defineRouteApp<HttpContext>(INGESTION_ROUTE_KEY, (app: AnyElysia) => app
      .get('/connection-schema', ({ context }) => {
        requirePrincipalOf(context)
        return genericSchemas().connectionSchema
      })
      .get('/binding-schema', ({ context }) => {
        requirePrincipalOf(context)
        return genericSchemas().bindingSchema
      }))
  }

  /**
   * 两类 binding 共用同一组动词：分页读（ownerNodeId 过滤）+ 创建/更新/逻辑删除。
   * Kotlin 的 `/create|/update|/delete` 来自通用 CrudController，这里补齐同一契约，
   * 否则「上报接入」面板保存会 404、两表永远为空。
   */
  private defineBindingRoutes(routeKey: string, kind: 'connection' | 'thing'): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(routeKey, (app: AnyElysia) => app
      .get('/page', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        const page = {
          pageNo: optionalIntOf(query.get('pageNo')),
          pageSize: optionalIntOf(query.get('pageSize')),
          ownerNodeId: query.get('ownerNodeId'),
        }
        return kind === 'connection'
          ? this.bindings.driverPage(page, visitTenantIdOf(context))
          : this.bindings.thingPage(page, visitTenantIdOf(context))
      })
      .post('/create', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        const body = bodyOf(rawBody, request.headers.get('content-type'))
        return this.writes.create(kind, body, visitTenantIdOf(context))
      })
      .put('/update', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        const body = bodyOf(rawBody, request.headers.get('content-type'))
        return this.writes.update(kind, body, visitTenantIdOf(context))
      })
      .delete('/delete', ({ request, context }) => {
        requirePrincipalOf(context)
        const id = searchParamsOf(request).get('id')
        if (id === null || id.trim().length === 0) throw platformError('validation', '缺少 id')
        return this.writes.delete(kind, id, visitTenantIdOf(context))
      }))
  }
}

// ------------------------------------------------------------------ 组件身份

/**
 * 四条前缀 = 四个 `routeKey`，所以身份拆成四个薄壳类（{@link ApiController}
 * 只持一个 `routeKey`）。路由体由 {@link IngestionRoutes} 一次建好，
 * 这里各自认领一句话 —— 与 `system-message` 的多 Controller 同一形态。
 *
 * 四个前缀都与已迁模块**不重叠**（`/iot/driver` / `/iot/driver-binding` /
 * `/iot/thing-binding` / `/iot/ingestion`），`routeAppsOf()` 的端点冲突检测因此不会误报。
 */
@Single(ApiController)
export class DriverController extends ApiController {
  readonly routeKey = DRIVER_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(IngestionRoutes) routes: IngestionRoutes) {
    super()
    this.routeApp = routes.driverRouteApp
  }
}

@Single(ApiController)
export class DriverBindingController extends ApiController {
  readonly routeKey = DRIVER_BINDING_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(IngestionRoutes) routes: IngestionRoutes) {
    super()
    this.routeApp = routes.driverBindingRouteApp
  }
}

@Single(ApiController)
export class ThingBindingController extends ApiController {
  readonly routeKey = THING_BINDING_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(IngestionRoutes) routes: IngestionRoutes) {
    super()
    this.routeApp = routes.thingBindingRouteApp
  }
}

@Single(ApiController)
export class IngestionApiController extends ApiController {
  readonly routeKey = INGESTION_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(IngestionRoutes) routes: IngestionRoutes) {
    super()
    this.routeApp = routes.ingestionRouteApp
  }
}

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/** `receiveJsonBody` 已做 JSON 解析与错误包装，这里只收窄成写入 payload。 */
function bodyOf(rawBody: string, contentType: string | null): BindingWriteInput {
  return receiveJsonBody(rawBody, contentType) as unknown as BindingWriteInput
}

function optionalIntOf(value: string | null): number | null {
  if (value === null || value.trim().length === 0) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}
