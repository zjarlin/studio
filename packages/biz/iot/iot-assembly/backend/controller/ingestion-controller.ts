/**
 * 协议接入面板的三条路由组：`/iot/driver-binding`、`/iot/thing-binding`、
 * `/iot/ingestion`。
 *
 * Kotlin 侧它们分属 `IotDriverBindingController` / `IotThingBindingController`
 * （通用 CrudController）与 `ThingModelIngestionController`。前端
 * `HttpIotIngestionService.bootstrap()` 一次性并发取 capabilities + 两类绑定
 * + 两份通用 schema，所以这里把三个前缀集中在一个装配单元里注册。
 *
 * ## `/iot/driver` 不在本文件（拆包后）
 *
 * 驱动目录与能力清单是**驱动域**的数据（生产者是 `@zjarlin/iot-driver-ui`），
 * 端点随数据一起搬到了 `iot-driver/backend/controller/driver-controller.ts`。
 * 本文件此前也注册 `GET /iot/driver/capabilities`，那是拆包期的过渡态：两份实现
 * 同时存在，`routeAppsOf()` 的端点冲突检测会直接把启动打死（同一条路径两个属主）。
 *
 * 两类 binding 除分页读外还补 `/create` / `/update` / `/delete`：Kotlin 的通用
 * CrudController 有这三条，TS 宿主此前只注册 `/page`，导致上报接入面板保存 404、
 * 两表始终为空。
 */
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import { legacyIdentifier, legacySingleParameter, type LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { genericSchemas } from '@zjarlin/iot-driver-ui/backend/catalog'
import { BindingPageService } from '../service/binding-page-service.ts'
import { BindingWriteService, type BindingWriteInput } from '../service/binding-write-service.ts'

/** 三条前缀与 Kotlin 的对应 `routeKey` 逐字一致。 */
const DRIVER_BINDING_ROUTE_KEY = '/iot/driver-binding'
const THING_BINDING_ROUTE_KEY = '/iot/thing-binding'
const INGESTION_ROUTE_KEY = '/iot/ingestion'

/**
 * 协议接入十条端点在接口库里的分栏。
 *
 * 三个前缀（`/iot/{driver,thing}-binding`、`/iot/ingestion`）在页面上是**同一块面板**
 * 的三个接口组：前端 `HttpIotIngestionService.bootstrap()` 一次性并发取「能力 +
 * 两类绑定 + 两份 schema」。按前缀分栏会让接口库把一个面板拆成几块，所以共用一个
 * 中文栏目。
 *
 * 能力清单本身（`/iot/driver/capabilities`）已随驱动域搬走，它在接口库里落在
 * 「驱动程序」那一栏 —— 那是驱动包的端点，与本面板的写侧不是同一件事。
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
  | 'DRIVER_BINDING_PAGE' | 'DRIVER_BINDING_CREATE' | 'DRIVER_BINDING_UPDATE' | 'DRIVER_BINDING_DELETE'
  | 'THING_BINDING_PAGE' | 'THING_BINDING_CREATE' | 'THING_BINDING_UPDATE' | 'THING_BINDING_DELETE'
  | 'CONNECTION_SCHEMA' | 'BINDING_SCHEMA'

const INGESTION_DETAILS: Readonly<Record<IngestionOperation, LegacyRouteDetail>> = {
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
  readonly driverBindingRouteApp: RouteApp<HttpContext>
  readonly thingBindingRouteApp: RouteApp<HttpContext>
  readonly ingestionRouteApp: RouteApp<HttpContext>

  constructor(
    @inject(BindingPageService) private readonly bindings: BindingPageService,
    @inject(BindingWriteService) private readonly writes: BindingWriteService,
  ) {
    this.driverBindingRouteApp = this.defineBindingRoutes(DRIVER_BINDING_ROUTE_KEY, 'connection')
    this.thingBindingRouteApp = this.defineBindingRoutes(THING_BINDING_ROUTE_KEY, 'thing')

    this.ingestionRouteApp = defineRouteApp<HttpContext>(INGESTION_ROUTE_KEY, (app: AnyElysia) => app
      .get('/connection-schema', () => {
        return genericSchemas().connectionSchema
      }, { detail: INGESTION_DETAILS.CONNECTION_SCHEMA })
      .get('/binding-schema', () => {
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
        const body = bodyOf(rawBody, request.headers.get('content-type'))
        return this.writes.create(kind, body, visitTenantIdOf(context))
      }, { detail: details.create })
      .put('/update', ({ context, rawBody, request }) => {
        const body = bodyOf(rawBody, request.headers.get('content-type'))
        return this.writes.update(kind, body, visitTenantIdOf(context))
      }, { detail: details.update })
      .delete('/delete', ({ request, context }) => {
        // Kotlin 这一行是 `val id: Long by call.queryParameters` —— 走 Ktor 的
        // **委托**，不是 `queryParameters["id"]` 的宽松读法。两档文案与全仓其余
        // `get?id=` 端点同源（{@link legacySingleParameter} + {@link legacyIdentifier}）：
        //
        // | 请求 | JVM（`:48098` 实测） |
        // | --- | --- |
        // | 不带 `id` | 400 `请求参数 id 不能为空` |
        // | `?id=`（空串）| 400 `请求参数 id 格式错误` |
        // | `?id=abc` / `?id=1.0` / 越 int64 | 400 `请求参数 id 格式错误` |
        // | `?id=1&id=2`（重复键）| 400 `请求参数 id 格式错误` |
        //
        // 修前这里一句 `缺少 id` 吞掉五档，「空串」与「没这个键」被合成同一句话 ——
        // 而前端拿这两句分不同提示（拼错 URL vs 没选行）。另外返回值要的是
        // **十进制串**：`legacyIdentifier` 收 `+16` 回 `16`，与 Kotlin 的
        // `toLong()` 同口径；直接透传原文会让 `?id=%2B16` 在等值比较里查不到行。
        const id = legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id'), 'id')
        return this.writes.delete(kind, id, visitTenantIdOf(context))
      }, { detail: details.delete }))
  }
}

// ------------------------------------------------------------------ 组件身份

/**
 * 三条前缀 = 三个 `routeKey`，所以身份拆成三个薄壳类（{@link ApiController}
 * 只持一个 `routeKey`）。路由体由 {@link IngestionRoutes} 一次建好，
 * 这里各自认领一句话 —— 与 `system-message` 的多 Controller 同一形态。
 *
 * 三条前缀都与已迁模块**不重叠**（`/iot/driver-binding` / `/iot/thing-binding` /
 * `/iot/ingestion`），`routeAppsOf()` 的端点冲突检测因此不会误报。`/iot/driver`
 * 由驱动包的 `DriverController` 独占。
 */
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
