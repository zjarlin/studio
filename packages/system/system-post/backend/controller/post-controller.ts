/**
 * `/system/post` 的旧协议路由。
 *
 * 十四端点：六个 `SIMPLE_LIST` 别名、`page`、`get`、`POST list-by-condition`
 * （读侧 → {@link PostReadService}），以及 `create` / `upsert` / `update` /
 * `delete` / `delete-list`（写侧 → {@link PostWriteService}）。
 *
 * ## 为什么这个包只有一层 CRUD
 *
 * `PostController` 在 Kotlin 侧是**纯** `CrudController<Post>` + `ExcelController<Post>`：
 * 没有 `PostServiceImpl` 覆盖、没有树能力、没有 `MenuOverrides` 那种 CRUD 生命周期 SPI。
 * 所以这里的路由是「平台通用实现 `PersistentCrudOperations` 的翻译」，逐个端点都能
 * 在 `platform-crud/routing/controller/CrudController.kt` 里找到同名 `post` / `get` /
 * `put` / `delete` 块 —— 不是某个手写 controller 的行为。
 *
 * ## 匿名矩阵（182 实测，`wt-jvm-post` / 库 `wt_dept_cmp`）
 *
 * | 端点 | GET | POST | PUT | DELETE |
 * | --- | --- | --- | --- | --- |
 * | `page`、`get`、六个别名、`export-excel`、`get-import-template` | `200\|401` | `405\|-` | `405\|-` | `405\|-` |
 * | `list-by-condition` | `200\|401` | `200\|401` | `405\|-` | `405\|-` |
 * | `create`、`upsert`、`import` | `405\|-` | `200\|401` | `405\|-` | `405\|-` |
 * | `update` | `405\|-` | `405\|-` | `200\|401` | `405\|-` |
 * | `delete`、`delete-list` | `405\|-` | `405\|-` | `405\|-` | `200\|401` |
 *
 * 这张表由宿主 `backend-ts/tests/contracts/anonymous-matrix.test.ts` 逐格回放：
 * 少注册一条就是 404（矩阵里写成 `404|404`），多注册一条就是 405 变成 401 ——
 * 两种偏差都会在矩阵里现形。
 *
 * ## Excel 三端点：已实现（语义在平台层）
 *
 * `export-excel` / `get-import-template` / `import` 的**语义**（表头合并、字典归一、
 * 类型强转、容器编码）在 `@zjarlin/system-api/backend` 的 `excel/` 里 —— 那是平台
 * 能力，服务任何低代码模型。本包只剩 {@link PostExcelService} 的三件岗位特有的事。
 *
 * 这三条**曾经**走 `reserved`（`NOT_HANDLED` → 404 `请求地址不存在`）。
 * **不注册空实现的理由仍然成立**：`export-excel` 回一个空 xls 与回 404 在前端是两种
 * 故障 —— 前者让用户拿到一个「下载成功但打不开」的文件，后者立刻指向「端点没实现」。
 *
 * ## 与 Kotlin 的对应关系
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `@Single class PostController(service, …) : CrudController<Post>` | `@Single(ApiController) class PostController extends ApiController` |
 * | `override val routeKey = "/system/post"` | `readonly routeKey = POST_ROUTE_KEY` |
 * | `override fun Route.installEndpoints()` | `readonly routeApp = defineRouteApp(...)` |
 * | 构造参数 `service` 由 Koin 注入 | `constructor(@inject(PostReadService) …)` |
 *
 * 区别只有一处：Kotlin 是 `Controller` 主动往 Ktor 的 `Route` 上装端点，这里是
 * Controller 产出 `RouteApp` 交给平台的协议适配器。端点表仍由实现反查
 * （`app.routes`），所以「声明了没实现」这类缺陷结构上不存在 —— 与 Kotlin 侧
 * 靠 `route { get { } }` 直接注册是同一个效果。
 */
import type { LegacyRouteSpec } from '@zjarlin/system-api/shared'
import {
  crudDetailOf,
  crudRouteSpecs,
  excelDetailOf,
  excelExportConditionsOf,
  excelFileResponse,
  excelUploadOf,
  legacyFirstParameter,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  requireLegacyPrincipal,
  withExcelValidation,
  type LegacyCrudMetadata,
} from '@zjarlin/system-api/backend'
import type { HttpContext } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  receiveTextBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
// 契约类与实现类都从 `service/` 取：Controller 只依赖**服务**，不碰库、不碰 SQL。
import type { PostConditions } from '../service/post-read.ts'
import { PostExcelService } from '../service/post-excel.ts'
import { PostReadService } from '../service/post-read.ts'
import { PostWriteService } from '../service/post-write.ts'
import { inject, Single } from '@zjarlin/cordis-ext/backend'

