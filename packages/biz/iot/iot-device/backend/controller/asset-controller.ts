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
 *
 * ## 文档字段（`summary` / `tags`）从哪来
 *
 * 每条端点的第三参 `{ detail: … }` 是 Elysia 唯一的自由元数据槽，`app.routes`
 * 从中读出 `summary` / `tags`，`openapi.ts` 再投影成 operation 的两格 —— 接口库的
 * 卡片标题与分栏就是它们。没声明时标题回落到 `operationId`（`get_iot_device_page`），
 * 于是侧边栏出现一串英文路径片段，而**没有任何编译错误**。
 *
 * | 端点形状 | 生成方式 |
 * | --- | --- |
 * | 八格 CRUD（`page` `get` `create` `upsert` `update` `delete` 等） | `crudDetailOf(meta, 'PAGE' \| 'CREATE' \| …)` |
 * | 六条 `SIMPLE_LIST` 别名（`crudDetailOf` 的第九格） | 同一份 `crudDetailOf(meta, 'SIMPLE_LIST')`，循环外造一次 |
 * | 四条 `tree` / `graph` / `move` / `change-parent` | `graphDetailOf(meta, …)`（本文件的四格词表） |
 * | Excel 三条 | `{ ...excelDetailOf(meta, …), rawResponse \| rawBody: true }` —— **必须展开合并** |
 *
 * 最后一行的展开不是风格：`detail` 是**一个**对象，写成 `{ detail: excelDetailOf(…) }`
 * 会把 `rawResponse` / `rawBody` 覆盖掉，症状是文件字节被多套一层信封、上传体不被转发。
 * 四组分栏统一叫「物联网资产」（理由见 {@link PRODUCT_META}）。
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
  crudDetailOf,
  excelDetailOf,
  excelExportConditionsOf,
  excelFileResponse,
  excelUploadOf,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  withExcelValidation,
  type LegacyCrudMetadata,
  type LegacyRouteDetail,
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
 * 四组基址在接口库里的名字与分栏。
 *
 * 四组共用**同一个**分栏「物联网资产」：接口库的侧边栏按 `tags` 分栏，一端点一栏
 * 会让这 78 条端点把侧边栏撑成四块「产品 / 设备 / 产品分类 / 设备分类」——
 * 它们在页面上本来就是同一屏的四棵树，按领域归组才与使用方式对得上。
 * `displayName` 是**显示名**而不是路径末段：`/iot/product-category` 的末段拼进标题
 * 会得到「分页查询 product-category」。
 */
const PRODUCT_META: LegacyCrudMetadata = { displayName: '产品', tag: '物联网资产' }
const DEVICE_META: LegacyCrudMetadata = { displayName: '设备', tag: '物联网资产' }
const PRODUCT_CATEGORY_META: LegacyCrudMetadata = { displayName: '产品分类', tag: '物联网资产' }
const DEVICE_CATEGORY_META: LegacyCrudMetadata = { displayName: '设备分类', tag: '物联网资产' }

/**
 * 四条「树 / 图」端点的动作词表：`summary` = 动作 + 对象。
 *
 * 它们**不是** CRUD：`tree` / `graph` 读的是 `base_node_relation` 的边，
 * `move` / `change-parent` 写的是同一条边，与 `system-api` 那张九宫格
 * （`crudDetailOf`）对不上 —— 硬塞进去只会得到「新建产品树」这种标题。
 * 所以对象名沿用 {@link LegacyCrudMetadata.displayName}，动作在这里单独一张小表，
 * 与 `crudDetailOf` 同一个形状（{@link LegacyRouteDetail}），调用点只给对象。
 */
const GRAPH_SUMMARIES = {
  TREE: (name: string) => `查询${name}树`,
  GRAPH: (name: string) => `查询${name}关系图`,
  MOVE: (name: string) => `移动${name}节点`,
  CHANGE_PARENT: (name: string) => `调整${name}父节点`,
} as const

/** 四条图/树端点的文档字段；与 `crudDetailOf` 并列，喂给同一个 `{ detail }`。 */
function graphDetailOf(
  metadata: LegacyCrudMetadata,
  operation: keyof typeof GRAPH_SUMMARIES,
): LegacyRouteDetail {
  return { summary: GRAPH_SUMMARIES[operation](metadata.displayName), tags: [metadata.tag] }
}

