/**
 * 「产品与设备」的旧协议路由：四个 `RouteApp`，分别对应四个 Kotlin Controller 的
 * `routeKey`：
 *
 * - `/iot/product`
 * - `/iot/device`
 * - `/iot/product-category`
 * - `/iot/device-category`
 *
 * ## 实现范围（前端实际调用为准）
 *
 * `IotDeviceService` 定义了 44 个方法，前端页面只调用 29 个（见调研）。这里实现
 * 那 29 个用到的端点；其余方法（如两个分类各自的 page 分页、六个 SIMPLE_LIST
 * 别名、`upsert` / `list-by-condition` / `delete-list`（产品/设备））**不注册**。
 * 它们打过来会由 `LegacyHttpApplication` 的统一 404 兜底回 `请求地址不存在`，
 * 而不是 200 空数据 —— 与迁移前「Kotlin 独占接口不存在」的表现一致。
 *
 * 前端唯一的 HTTP 实现是 `backend/http-service.ts`，所有取数都经它；没有页面
 * 直接发 HTTP。所以「实现 29 个端点」= 页面功能完整可用。
 *
 * ## 端点与鉴权
 *
 * 每个 handler 先 `requireLegacyPrincipal(context)`（匿名 401）—— 与 Kotlin
 * `CrudController` 一致。请求体走 `receiveJsonBody` + `rawBody`；查询参数走
 * `searchParamsOf(request)` + `system-api` 的 `legacy*` 一族，逐字复刻旧协议判据。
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
import {
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
} from '@zjarlin/system-api/backend'
import { AssetReadService, type CategoryTreeQuery } from '../service/asset-read.ts'
import { AssetWriteService } from '../service/asset-write.ts'
import type { AssetConditions } from '../model/asset-model.ts'

const PRODUCT_ROUTE_KEY = '/iot/product'
const DEVICE_ROUTE_KEY = '/iot/device'
const PRODUCT_CATEGORY_ROUTE_KEY = '/iot/product-category'
const DEVICE_CATEGORY_ROUTE_KEY = '/iot/device-category'

/**
 * 产品/设备/两个分类的四份路由装配类（`@Single()`，读写服务由容器注入）。
 *
 * 四个 `routeApp` 在这里一次建好，身份由下面四个 `@Single(ApiController)` 薄壳
 * 分别认领（`ApiController.routeKey` 是单个字符串）。宿主只写一句
 * `routeAppsOf(root.di.useAll(ApiController))`，不认识本包任何类名。
 */
@Single()
export class AssetRoutes {
  readonly productRouteApp: RouteApp<HttpContext>
  readonly deviceRouteApp: RouteApp<HttpContext>
  readonly productCategoryRouteApp: RouteApp<HttpContext>
  readonly deviceCategoryRouteApp: RouteApp<HttpContext>

  constructor(
    @inject(AssetReadService) private readonly read: AssetReadService,
    @inject(AssetWriteService) private readonly write: AssetWriteService,
  ) {
    this.productRouteApp = this.defineProductRoutes()
    this.deviceRouteApp = this.defineDeviceRoutes()
    this.productCategoryRouteApp = this.defineCategoryRoutes('product')
    this.deviceCategoryRouteApp = this.defineCategoryRoutes('device')
  }

  // ---------------------------------------------------------------- 产品

