/**
 * IoT 产品、设备与分类的 Elysia 路由装配。
 *
 * 业务逻辑全部在 `service/`（读侧 `GrmAssetReadService`、写侧 `GrmAssetWriteService`、
 * Excel 三条 `AssetExcelService`）；路由只做**参数解析 + 鉴权 + 转发**，
 * 与 Kotlin 侧的 `CrudController` / `GraphController` / `ExcelController` 三件套同构。
 *
 * ## 端点表（四组基址，逐格对齐 JVM 匿名矩阵）
 *
 * | 端点 | 产品 / 设备 | 两个分类 |
 * | --- | --- | --- |
 * | `page` `get` 六个 `SIMPLE_LIST` 别名 | 有 | 有 |
 * | `POST list-by-condition` | 有 | 有 |
 * | `create` `upsert` `update` `delete` `delete-list` | 有 | 有 |
 * | `tree` `graph` | 有 | 有 |
 * | `move` `change-parent` | 有 | 有 |
 * | `export-excel` `get-import-template` `import` | 有 | **没有**（`404\|404`） |
 *
 * `breadcrumb` 与 `update-status` 在**四组**上都不存在（`404|404`）—— 不要因为
 * `/system/post` 有它们就顺手补：多注册一条会让匿名探测从 404 变成 401，等于向
 * 未授权方泄露端点存在。
 *
 * ## 每族的路由数（矩阵逐条守）
 *
 * 产品 / 设备各 **21** 条、两个分类各 **18** 条，四组合计 78 条相对路径；
 * 加上 `KIND` 派生的方法维度，匿名矩阵里是 92 行（每组基址本身 4 行 + 端点 88 行）。
 *
 * ## `move` / `change-parent` 是**四组都有**的
 *
 * 产品与设备上它们走的是「同一棵树」（`base_node_relation` 的 `contains` 边），
 * 分类上同理；但**只有产品分类有 `sort` 列**，所以设备分类的 `before` / `after`
 * 会回 `400 当前图节点未配置排序字段`（实测）。这条判据在写侧，不在路由。
 *
 * ## Excel 三条为什么挂在产品/设备而不是分类
 *
 * 契约里只有 `iotProduct` / `iotDevice` 有 `excel` 段（两个分类的 `excel` 是 `null`），
 * 而 `ExcelController` 的注册判据就是「契约里有没有这一段」。
 *
 * 两个开关各出现一次，一条都不多不少：`export-excel` / `get-import-template` 是
 * **二进制响应**（`detail.rawResponse`），`import` 是**原始字节请求体**（`detail.rawBody`）。
 * 这三个开关写错位置的症状不是报错，是响应体被多包一层 JSON 信封（或反序列化 400）。
 */
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  receiveTextBody,
  requirePrincipalOf,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  excelExportConditionsOf,
  excelFileResponse,
  excelUploadOf,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  withExcelValidation,
} from '@zjarlin/system-api/backend'
import { GrmAssetReadService } from '../service/grm-asset-read.ts'
import { GrmAssetWriteService } from '../service/grm-asset-write.ts'
import { AssetExcelService } from '../service/asset-excel.ts'
import type {
  AssetConditions,
  GraphQuery,
  GraphTreeQuery,
  TreeMoveInput,
  TreeParentInput,
} from '../model/asset-model.ts'

const PRODUCT_ROUTE_KEY = '/iot/product'
const DEVICE_ROUTE_KEY = '/iot/device'
const PRODUCT_CATEGORY_ROUTE_KEY = '/iot/product-category'
const DEVICE_CATEGORY_ROUTE_KEY = '/iot/device-category'

/**
 * 六个 `SIMPLE_LIST` 别名（Kotlin `SIMPLE_LIST_PATHS`），顺序逐字照抄。
 *
 * 循环注册而不是抄六遍：那六条在 Kotlin 里是同一个 lambda，手抄之后「改了一处
 * 漏了五处」不会报错、只会让某个别名悄悄走旧逻辑。`app.routes` 反查出来的仍是
 * 六条独立路由（Elysia 按 `(方法, 完整路径)` 登记），所以对外端点表与手写一致。
 */