@Single(ApiController)
export class PostController extends ApiController {
  /** `/system/post`，与 Kotlin `PostController.routeKey` 逐字一致。 */
  readonly routeKey = POST_ROUTE_KEY

  /**
   * 十四端点的路由树。
   *
   * **必须在构造函数里赋值，不能写成字段初始化器**：TypeScript 的求值顺序是
   * `super()` → 字段初始化器 → 参数属性赋值，所以字段初始化器阶段
   * `this.read` / `this.write` 还是 `undefined`。虽然 handler 是闭包（请求期才求值）、
   * 这里其实也不会崩，但把「构造路由树」放在构造函数末尾能保证读代码的人不需要
   * 知道这条求值顺序，也不需要赌 Elysia 不会在 `defineRouteApp` 里同步调用 handler。
   */
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(PostReadService) private readonly read: PostReadService,
    @inject(PostWriteService) private readonly write: PostWriteService,
    @inject(PostExcelService) private readonly excel: PostExcelService,
  ) {
    super()
    this.routeApp = this.defineRoutes()
  }

  /**
   * 六个 `SIMPLE_LIST` 别名，**相对**路径（`defineRouteApp` 已带前缀）。
   *
   * 循环注册而不是抄六遍：Kotlin 那六条是 `SIMPLE_LIST_PATHS.forEach` 里的同一个
   * lambda，手抄之后「改了一处漏了五处」不会报错、只会让某个别名悄悄走旧逻辑。
   * `app.routes` 反查出来的仍然是六条独立路由（Elysia 按 `(方法, 完整路径)` 登记），
   * 所以对外的端点表与手写完全一致。
   *
   * `list-by-condition` 也在列表里，是 **GET** 版；下面还有一条同路径的 POST。
   * 两者在 Elysia 里是两条独立路由（方法不同），不存在「POST 那条把 GET 吃掉」。
   */
  private installSimpleListAliases(app: AnyElysia): AnyElysia {
    let configured = app
    for (const alias of POST_SIMPLE_LIST_ALIASES) {
      configured = configured.get(alias, ({ request, context }) => {
        // ① 鉴权：适配器已经按路由表匹配过、并按 `anonymous` 收过主体。这里保留
        // 一次兜底判断 —— 功能包的用例直接调 `handle`（不经过适配器），
        // 不能靠上游保证「一定先过了鉴权」。
        requireLegacyPrincipal(context)
        return this.read.findSimpleList(postConditionsOf(searchParamsOf(request)))
      }, { detail: crudDetailOf(POST_META, 'SIMPLE_LIST') })
    }
    return configured
  }

  private defineRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(this.routeKey, (app) =>
      this.installSimpleListAliases(app)
        .get('/page', ({ request, context }) => {
          requireLegacyPrincipal(context)
          const query = searchParamsOf(request)
          // ⚠️ 三条 `const` 的顺序就是 `CrudController.page` 的逐行顺序：
          // `pageNo` → `pageSize` → `crudQueryConditions`。**不要**内联进下面那次调用：
          // 内联之后实参顺序变成「条件在前」，而 JVM 是先解析两个分页参数 ——
          // `?pageSize=2147483648` 在 182 上回 `请求参数 pageSize 格式错误`（实测），
          // 顺序错了这条会先报条件里的问题、文案就换了。
          const pageNo = postPageNoOf(query)
          const pageSize = postPageSizeOf(query)
          return this.read.findPage(pageNo, pageSize, postConditionsOf(query))
        }, { detail: crudDetailOf(POST_META, 'PAGE') })
        .get('/get', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return this.read.findOne(
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
          )
        }, { detail: crudDetailOf(POST_META, 'GET') })
        // `POST list-by-condition` 是**读**：Kotlin 走
        // `receiveOptionalCrudEntity` = `receiveText()` + `readValue`，
        // 所以判据是宽容的 {@link receiveTextBody}（空体 / `null` / 坏 Content-Type
        // 都能进），**不是**写侧那条严格的 `receiveJsonBody`。
        .post('/list-by-condition', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return this.read.findListByCondition(receiveTextBody(rawBody))
        }, { detail: crudDetailOf(POST_META, 'LIST_BY_CONDITION') })
        // ③ 写侧：先鉴权，再读请求体。无令牌打 `POST /create` 带坏 JSON 在 JVM 上是
        // 401（182 实测），而不是 400 —— 否则错误文案泄露「这个端点存在」。
        //
        // 请求体走 `call.receiveCrudEntity` = `receiveText()` + `readValue`；但
        // **形状判据**照抄同批模块（role / dept）的口径 `receiveJsonBody`：只认
        // `application/json`、空体与字面量 `null` 都是 400。JVM 那边这三条给的是
        // Jackson 的英文栈，TS 统一成中文 400，台账「有意偏离」已记账。
        .post('/create', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.write.create(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        }, { detail: crudDetailOf(POST_META, 'CREATE') })
        .post('/upsert', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.write.upsert(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        }, { detail: crudDetailOf(POST_META, 'UPSERT') })
        .put('/update', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.write.update(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        }, { detail: crudDetailOf(POST_META, 'UPDATE') })
        .delete('/delete', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return this.write.delete(
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
          )
        }, { detail: crudDetailOf(POST_META, 'DELETE') })
        .delete('/delete-list', ({ request, context }) => {
          requireLegacyPrincipal(context)
          // `?ids=1,2` 在 JVM 上是 **400**（`val ids: List<Long>` 的每个取值各转一个
          // `Long`，逗号不是分隔符），只有 `?ids=1&ids=2` 合法。`legacyIdentifiers`
          // 逐字复刻这条，**不要**在这里补一层逗号切分 —— 前端的
          // `deletePostList()` 正是 `ids.join(',')`，补切分就等于悄悄修掉一个
          // 前端 bug，而迁移的判据是「同一请求两端同结果」。
          return this.write.deleteList(legacyIdentifiers(searchParamsOf(request), 'ids'))
        }, { detail: crudDetailOf(POST_META, 'DELETE_LIST') })
        // ③ Excel 三端点。两条是**二进制响应**（`rawResponse`），
        // 一条是**原始字节请求体**（`rawBody`）—— 四个开关里两个各自只出现一次。
        .get(
          '/export-excel',
          async ({ request, context }) => {
            requireLegacyPrincipal(context)
            const file = await this.excel.export(excelExportConditionsOf(searchParamsOf(request)))
            return excelFileResponse(file)
          },
          { detail: { ...excelDetailOf(POST_META, 'EXPORT'), rawResponse: true } },
        )
        .get(
          '/get-import-template',
          async ({ context }) => {
            requireLegacyPrincipal(context)
            return excelFileResponse(await this.excel.importTemplate())
          },
          { detail: { ...excelDetailOf(POST_META, 'TEMPLATE'), rawResponse: true } },
        )
        .post(
          '/import',
          async ({ rawBytes, request, context }) => {
            requireLegacyPrincipal(context)
            const upload = excelUploadOf(rawBytes, request)
            // `ExcelValidationError` → 400（其余异常照旧 500）：见
            // `withExcelValidation` 的文件头。不翻的话「表头不匹配 / 缺必填 /
            // 强转失败 / 解析失败」会一路冒成 `500 服务器内部错误`，
            // 而 JVM 是 400 加一句具体文案。
            return await withExcelValidation(() => this.excel.import(upload.bytes, upload.updateSupport))
          },
          { detail: { ...excelDetailOf(POST_META, 'IMPORT'), rawBody: true } },
        ),
    )
  }
}