  private defineProductRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(PRODUCT_ROUTE_KEY, (app: AnyElysia) => app
      .get('/page', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        const pageNo = pageNoOf(query)
        const pageSize = pageSizeOf(query)
        return this.read.productPage(pageNo, pageSize, productConditionsOf(query), visitTenantIdOf(context))
      })
      .get('/get', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.read.productGet(identifierOf(request, 'id'), visitTenantIdOf(context))
      })
      .get('/simple-list', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.read.productSimpleList(
          productConditionsOf(searchParamsOf(request)), visitTenantIdOf(context),
        )
      })
      .post('/create', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        return this.write.createProduct(jsonOf(rawBody, request), visitTenantIdOf(context))
      })
      .put('/update', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        return this.write.updateProduct(jsonOf(rawBody, request))
      })
      .delete('/delete', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.write.deleteProducts([identifierOf(request, 'id')])
      }))
  }

  // ---------------------------------------------------------------- 设备

  private defineDeviceRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(DEVICE_ROUTE_KEY, (app: AnyElysia) => app
      .get('/page', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        const pageNo = pageNoOf(query)
        const pageSize = pageSizeOf(query)
        return this.read.devicePage(pageNo, pageSize, deviceConditionsOf(query), visitTenantIdOf(context))
      })
      .get('/get', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.read.deviceGet(identifierOf(request, 'id'), visitTenantIdOf(context))
      })
      .post('/create', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        return this.write.createDevice(jsonOf(rawBody, request), visitTenantIdOf(context))
      })
      .put('/update', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        return this.write.updateDevice(jsonOf(rawBody, request))
      })
      .delete('/delete', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.write.deleteDevices([identifierOf(request, 'id')])
      })
      // `/assembly/**`（含 apply-product）全部由 iot-assembly 的 `AssemblyController`
      // 挂在同一个 `/iot/device` routeKey 下实现；这里只负责设备目录 CRUD。
      )
  }

  // ---------------------------------------------------------------- 分类

  private defineCategoryRoutes(kind: 'product' | 'device'): RouteApp<HttpContext> {
    const routeKey = kind === 'product' ? PRODUCT_CATEGORY_ROUTE_KEY : DEVICE_CATEGORY_ROUTE_KEY
    return defineRouteApp<HttpContext>(routeKey, (app: AnyElysia) => {
      let configured = app
        .get('/tree', ({ context, request }) => {
          requirePrincipalOf(context)
          return this.read.categoryTree(kind, categoryTreeQueryOf(request))
        })
        .get('/get', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.categoryGet(kind, identifierOf(request, 'id'))
        })
        .post('/create', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.createCategory(kind, jsonOf(rawBody, request))
        })
        .put('/update', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.updateCategory(kind, jsonOf(rawBody, request))
        })
        .delete('/delete', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteCategories(kind, [identifierOf(request, 'id')])
        })
        .delete('/delete-list', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteCategories(kind, identifierListOf(request))
        })
        .put('/move', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          const body = jsonOf(rawBody, request)
          return this.write.move(kind, {
            sourceId: requiredText(body, 'sourceId'),
            targetId: requiredText(body, 'targetId'),
            dropType: dropTypeOf(body),
          })
        })
        .put('/change-parent', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          const body = jsonOf(rawBody, request)
          const parentValue = body.parentId
          return this.write.changeParent(kind, {
            nodeId: requiredText(body, 'nodeId'),
            parentId: parentValue === null || parentValue === undefined
              ? null
              : requiredText(body, 'parentId'),
          })
        })
      if (kind === 'device') {
        configured = configured.get('/simple-list', ({ context }) => {
          requirePrincipalOf(context)
          return this.read.deviceCategorySimpleList()
        })
      }
      return configured
    })
  }
}

// ------------------------------------------------------------------ 组件身份

/**
 * 四个前缀 = 四个 `routeKey`（与 Kotlin 的四个 Controller 逐字一致），所以身份
 * 拆成四个薄壳类。路由体只有一份（{@link AssetRoutes}），这里各自认领一条。
 *
 * `/iot/product` 与 `/iot/device` 同时被 `iot-assembly` 的
 * `AssemblyProductController` / `AssemblyDeviceController` 认领基址 ——
 * 子路径互不重叠（`/page|/get|/create|/update|/delete` vs `/assembly/**`），
 * `routeAppsOf()` 按**端点**判重，所以合法。
 */
@Single(ApiController)
export class ProductController extends ApiController {
  readonly routeKey = PRODUCT_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AssetRoutes) routes: AssetRoutes) {
    super()
    this.routeApp = routes.productRouteApp
  }
}

@Single(ApiController)
export class DeviceController extends ApiController {
  readonly routeKey = DEVICE_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AssetRoutes) routes: AssetRoutes) {
    super()
    this.routeApp = routes.deviceRouteApp
  }
}

@Single(ApiController)
export class ProductCategoryController extends ApiController {
  readonly routeKey = PRODUCT_CATEGORY_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AssetRoutes) routes: AssetRoutes) {
    super()
    this.routeApp = routes.productCategoryRouteApp
  }
}