const SIMPLE_ALIASES = [
  '/simple-list', '/list', '/list-all', '/list-by-condition', '/list-simple', '/list-all-simple',
] as const

/** 四组基址共用的「路由 + Controller」装配。 */
@Single()
export class AssetRoutes {
  readonly productRouteApp: RouteApp<HttpContext>
  readonly deviceRouteApp: RouteApp<HttpContext>
  readonly productCategoryRouteApp: RouteApp<HttpContext>
  readonly deviceCategoryRouteApp: RouteApp<HttpContext>

  constructor(
    @inject(GrmAssetReadService) private readonly read: GrmAssetReadService,
    @inject(GrmAssetWriteService) private readonly write: GrmAssetWriteService,
    @inject(AssetExcelService) private readonly excel: AssetExcelService,
  ) {
    this.productRouteApp = this.defineProductRoutes()
    this.deviceRouteApp = this.defineDeviceRoutes()
    this.productCategoryRouteApp = this.defineCategoryRoutes('product')
    this.deviceCategoryRouteApp = this.defineCategoryRoutes('device')
  }

  private defineProductRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(PRODUCT_ROUTE_KEY, (initial: AnyElysia) => {
      let app = initial
        // `page` 的判据顺序就是 Kotlin 的逐行顺序：`pageNo` → `pageSize` → 条件。
        // **不要**内联进调用：`?pageSize=2147483648` 在 JVM 上回
        // `请求参数 pageSize 格式错误`，内联后实参顺序变成「条件在前」，文案就换了。
        .get('/page', ({ request, context }) => {
          requirePrincipalOf(context)
          const query = searchParamsOf(request)
          const pageNo = pageNoOf(query)
          const pageSize = pageSizeOf(query)
          return this.read.productPage(pageNo, pageSize, productConditionsOf(query), visitTenantIdOf(context))
        })
        .get('/get', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.productGet(identifierOf(request), visitTenantIdOf(context))
        })
        // `POST list-by-condition` 是**读**：Kotlin 走 `receiveOptionalCrudEntity`
        // = `receiveText()` + `readValue`，判据宽容（空体 / `null` / 坏
        // `Content-Type` 都能进），**不是**写侧那条严格的 `receiveJsonBody`。
        .post('/list-by-condition', ({ rawBody, context }) => {
          requirePrincipalOf(context)
          return this.read.productListByCondition(receiveTextBody(rawBody), visitTenantIdOf(context))
        })
        // 写侧：先鉴权、再读请求体 —— 无令牌 + 坏 JSON 在 JVM 上是 401 不是 400。
        .post('/create', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.createProduct(context, jsonOf(rawBody, request))
        })
        .post('/upsert', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.upsertProduct(context, jsonOf(rawBody, request))
        })
        .put('/update', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.updateProduct(context, jsonOf(rawBody, request))
        })
        .delete('/delete', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteProducts([identifierOf(request)])
        })
        .delete('/delete-list', ({ request, context }) => {
          requirePrincipalOf(context)
          // `?ids=1,2` 在 JVM 上是 **400**（`List<Long>` 的每个取值各转一个 Long，
          // 逗号不是分隔符），只有 `?ids=1&ids=2` 合法。前端的
          // `deleteXxxList()` 正是 `ids.join(',')` —— 补一层逗号切分就等于悄悄修掉
          // 一个前端 bug，而迁移的判据是「同一请求两端同结果」。
          return this.write.deleteProducts(identifierListOf(request))
        })
        .get('/tree', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.tree('product', treeQueryOf(request, visitTenantIdOf(context)))
        })
        .get('/graph', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.graph('product', graphQueryOf(request, visitTenantIdOf(context)))
        })
        .put('/move', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.moveProduct(moveInputOf(jsonOf(rawBody, request)))
        })
        .put('/change-parent', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.changeParentProduct(parentInputOf(jsonOf(rawBody, request)))
        })
        // ③ Excel 三条：两条二进制响应、一条原始字节请求体。
        .get(
          '/export-excel',
          async ({ request, context }) => {
            requirePrincipalOf(context)
            const file = await this.excel.exportProduct(
              excelExportConditionsOf(searchParamsOf(request)),
              visitTenantIdOf(context),
            )
            return excelFileResponse(file)
          },
          { detail: { rawResponse: true } },
        )
        .get(
          '/get-import-template',
          async ({ context }) => {
            requirePrincipalOf(context)
            return excelFileResponse(await this.excel.productImportTemplate())
          },
          { detail: { rawResponse: true } },
        )
        .post(
          '/import',
          async ({ rawBytes, request, context }) => {
            requirePrincipalOf(context)
            const upload = excelUploadOf(rawBytes, request)
            // `ExcelValidationError` → 400（其余异常照旧 500）：不翻的话
            // 「表头不匹配 / 缺必填 / 强转失败 / 解析失败」会一路冒成
            // `500 服务器内部错误`，而 JVM 是 400 加一句具体文案。
            return await withExcelValidation(
              () => this.excel.importProduct(upload.bytes, upload.updateSupport, context),
            )
          },
          { detail: { rawBody: true } },
        )
      for (const alias of SIMPLE_ALIASES) {
        app = app.get(alias, ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.productSimpleList(productConditionsOf(searchParamsOf(request)), visitTenantIdOf(context))
        })
      }
      return app
    })
  }

  private defineDeviceRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(DEVICE_ROUTE_KEY, (initial: AnyElysia) => {
      let app = initial
        .get('/page', ({ request, context }) => {
          requirePrincipalOf(context)
          const query = searchParamsOf(request)
          const pageNo = pageNoOf(query)
          const pageSize = pageSizeOf(query)
          return this.read.devicePage(pageNo, pageSize, deviceConditionsOf(query), visitTenantIdOf(context))
        })
        .get('/get', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.deviceGet(identifierOf(request), visitTenantIdOf(context))
        })
        .post('/list-by-condition', ({ rawBody, context }) => {
          requirePrincipalOf(context)
          return this.read.deviceListByCondition(receiveTextBody(rawBody), visitTenantIdOf(context))
        })
        .post('/create', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.createDevice(context, jsonOf(rawBody, request))
        })
        .post('/upsert', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.upsertDevice(context, jsonOf(rawBody, request))
        })
        .put('/update', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.updateDevice(context, jsonOf(rawBody, request))
        })
        .delete('/delete', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteDevices([identifierOf(request)])
        })
        .delete('/delete-list', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteDevices(identifierListOf(request))
        })
        .get('/tree', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.tree('device', treeQueryOf(request, visitTenantIdOf(context)))
        })
        .get('/graph', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.graph('device', graphQueryOf(request, visitTenantIdOf(context)))
        })
        .put('/move', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.moveDevice(moveInputOf(jsonOf(rawBody, request)))
        })
        .put('/change-parent', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.changeParentDevice(parentInputOf(jsonOf(rawBody, request)))
        })
        .get(
          '/export-excel',
          async ({ request, context }) => {
            requirePrincipalOf(context)
            const file = await this.excel.exportDevice(
              excelExportConditionsOf(searchParamsOf(request)),
              visitTenantIdOf(context),
            )
            return excelFileResponse(file)
          },
          { detail: { rawResponse: true } },
        )
        .get(
          '/get-import-template',
          async ({ context }) => {
            requirePrincipalOf(context)
            return excelFileResponse(await this.excel.deviceImportTemplate(visitTenantIdOf(context)))
          },
          { detail: { rawResponse: true } },
        )
        .post(
          '/import',
          async ({ rawBytes, request, context }) => {
            requirePrincipalOf(context)
            const upload = excelUploadOf(rawBytes, request)
            return await withExcelValidation(
              () => this.excel.importDevice(upload.bytes, upload.updateSupport, context),
            )
          },
          { detail: { rawBody: true } },
        )
      for (const alias of SIMPLE_ALIASES) {
        app = app.get(alias, ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.deviceSimpleList(deviceConditionsOf(searchParamsOf(request)), visitTenantIdOf(context))
        })
      }
      return app
    })
  }

  private defineCategoryRoutes(kind: 'product' | 'device'): RouteApp<HttpContext> {
    const routeKey = kind === 'product' ? PRODUCT_CATEGORY_ROUTE_KEY : DEVICE_CATEGORY_ROUTE_KEY
    return defineRouteApp<HttpContext>(routeKey, (initial: AnyElysia) => {
      let app = initial
        .get('/page', ({ request, context }) => {
          requirePrincipalOf(context)
          const query = searchParamsOf(request)
          const pageNo = pageNoOf(query)
          const pageSize = pageSizeOf(query)
          return this.read.categoryPage(kind, pageNo, pageSize)
        })
        .get('/get', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.categoryGet(kind, identifierOf(request))
        })
        .post('/list-by-condition', ({ context, rawBody }) => {
          requirePrincipalOf(context)
          return this.read.categoryListByCondition(kind, receiveTextBody(rawBody))
        })
        .post('/create', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.createCategory(kind, jsonOf(rawBody, request))
        })
        .post('/upsert', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.upsertCategory(kind, jsonOf(rawBody, request))
        })
        .put('/update', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.updateCategory(kind, jsonOf(rawBody, request))
        })
        .delete('/delete', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteCategories(kind, [identifierOf(request)])
        })
        .delete('/delete-list', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteCategories(kind, identifierListOf(request))
        })
        // 分类**没有租户过滤**（那两张表连 `tenant_id` 列都被删了），
        // 所以这里传 `null` —— 与产品/设备那条 `visitTenantIdOf(context)` 不同。
        .get('/tree', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.categoryTree(kind, treeQueryOf(request, null))
        })
        .get('/graph', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.graph(
            kind === 'product' ? 'product-category' : 'device-category',
            graphQueryOf(request, null),
          )
        })
        .put('/move', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.moveCategory(kind, moveInputOf(jsonOf(rawBody, request)))
        })
        .put('/change-parent', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.changeParentCategory(kind, parentInputOf(jsonOf(rawBody, request)))
        })
      for (const alias of SIMPLE_ALIASES) {
        app = app.get(alias, ({ context }) => {
          requirePrincipalOf(context)
          return this.read.categorySimpleList(kind)
        })
      }
      return app
    })
  }
}

