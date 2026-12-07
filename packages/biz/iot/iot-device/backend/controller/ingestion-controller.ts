/**
 * 协议接入面板的三条路由组：`/iot/driver-binding`、`/iot/thing-binding`、
 * `/iot/ingestion`。
 *
 * Kotlin 侧它们分属 `IotDriverBindingController` / `IotThingBindingController`
 * （通用 CrudController）与 `ThingModelIngestionController`。前端
 * `HttpIotIngestionService.bootstrap()` 一次性并发取 capabilities + 两类绑定
 * + 两份通用 schema；接入面板的预览按钮再分别调用 `decode-preview` /
 * `encode-preview`。这里把三个前缀集中在一个装配单元里注册。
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
import { ApiController, defineRouteApp, receiveJsonBody, type AnyElysia, type RouteApp } from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { parseJsonWithNumberSources } from '@zjarlin/json-kit/shared'
import {
  legacyIdentifier,
  legacyOptionalInt,
  legacySingleParameter,
  type LegacyRouteDetail,
} from '@zjarlin/system-api/backend'
import { genericSchemas } from '@zjarlin/iot-driver-ui/backend/catalog'
import { BindingPageService } from '../service/binding-page-service.ts'
import {
  IngestionPreviewService,
  type IngestionPreviewBody,
  type IngestionPreviewMode,
} from '../service/ingestion-preview-service.ts'
import { IngestionConfigValidationService } from '../service/ingestion-config-validation-service.ts'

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
 * ## 写侧三条的文档元数据不在这里
 *
 * `/create` / `/update` / `/delete` 由 `system-contract-crud` 的契约 CRUD 注册，
 * 它们的 `summary` / `tags` 也由那边按契约的 `displayName` 生成（`crudDetailOf`）。
 * 本文件只留 `/page` 一条 + 两条 schema —— 写完侧那一份会在接口库里凭空多出
 * 三对「同一路径两份文档」（`routeAppsOf()` 的端点判据会先拦下来）。
 */
type IngestionOperation =
  | 'DRIVER_BINDING_PAGE'
  | 'THING_BINDING_PAGE'
  | 'CONNECTION_SCHEMA' | 'BINDING_SCHEMA' | 'CONFIG_VALIDATE'
  | 'DECODE_PREVIEW' | 'ENCODE_PREVIEW'

const INGESTION_DETAILS: Readonly<Record<IngestionOperation, LegacyRouteDetail>> = {
  DRIVER_BINDING_PAGE: { summary: '分页查询驱动绑定', tags: [INGESTION_TAG] },
  THING_BINDING_PAGE: { summary: '分页查询点位绑定', tags: [INGESTION_TAG] },
  CONNECTION_SCHEMA: { summary: '查询连接绑定表单 schema', tags: [INGESTION_TAG] },
  BINDING_SCHEMA: { summary: '查询点位绑定表单 schema', tags: [INGESTION_TAG] },
  CONFIG_VALIDATE: { summary: '校验协议接入配置', tags: [INGESTION_TAG] },
  DECODE_PREVIEW: { summary: '解码协议报文预览', tags: [INGESTION_TAG] },
  ENCODE_PREVIEW: { summary: '编码协议报文预览', tags: [INGESTION_TAG] },
}

/** 一类绑定（`kind`）的分页文档字段；表在工厂外，按 `kind` 取词。 */
type BindingKind = 'connection' | 'thing'

const BINDING_DETAILS: Readonly<Record<BindingKind, LegacyRouteDetail>> = {
  connection: INGESTION_DETAILS.DRIVER_BINDING_PAGE,
  thing: INGESTION_DETAILS.THING_BINDING_PAGE,
}

@Single()
export class IngestionRoutes {
  readonly driverBindingRouteApp: RouteApp<HttpContext>
  readonly thingBindingRouteApp: RouteApp<HttpContext>
  readonly ingestionRouteApp: RouteApp<HttpContext>