@Single(ApiController)
export class DeviceCategoryController extends ApiController {
  readonly routeKey = DEVICE_CATEGORY_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AssetRoutes) routes: AssetRoutes) {
    super()
    this.routeApp = routes.deviceCategoryRouteApp
  }
}

// -------------------------------------------------------------------- 参数工具

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

function jsonOf(rawBody: string, request: Request): Readonly<Record<string, unknown>> {
  return receiveJsonBody(rawBody, request.headers.get('content-type'))
}

function identifierOf(request: Request, name = 'id'): string {
  return legacyIdentifier(legacySingleParameter(searchParamsOf(request), name), name)
}

/** `?ids=1,2`（前端 `ids.join(',')`）与重复的 `?ids=1&ids=2` 两种形状都收。 */
function identifierListOf(request: Request): readonly string[] {
  const query = searchParamsOf(request)
  const values = query.getAll('ids')
  if (values.length === 0) {
    // 借 legacyIdentifiers 抛「请求参数 ids 不能为空」，与 Kotlin 一致。
    return legacyIdentifiers(query, 'ids')
  }
  const expanded = values.flatMap((value) => value.split(',').filter((part) => part.length > 0))
  if (expanded.length === 0) {
    return []
  }
  // 逐个走 legacyIdentifier 的 bigint 校验（与 legacyIdentifiers 同一判据）。
  return expanded.map((value) => legacyIdentifier(value, 'ids'))
}

const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

function pageNoOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? DEFAULT_PAGE_NO
}

function pageSizeOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? DEFAULT_PAGE_SIZE
}

/** `MODEL:iotProduct` 的查询参数（只收契约里声明的）。 */
const PRODUCT_QUERY_PARAMETERS: readonly string[] = ['name', 'categoryId', 'model']
const DEVICE_QUERY_PARAMETERS: readonly string[] = [
  'deviceName', 'serialNumber', 'productId', 'categoryId', 'status',
]

function productConditionsOf(query: URLSearchParams): AssetConditions {
  return conditionsOf(query, PRODUCT_QUERY_PARAMETERS)
}

function deviceConditionsOf(query: URLSearchParams): AssetConditions {
  return conditionsOf(query, DEVICE_QUERY_PARAMETERS)
}

function conditionsOf(query: URLSearchParams, parameters: readonly string[]): AssetConditions {
  const conditions: Record<string, readonly string[]> = {}
  for (const parameter of parameters) {
    const value = legacySingleParameter(query, parameter)
    if (value !== null) {
      conditions[parameter] = [value]
    }
  }
  return conditions
}

/**
 * `GET …/tree` 的三个查询参数（Kotlin `GraphController.get("/tree")`）。
 *
 * - `keyword`：`val keyword: String? by call.queryParameters` —— 重复键是 400
 *   `请求参数 keyword 格式错误`，走 `legacySingleParameter` 的判据；
 * - `namespace`：同上；
 * - `nodeTypeFlow`：`val list: List<String>? by call.queryParameters` —— Ktor 收重复键，
 *   元素里再按逗号拆（Kotlin `toTree()` 自己 `flatMap { it.split(',') }`）。
 *   这里**两种形状都收**：`?nodeTypeFlow=A&nodeTypeFlow=B` 与 `?nodeTypeFlow=A,B`。
 */
function categoryTreeQueryOf(request: Request): CategoryTreeQuery {
  const query = searchParamsOf(request)
  const namespace = legacySingleParameter(query, 'namespace')
  const keyword = legacySingleParameter(query, 'keyword')
  const nodeTypeFlow = query.getAll('nodeTypeFlow')
  return {
    ...(namespace === null ? {} : { namespace }),
    ...(keyword === null ? {} : { keyword }),
    ...(nodeTypeFlow.length === 0 ? {} : { nodeTypeFlow }),
  }
}

function requiredText(body: Readonly<Record<string, unknown>>, field: string): string {
  const value = body[field]
  if (typeof value === 'string' && value.length > 0) return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  throw platformError('validation', `请求参数 ${field} 不能为空`)
}

function dropTypeOf(body: Readonly<Record<string, unknown>>): 'before' | 'after' | 'inner' {
  const value = body.dropType
  if (value === 'before' || value === 'after' || value === 'inner') return value
  throw platformError('validation', '请求参数 dropType 格式错误')
}