// ------------------------------------------------------------------ Controller 薄壳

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

/** `?ids=1,2`（前端 `ids.join(',')`）与重复的 `?ids=1&ids=2`：只有后者合法（见 Mapper 注释）。 */
function identifierListOf(request: Request): readonly string[] {
  return legacyIdentifiers(searchParamsOf(request), 'ids')
}

/** `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`（那两个 `?:` 就在 Kotlin 源码里）。 */
const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

function pageNoOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? DEFAULT_PAGE_NO
}

function pageSizeOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? DEFAULT_PAGE_SIZE
}

/**
 * 产品 `page` / 六个别名的查询参数，逐字照契约 `MODEL:iotProduct.queryFields`：
 * `name`（LIKE）、`categoryId`（EQ）、`model`（EQ）。
 *
 * `pageNo` / `pageSize` 不在这里：Kotlin 的 `PAGE_QUERY_PARAMETERS` 把它们从条件里
 * 排除，六个别名上被完全忽略（`?pageNo=abc` 不报错）。
 */
const PRODUCT_QUERY_PARAMETERS: readonly string[] = ['name', 'categoryId', 'model']

/**
 * 设备 `page` / 六个别名的查询参数，逐字照契约 `MODEL:iotDevice.queryFields`：
 * `deviceName`（→ `name` LIKE）、`serialNumber`（EQ）、`categoryId`（走
 * `device_category_mapping`）、`productId`（走视图 `iot_device_product_link`）。
 *
 * **没有 `status`**：契约里没有这个查询字段，传了也不参与过滤（实测
 * `?status=0` 回的行数与不传相同）。
 */