  constructor(
    @inject(BindingPageService) private readonly bindings: BindingPageService,
    @inject(IngestionPreviewService) private readonly preview: IngestionPreviewService,
    @inject(IngestionConfigValidationService) private readonly configValidation: IngestionConfigValidationService,
  ) {
    this.driverBindingRouteApp = this.defineBindingRoutes(DRIVER_BINDING_ROUTE_KEY, 'connection')
    this.thingBindingRouteApp = this.defineBindingRoutes(THING_BINDING_ROUTE_KEY, 'thing')

    this.ingestionRouteApp = defineRouteApp<HttpContext>(INGESTION_ROUTE_KEY, (app: AnyElysia) => app
      .get('/connection-schema', () => {
        return genericSchemas().connectionSchema
      }, { detail: INGESTION_DETAILS.CONNECTION_SCHEMA })
      .get('/binding-schema', () => {
        return genericSchemas().bindingSchema
      }, { detail: INGESTION_DETAILS.BINDING_SCHEMA })
      .post('/config/validate', ({ rawBody, request }) => {
        // 先按 `call.receive<T>()` 的判据过一遍通道（Content-Type / 空体 / 顶层形状），
        // 再用保真解析拿「值 + 数字 token 原文」。两步必须是**同一次**解析的产物：
        // `1.0` 与 `19 位整数` 的差别只在原文里，朴素解析已经把它抹掉。
        receiveJsonBody(rawBody, request.headers.get('content-type'))
        const parsed = parseJsonWithNumberSources(rawBody)
        const body = parsed.value as Readonly<Record<string, unknown>>
        return this.configValidation.validate(this.configValidation.inputOf(body, parsed.sources))
      }, { detail: INGESTION_DETAILS.CONFIG_VALIDATE })
      .post('/decode-preview', ({ rawBody, request }) => this.previewRequest('decode', rawBody, request), {
        detail: INGESTION_DETAILS.DECODE_PREVIEW,
      })
      .post('/encode-preview', ({ rawBody, request }) => this.previewRequest('encode', rawBody, request), {
        detail: INGESTION_DETAILS.ENCODE_PREVIEW,
      }))
  }

  /**
   * JSON 预览端点共用入口。
   *
   * `receiveJsonBody()` 先按 `call.receive<T>()` 的判据判 Content-Type、空体与
   * 顶层形状；随后 `parseJsonWithNumberSources()` 再解一次原文，并同时交回
   * 「值」与「数字原文索引」。后者必须来自**同一棵树** —— 拿首次解析的值去查
   * 第二次解析的 `WeakMap` 永远查不到，`qos: 1.0` 与 19 位整数都会退回旧值。
   */
  private previewRequest(mode: IngestionPreviewMode, rawBody: string, request: Request): unknown {
    receiveJsonBody(rawBody, request.headers.get('content-type'))
    const parsed = parseJsonWithNumberSources(rawBody)
    const input: IngestionPreviewBody = {
      body: parsed.value as Readonly<Record<string, unknown>>,
      sources: parsed.sources,
    }
    return this.preview.preview(mode, input)
  }

  /**
   * 两类 binding 的**分页读**：`ownerNodeId` 过滤 + 与 Kotlin `PersistentCrudOperations.page`
   * 逐条对齐的分页边界（见 `binding-page-service.ts`）。
   *
   * 写侧三条（`/create` / `/update` / `/delete`）由 `system-contract-crud` 的契约
   * CRUD 接管，本方法只注册 `/page` —— 那一条的判据与通用 `page` **不同**
   * （两个模型都按 `ownerNodeId` 过滤，而 thing-binding 的契约 `queryFields`
   * 是空的），所以不能交给通用实现。
   */
  private defineBindingRoutes(routeKey: string, kind: BindingKind): RouteApp<HttpContext> {
    // 一份词表喂工厂的两条链（驱动绑定 / 点位绑定）：写成字面量常量会让点位绑定的
    // 标题也叫「驱动绑定」，而编译不报错。
    const detail = BINDING_DETAILS[kind]
    return defineRouteApp<HttpContext>(routeKey, (app: AnyElysia) => app
      .get('/page', ({ request, context }) => {
        const query = searchParamsOf(request)
        /**
         * `pageNo` / `pageSize` 走 `legacyOptionalInt()`，**不是** `Number()`。
         *
         * 判据来自 JVM 实测（48099）：`?pageNo=abc` 是 `400 请求参数 pageNo 格式错误`，
         * `?pageSize=abc` 同理。上一版用 `Number()` + `Number.isFinite` 把它们静默
         * 吞成「没传」—— 于是 `?pageNo=abc` 回全量首页而不是 400，而这类请求正是
         * 前端拼参数出错时的形状（「筛选没生效」没有人会去看）。
         */
        const page = {
          pageNo: legacyOptionalInt(query.get('pageNo'), 'pageNo'),
          pageSize: legacyOptionalInt(query.get('pageSize'), 'pageSize'),
          ownerNodeId: query.get('ownerNodeId'),
        }
        return kind === 'connection'
          ? this.bindings.driverPage(page, visitTenantIdOf(context))
          : this.bindings.thingPage(page, visitTenantIdOf(context))
      }, { detail })
      // `/create` / `/update` / `/delete` 三条**不在这里**：它们由
      // `@zjarlin/system-contract-crud` 的契约 CRUD 按同一个契约接管
      // （`HANDLED_ELSEWHERE` 里只留了 `/page`）。JVM 上它们也是同一个
      // `PersistentCrudOperations`，与其余 16 个模型的写侧逐字同构 ——
      // 手写一份等于把「强转 → 契约校验 → 拦截器 → modifiedEntity」整套判据
      // 抄第二遍。契约说不出来的那一层（能力清单校验、轮询配置校验）在
      // `backend/rule/binding-write-rules.ts` 的贡献点里。
    )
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