/** `/system/post`，与 Kotlin `PostController` 的 `routeKey` 一致。 */
const POST_ROUTE_KEY = '/system/post'

/**
 * 接口文档元数据：资源中文名 + 接口库分栏名。
 *
 * `displayName` 决定每条端点的 `summary`（「新建岗位」）；`tag` 决定接口库的分栏
 * —— 这个包只有一个领域，所以十六条端点共用同一个词，不会把侧边栏打散。
 * 手写端点（`list-by-condition` 的 GET/POST 两条、三条 Excel）与九项 CRUD 走
 * **同一份**词表，见 `system-api/backend/legacy-routes.ts` 的 `crudDetailOf`。
 */
const POST_META: LegacyCrudMetadata = { displayName: '岗位', tag: '岗位' }

/**
 * `SIMPLE_LIST_PATHS` 的六个别名，**相对** `POST_ROUTE_KEY`。
 *
 * 顺序照抄 Kotlin（`simple-list` / `list` / `list-all` / `list-by-condition` /
 * `list-simple` / `list-all-simple`）。注册顺序不影响匹配（Elysia 按完整路径），
 * 但保持同序是为了让人能一眼对上源码。
 */
const POST_SIMPLE_LIST_ALIASES: readonly string[] = [
  '/simple-list', '/list', '/list-all', '/list-by-condition', '/list-simple', '/list-all-simple',
]