const DEVICE_QUERY_PARAMETERS: readonly string[] = ['deviceName', 'serialNumber', 'categoryId', 'productId']

function productConditionsOf(query: URLSearchParams): AssetConditions {
  return conditionsOf(query, PRODUCT_QUERY_PARAMETERS)
}

function deviceConditionsOf(query: URLSearchParams): AssetConditions {
  return conditionsOf(query, DEVICE_QUERY_PARAMETERS)
}

/**
 * `request.queryParameters.entries().associate { … }` 的翻译：**每个参数取第一个值**。
 *
 * 重复键后覆盖前、净效果是取第一个且不报错（`?sort=1&sort=2` 实测按 1）。不做逗号
 * 切分、也不在这里解析 —— 值的「按逗号切 / trim / 丢空段」是 service 侧
 * `parameterFilters()` 的事，两处分工会让 `?name=a,b` 的语义只有一处。
 */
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
 * `GET …/graph` 的五个查询参数（Kotlin `GraphController` + `GraphQuery`）。
 *
 * `graphVersion` 走 `legacyOptionalInt`（重复键 400、非整数 400），并且**必须大于 0**
 * —— 库上有 `CHECK (graph_version > 0)`，Kotlin 侧在解析处就拦成 400，这里照抄。
 */
function graphQueryOf(request: Request, tenantId: number | null): GraphQuery {
  const query = searchParamsOf(request)
  const versionValue = legacyOptionalInt(legacySingleParameter(query, 'graphVersion'), 'graphVersion')
  // `null` = 没给这个参数（`legacyOptionalInt` 对缺席回 null）。0 / 负数都是显式非法值。
  if (versionValue !== null && versionValue <= 0) {
    throw platformError('validation', '关系图版本必须大于 0')
  }
  const namespace = legacySingleParameter(query, 'namespace')
  const graphId = legacySingleParameter(query, 'graphId')
  const relation = legacySingleParameter(query, 'relation')
  return {
    ...(namespace === null ? {} : { namespace }),
    ...(graphId === null ? {} : { graphId }),
    ...(versionValue === null ? {} : { graphVersion: versionValue }),
    ...(relation === null ? {} : { relation }),
    tenantId,
  }
}

