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
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { genericSchemas, listCapabilities } from '../capability-catalog.ts'
import { BindingPageService } from '../service/binding-page-service.ts'
import { BindingWriteService, type BindingWriteInput } from '../service/binding-write-service.ts'

/** 四条前缀与 Kotlin 的四个 `routeKey` 逐字一致。 */
const DRIVER_ROUTE_KEY = '/iot/driver'
const DRIVER_BINDING_ROUTE_KEY = '/iot/driver-binding'
const THING_BINDING_ROUTE_KEY = '/iot/thing-binding'
const INGESTION_ROUTE_KEY = '/iot/ingestion'

/**
 * 协议接入十一条端点在接口库里的分栏。
 *
 * 四个前缀（`/iot/driver`、`/iot/{driver,thing}-binding`、`/iot/ingestion`）在页面上
 * 是**同一块面板**的四个接口组：前端 `HttpIotIngestionService.bootstrap()` 一次性并发
 * 取「能力 + 两类绑定 + 两份 schema」。按前缀分四栏会让接口库把一个面板拆成四块。
 */
const INGESTION_TAG = '协议接入'

/**
 * 协议接入端点的文档字段。
 *
 * 两条 `page` 是通用 CRUD 的分页语义，但对象名不是路径末段（`driver-binding` 直接拼
 * 进标题会得到「分页查询 driver-binding」），而且「驱动绑定 / 点位绑定」是
 * `iot_driver_binding` / `iot_thing_binding` 两表在页面上的实际叫法（「上报连接」与
 * 「字段映射」，见 `frontend/views/iot/ingestion/messages.ts` 的 `connection` /
 * `mapping`）—— 这里取**表名侧**的中文（驱动绑定 / 点位绑定），因为接口库是给
 * 调接口的人看的，不是给面板使用者看的。
 *
 * `create` / `update` / `delete` 与 `page` 是同一资源的两组端点，所以名词逐字相同。
 * `driver/capabilities` 与两份 schema 是静态清单读，与绑定无关，但同属这块面板。
 */
type IngestionOperation =
  | 'DRIVER_CAPABILITIES'
  | 'DRIVER_BINDING_PAGE' | 'DRIVER_BINDING_CREATE' | 'DRIVER_BINDING_UPDATE' | 'DRIVER_BINDING_DELETE'
  | 'THING_BINDING_PAGE' | 'THING_BINDING_CREATE' | 'THING_BINDING_UPDATE' | 'THING_BINDING_DELETE'
  | 'CONNECTION_SCHEMA' | 'BINDING_SCHEMA'

const INGESTION_DETAILS: Readonly<Record<IngestionOperation, LegacyRouteDetail>> = {
  DRIVER_CAPABILITIES: { summary: '查询协议编解码能力清单', tags: [INGESTION_TAG] },
  DRIVER_BINDING_PAGE: { summary: '分页查询驱动绑定', tags: [INGESTION_TAG] },
  DRIVER_BINDING_CREATE: { summary: '新建驱动绑定', tags: [INGESTION_TAG] },
  DRIVER_BINDING_UPDATE: { summary: '修改驱动绑定', tags: [INGESTION_TAG] },
  DRIVER_BINDING_DELETE: { summary: '删除驱动绑定', tags: [INGESTION_TAG] },
  THING_BINDING_PAGE: { summary: '分页查询点位绑定', tags: [INGESTION_TAG] },
  THING_BINDING_CREATE: { summary: '新建点位绑定', tags: [INGESTION_TAG] },
  THING_BINDING_UPDATE: { summary: '修改点位绑定', tags: [INGESTION_TAG] },
  THING_BINDING_DELETE: { summary: '删除点位绑定', tags: [INGESTION_TAG] },
  CONNECTION_SCHEMA: { summary: '查询连接绑定表单 schema', tags: [INGESTION_TAG] },
  BINDING_SCHEMA: { summary: '查询点位绑定表单 schema', tags: [INGESTION_TAG] },
}

/** 一类绑定（`kind`）的四个动词各取哪份文档字段；表在工厂外，按 `kind` 取词。 */
type BindingKind = 'connection' | 'thing'
type BindingVerb = 'page' | 'create' | 'update' | 'delete'

const BINDING_DETAILS: Readonly<Record<BindingKind, Readonly<Record<BindingVerb, LegacyRouteDetail>>>> = {
  connection: {
    page: INGESTION_DETAILS.DRIVER_BINDING_PAGE,
    create: INGESTION_DETAILS.DRIVER_BINDING_CREATE,
    update: INGESTION_DETAILS.DRIVER_BINDING_UPDATE,
    delete: INGESTION_DETAILS.DRIVER_BINDING_DELETE,
  },
  thing: {
    page: INGESTION_DETAILS.THING_BINDING_PAGE,
    create: INGESTION_DETAILS.THING_BINDING_CREATE,
    update: INGESTION_DETAILS.THING_BINDING_UPDATE,
    delete: INGESTION_DETAILS.THING_BINDING_DELETE,
  },
}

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
      }, { detail: INGESTION_DETAILS.DRIVER_CAPABILITIES }))

    this.driverBindingRouteApp = this.defineBindingRoutes(DRIVER_BINDING_ROUTE_KEY, 'connection')
    this.thingBindingRouteApp = this.defineBindingRoutes(THING_BINDING_ROUTE_KEY, 'thing')

    this.ingestionRouteApp = defineRouteApp<HttpContext>(INGESTION_ROUTE_KEY, (app: AnyElysia) => app
      .get('/connection-schema', ({ context }) => {
        requirePrincipalOf(context)
        return genericSchemas().connectionSchema
      }, { detail: INGESTION_DETAILS.CONNECTION_SCHEMA })
      .get('/binding-schema', ({ context }) => {
        requirePrincipalOf(context)
        return genericSchemas().bindingSchema
      }, { detail: INGESTION_DETAILS.BINDING_SCHEMA }))
  }

  /**
   * 两类 binding 共用同一组动词：分页读（ownerNodeId 过滤）+ 创建/更新/逻辑删除。
   * Kotlin 的 `/create|/update|/delete` 来自通用 CrudController，这里补齐同一契约，
   * 否则「上报接入」面板保存会 404、两表永远为空。
   */
  private defineBindingRoutes(routeKey: string, kind: BindingKind): RouteApp<HttpContext> {
    // 一份词表喂工厂的两条链（驱动绑定 / 点位绑定）：写成字面量常量会让点位绑定的
    // 四条标题全叫「驱动绑定」，而编译不报错。
    const details = BINDING_DETAILS[kind]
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
      }, { detail: details.page })
      .post('/create', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        const body = bodyOf(rawBody, request.headers.get('content-type'))
        return this.writes.create(kind, body, visitTenantIdOf(context))
      }, { detail: details.create })
      .put('/update', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        const body = bodyOf(rawBody, request.headers.get('content-type'))
        return this.writes.update(kind, body, visitTenantIdOf(context))
      }, { detail: details.update })
      .delete('/delete', ({ request, context }) => {
        requirePrincipalOf(context)
        const id = searchParamsOf(request).get('id')
        if (id === null || id.trim().length === 0) throw platformError('validation', '缺少 id')
        return this.writes.delete(kind, id, visitTenantIdOf(context))
      }, { detail: details.delete }))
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