/**
 * 分类两组基址的元数据按 `kind` 取。
 *
 * `defineCategoryRoutes(kind)` 是**一个**工厂产出两条链（产品分类 / 设备分类），
 * 所以元数据不能在工厂内部写死一个常量 —— 那会让设备分类的十七条标题全叫
 * 「产品分类」。取值在这里收成一处，工厂入口 `const metadata = categoryMeta(kind)`
 * 之后整条链只用 `metadata`。
 */
function categoryMeta(kind: 'product' | 'device'): LegacyCrudMetadata {
  return kind === 'product' ? PRODUCT_CATEGORY_META : DEVICE_CATEGORY_META
}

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
    // 六个别名与 `page` 是同一件事的不同入口（旧 Avue 页面用 `/list`、选择器用
    // `/list-all-simple`），所以六条**共用同一份**文档字段：逐条新建对象会让接口库
    // 里出现六张叫法不同的同一张卡片，也在循环里白造五次。
    const simpleListDetail = crudDetailOf(PRODUCT_META, 'SIMPLE_LIST')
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
        }, { detail: crudDetailOf(PRODUCT_META, 'PAGE') })
        .get('/get', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.productGet(identifierOf(request), visitTenantIdOf(context))
        }, { detail: crudDetailOf(PRODUCT_META, 'GET') })
        // `POST list-by-condition` 是**读**：Kotlin 走 `receiveOptionalCrudEntity`
        // = `receiveText()` + `readValue`，判据宽容（空体 / `null` / 坏
        // `Content-Type` 都能进），**不是**写侧那条严格的 `receiveJsonBody`。
        .post('/list-by-condition', ({ rawBody, context }) => {
          requirePrincipalOf(context)
          return this.read.productListByCondition(receiveTextBody(rawBody), visitTenantIdOf(context))
        }, { detail: crudDetailOf(PRODUCT_META, 'LIST_BY_CONDITION') })
        // 写侧：先鉴权、再读请求体 —— 无令牌 + 坏 JSON 在 JVM 上是 401 不是 400。
        .post('/create', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.createProduct(context, jsonOf(rawBody, request))
        }, { detail: crudDetailOf(PRODUCT_META, 'CREATE') })
        .post('/upsert', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.upsertProduct(context, jsonOf(rawBody, request))
        }, { detail: crudDetailOf(PRODUCT_META, 'UPSERT') })
        .put('/update', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.updateProduct(context, jsonOf(rawBody, request))
        }, { detail: crudDetailOf(PRODUCT_META, 'UPDATE') })
        .delete('/delete', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteProducts([identifierOf(request)])
        }, { detail: crudDetailOf(PRODUCT_META, 'DELETE') })
        .delete('/delete-list', ({ request, context }) => {
          requirePrincipalOf(context)
          // `?ids=1,2` 在 JVM 上是 **400**（`List<Long>` 的每个取值各转一个 Long，
          // 逗号不是分隔符），只有 `?ids=1&ids=2` 合法。前端的
          // `deleteXxxList()` 正是 `ids.join(',')` —— 补一层逗号切分就等于悄悄修掉
          // 一个前端 bug，而迁移的判据是「同一请求两端同结果」。
          return this.write.deleteProducts(identifierListOf(request))
        }, { detail: crudDetailOf(PRODUCT_META, 'DELETE_LIST') })
        .get('/tree', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.tree('product', treeQueryOf(request, visitTenantIdOf(context)))
        }, { detail: graphDetailOf(PRODUCT_META, 'TREE') })
        .get('/graph', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.graph('product', graphQueryOf(request, visitTenantIdOf(context)))
        }, { detail: graphDetailOf(PRODUCT_META, 'GRAPH') })
        .put('/move', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.moveProduct(moveInputOf(jsonOf(rawBody, request)))
        }, { detail: graphDetailOf(PRODUCT_META, 'MOVE') })
        .put('/change-parent', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.changeParentProduct(parentInputOf(jsonOf(rawBody, request)))
        }, { detail: graphDetailOf(PRODUCT_META, 'CHANGE_PARENT') })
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
          { detail: { ...excelDetailOf(PRODUCT_META, 'EXPORT'), rawResponse: true } },
        )
        .get(
          '/get-import-template',
          async ({ context }) => {
            requirePrincipalOf(context)
            return excelFileResponse(await this.excel.productImportTemplate())
          },
          { detail: { ...excelDetailOf(PRODUCT_META, 'TEMPLATE'), rawResponse: true } },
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
          { detail: { ...excelDetailOf(PRODUCT_META, 'IMPORT'), rawBody: true } },
        )
      for (const alias of SIMPLE_ALIASES) {
        app = app.get(alias, ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.productSimpleList(productConditionsOf(searchParamsOf(request)), visitTenantIdOf(context))
        }, { detail: simpleListDetail })
      }
      return app
    })
  }

  private defineDeviceRoutes(): RouteApp<HttpContext> {
    // 同 `defineProductRoutes`：六个别名一份文档字段。
    const simpleListDetail = crudDetailOf(DEVICE_META, 'SIMPLE_LIST')
    return defineRouteApp<HttpContext>(DEVICE_ROUTE_KEY, (initial: AnyElysia) => {
      let app = initial
        .get('/page', ({ request, context }) => {
          requirePrincipalOf(context)
          const query = searchParamsOf(request)
          const pageNo = pageNoOf(query)
          const pageSize = pageSizeOf(query)
          return this.read.devicePage(pageNo, pageSize, deviceConditionsOf(query), visitTenantIdOf(context))
        }, { detail: crudDetailOf(DEVICE_META, 'PAGE') })
        .get('/get', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.deviceGet(identifierOf(request), visitTenantIdOf(context))
        }, { detail: crudDetailOf(DEVICE_META, 'GET') })
        .post('/list-by-condition', ({ rawBody, context }) => {
          requirePrincipalOf(context)
          return this.read.deviceListByCondition(receiveTextBody(rawBody), visitTenantIdOf(context))
        }, { detail: crudDetailOf(DEVICE_META, 'LIST_BY_CONDITION') })
        .post('/create', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.createDevice(context, jsonOf(rawBody, request))
        }, { detail: crudDetailOf(DEVICE_META, 'CREATE') })
        .post('/upsert', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.upsertDevice(context, jsonOf(rawBody, request))
        }, { detail: crudDetailOf(DEVICE_META, 'UPSERT') })
        .put('/update', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.updateDevice(context, jsonOf(rawBody, request))
        }, { detail: crudDetailOf(DEVICE_META, 'UPDATE') })
        .delete('/delete', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteDevices([identifierOf(request)])
        }, { detail: crudDetailOf(DEVICE_META, 'DELETE') })
        .delete('/delete-list', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteDevices(identifierListOf(request))
        }, { detail: crudDetailOf(DEVICE_META, 'DELETE_LIST') })
        .get('/tree', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.tree('device', treeQueryOf(request, visitTenantIdOf(context)))
        }, { detail: graphDetailOf(DEVICE_META, 'TREE') })
        .get('/graph', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.graph('device', graphQueryOf(request, visitTenantIdOf(context)))
        }, { detail: graphDetailOf(DEVICE_META, 'GRAPH') })
        .put('/move', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.moveDevice(moveInputOf(jsonOf(rawBody, request)))
        }, { detail: graphDetailOf(DEVICE_META, 'MOVE') })
        .put('/change-parent', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.changeParentDevice(parentInputOf(jsonOf(rawBody, request)))
        }, { detail: graphDetailOf(DEVICE_META, 'CHANGE_PARENT') })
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
          { detail: { ...excelDetailOf(DEVICE_META, 'EXPORT'), rawResponse: true } },
        )
        .get(
          '/get-import-template',
          async ({ context }) => {
            requirePrincipalOf(context)
            return excelFileResponse(await this.excel.deviceImportTemplate(visitTenantIdOf(context)))
          },
          { detail: { ...excelDetailOf(DEVICE_META, 'TEMPLATE'), rawResponse: true } },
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
          { detail: { ...excelDetailOf(DEVICE_META, 'IMPORT'), rawBody: true } },
        )
      for (const alias of SIMPLE_ALIASES) {
        app = app.get(alias, ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.deviceSimpleList(deviceConditionsOf(searchParamsOf(request)), visitTenantIdOf(context))
        }, { detail: simpleListDetail })
      }
      return app
    })
  }

  private defineCategoryRoutes(kind: 'product' | 'device'): RouteApp<HttpContext> {
    const routeKey = kind === 'product' ? PRODUCT_CATEGORY_ROUTE_KEY : DEVICE_CATEGORY_ROUTE_KEY
    // 两条分类链逐字相同，只有「哪个模型」不同 —— 文档元数据同理，按 `kind` 取一次
    // 就在整条链上复用，不要在每处 `crudDetailOf` 里再选一遍（那十七处一旦漏一处，
    // 症状是「设备分类」的那张卡片标题写着「产品分类」，而不是编译失败）。
    const metadata = categoryMeta(kind)
    const simpleListDetail = crudDetailOf(metadata, 'SIMPLE_LIST')
    return defineRouteApp<HttpContext>(routeKey, (initial: AnyElysia) => {
      let app = initial
        .get('/page', ({ request, context }) => {
          requirePrincipalOf(context)
          const query = searchParamsOf(request)
          const pageNo = pageNoOf(query)
          const pageSize = pageSizeOf(query)
          return this.read.categoryPage(kind, pageNo, pageSize)
        }, { detail: crudDetailOf(metadata, 'PAGE') })
        .get('/get', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.categoryGet(kind, identifierOf(request))
        }, { detail: crudDetailOf(metadata, 'GET') })
        .post('/list-by-condition', ({ context, rawBody }) => {
          requirePrincipalOf(context)
          return this.read.categoryListByCondition(kind, receiveTextBody(rawBody))
        }, { detail: crudDetailOf(metadata, 'LIST_BY_CONDITION') })
        .post('/create', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.createCategory(kind, jsonOf(rawBody, request))
        }, { detail: crudDetailOf(metadata, 'CREATE') })
        .post('/upsert', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.upsertCategory(kind, jsonOf(rawBody, request))
        }, { detail: crudDetailOf(metadata, 'UPSERT') })
        .put('/update', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.updateCategory(kind, jsonOf(rawBody, request))
        }, { detail: crudDetailOf(metadata, 'UPDATE') })
        .delete('/delete', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteCategories(kind, [identifierOf(request)])
        }, { detail: crudDetailOf(metadata, 'DELETE') })
        .delete('/delete-list', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.write.deleteCategories(kind, identifierListOf(request))
        }, { detail: crudDetailOf(metadata, 'DELETE_LIST') })
        // 分类**没有租户过滤**（那两张表连 `tenant_id` 列都被删了），
        // 所以这里传 `null` —— 与产品/设备那条 `visitTenantIdOf(context)` 不同。
        .get('/tree', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.categoryTree(kind, treeQueryOf(request, null))
        }, { detail: graphDetailOf(metadata, 'TREE') })
        .get('/graph', ({ request, context }) => {
          requirePrincipalOf(context)
          return this.read.graph(
            kind === 'product' ? 'product-category' : 'device-category',
            graphQueryOf(request, null),
          )
        }, { detail: graphDetailOf(metadata, 'GRAPH') })
        .put('/move', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.moveCategory(kind, moveInputOf(jsonOf(rawBody, request)))
        }, { detail: graphDetailOf(metadata, 'MOVE') })
        .put('/change-parent', ({ context, rawBody, request }) => {
          requirePrincipalOf(context)
          return this.write.changeParentCategory(kind, parentInputOf(jsonOf(rawBody, request)))
        }, { detail: graphDetailOf(metadata, 'CHANGE_PARENT') })
      for (const alias of SIMPLE_ALIASES) {
        app = app.get(alias, ({ context }) => {
          requirePrincipalOf(context)
          return this.read.categorySimpleList(kind)
        }, { detail: simpleListDetail })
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

/**
 * `dropType`：**提交了但取值不认识**时回的是业务文案，不是「请求参数格式错误」。
 *
 * 逐条实测（`PORT=48098`）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `"zzz"` | `400 不支持的树节点放置方式：zzz` |
 * | `123` | `400 不支持的树节点放置方式：123` |
 * | `true` | `400 不支持的树节点放置方式：true` |
 * | 缺省 / `null` | `400` Jackson（`creator parameter dropType … non-nullable`） |
 *
 * 前三条是 `PersistentGraphOperations.move()` 的第一道校验，属于**业务语义**；
 * 只有「缺字段」那一条是反序列化层的。原来这里把前三条也归成「格式错误」，
 * 于是 `pc.move.bad-drop` 在写侧对拍里是一条未记账分叉。
 */
function dropTypeOf(body: Readonly<Record<string, unknown>>): 'before' | 'after' | 'inner' {
  const value = body.dropType
  if (value === 'before' || value === 'after' || value === 'inner') return value
  if (value === undefined || value === null) {
    throw platformError('validation', '请求参数 dropType 不能为空')
  }
  throw platformError('validation', `不支持的树节点放置方式：${String(value)}`)
}