/**
 * `GET …/tree` = 图参数 + 两个投影参数。
 *
 * - `keyword`：`val keyword: String? by call.queryParameters` —— 重复键是 400
 *   `请求参数 keyword 格式错误`，走 `legacySingleParameter` 的判据；
 * - `nodeTypeFlow`：`val list: List<String>? by call.queryParameters` —— Ktor 收
 *   重复键，元素里再按逗号拆（Kotlin `toTree()` 自己 `flatMap { it.split(',') }`）。
 *   这里**两种形状都收**：`?nodeTypeFlow=A&nodeTypeFlow=B` 与 `?nodeTypeFlow=A,B`。
 */
function treeQueryOf(request: Request, tenantId: number | null): GraphTreeQuery {
  const query = searchParamsOf(request)
  const keyword = legacySingleParameter(query, 'keyword')
  const nodeTypeFlow = query.getAll('nodeTypeFlow')
  return {
    ...graphQueryOf(request, tenantId),
    ...(keyword === null ? {} : { keyword }),
    ...(nodeTypeFlow.length === 0 ? {} : { nodeTypeFlow }),
  }
}

/**
 * `PUT …/move` 的请求体（Kotlin `CrudTreeMoveCommand`）。
 *
 * 三个字段的解析顺序就是 Kotlin 的逐行顺序（`sourceId` → `targetId` → `dropType`），
 * 三处各有自己的文案：缺字段是 `请求参数 <field> 不能为空`，`dropType` 非法是
 * `请求参数 dropType 格式错误`。**顺序有意义**：`{}` 在 JVM 上先报 `sourceId`。
 */
function moveInputOf(body: Readonly<Record<string, unknown>>): TreeMoveInput {
  const sourceId = requiredText(body, 'sourceId')
  const targetId = requiredText(body, 'targetId')
  const dropType = dropTypeOf(body)
  return { sourceId, targetId, dropType }
}

/**
 * `PUT …/change-parent` 的请求体。
 *
 * `parentId` 是**可空**的：传 `null`（或缺省）表示「挂到根」，此时删掉入边。
 * 注意 `parentId: ""` 是 **400**（`Long` 反序列化失败），不是「挂到根」——
 * 这两条在界面上都能发生（清空输入框 vs 点「设为根」），合并会让根级节点消失。
 */
function parentInputOf(body: Readonly<Record<string, unknown>>): TreeParentInput {
  const nodeId = requiredText(body, 'nodeId')
  const parentId = body.parentId
  return {
    nodeId,
    parentId: parentId === null || parentId === undefined ? null : requiredText(body, 'parentId'),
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