/**
 * 岗位的 Excel 能力是**全开**的（`exportEnabled` + `importEnabled`）。
 *
 * 与角色相同、与部门不同：部门三个路径在 JVM 上四个方法全 404（没有 `ExcelController`），
 * 岗位则有 —— 匿名矩阵里这三条必须是 `200|401` 而不是 `404|404`。
 *
 * 这三条**曾经**在 `reserved` 里（`NOT_HANDLED` → 404 `请求地址不存在`）。现在是真实现：
 * `mergeRoutes` 的判据是「已实现的端点不能再列进 `reserved`」，两边同时改才不留清单。
 */
export const POST_EXCEL_ROUTE_SPECS: readonly LegacyRouteSpec[] = crudRouteSpecs(POST_ROUTE_KEY, {
  operations: [],
  excel: { exportEnabled: true, importEnabled: true },
  metadata: POST_META,
})

/**
 * 导出的条件与上传判据都在平台层（`system-api/backend/excel/route.ts`）。
 *
 * 这一份 Controller 曾经自己实现过：`postExportConditionsOf`（全量透传 + 重复键取
 * 第一个）、`excelFileResponse`（两个响应头 + 裸字节）、`postExcelUploadOf`（6 步
 * 上传判据）、`lenientQueryBooleanOf` / `strictFormBooleanOf`（两条布尔通道）。
 * 角色要用同一套时它们就**必须**下沉 —— 复制第二份的后果不是「多几个函数」，
 * 而是 `updateSupport` 的两条通道语义在第二处悄悄变成一种，而那是两端最难对齐的一处。
 *
 * 留在本文件的只剩**岗位特有**的三件：`POST_EXCEL_ROUTE_SPECS` 的开关组合
 * （`exportEnabled` + `importEnabled` 全开）与 `postConditionsOf`（六个别名只认契约
 * `queryFields` 的五个参数，与导出的全量透传**不同**）。
 */

/** `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`（那两个 `?:` 就在源码里）。 */
const POST_DEFAULT_PAGE_NO = 1
const POST_DEFAULT_PAGE_SIZE = 10

/**
 * 六个别名的五个条件参数，顺序**逐字照抄契约** `MODEL:post.queryFields`：
 * `code`、`name`、`remark`、`sort`、`status`。
 *
 * `pageNo` / `pageSize` 不在这里：Kotlin 的 `PAGE_QUERY_PARAMETERS` 把它们从条件里
 * 排除（`page` 专属），六个别名上它们被完全忽略 —— 实测
 * `?pageNo=abc&pageSize=abc` 在 `/list` 上回 4 行、不报错。
 */
const POST_QUERY_PARAMETERS: readonly string[] = ['code', 'name', 'remark', 'sort', 'status']

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/**
 * 六个别名与 `page` 的条件：**每个参数取第一个出现的值**。
 *
 * 与 `id` / `pageNo` / `pageSize` 那类「委托参数」不同：Kotlin 这里是
 * `request.queryParameters.entries().associate { … }`，重复键后覆盖前、
 * 净效果是取第一个且不报错（`?sort=1&sort=2` 实测按 1）。
 *
 * 不做逗号切分、也不在这里解析 —— `values()` 的「按逗号切 / trim / 丢空段」与
 * `name[]` 回退都在 `parameterConditions` 里（`system-api`），搬到这里就会
 * 出现第二份会分叉的实现。
 */
function postConditionsOf(query: URLSearchParams): PostConditions {
  const conditions: Record<string, readonly string[]> = {}
  for (const parameter of POST_QUERY_PARAMETERS) {
    const value = legacyFirstParameter(query, parameter)
    if (value !== null) {
      conditions[parameter] = [value]
    }
  }
  return conditions
}

/** `CrudController` 的 `pageNo ?: 1`；重复键 / 空串 / 越界都是 400。 */
function postPageNoOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo')
    ?? POST_DEFAULT_PAGE_NO
}

/** `CrudController` 的 `pageSize ?: 10`；同上三条边界。 */
function postPageSizeOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize')
    ?? POST_DEFAULT_PAGE_SIZE
}
