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
 * ## Excel 三端点：注册但不实现
 *
 * `export-excel` / `get-import-template` / `import` 在 JVM 上是**存在**的（匿名 401），
 * 所以它们必须进路由表；但实现要落 POI 那一层的导入导出，与岗位语义无关，
 * 属于独立一轮工作。它们走 `reserved`（`NOT_HANDLED` → 404 `请求地址不存在`），
 * 台账已记账。
 *
 * **不注册空实现**：`export-excel` 回一个空 xls 与回 404 在前端是两种故障 ——
 * 前者让用户拿到一个「下载成功但打不开」的文件，后者立刻指向「端点没实现」。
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
  crudRouteSpecs,
  LEGACY_BODY_SHAPE_ERROR,
  legacyFirstParameter,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  requireLegacyPrincipal,
} from '@zjarlin/system-api/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  isMultipartContentType,
  parseMultipartBody,
  rawRouteResponse,
  receiveJsonBody,
  receiveTextBody,
  type AnyElysia,
  type RawRouteResponse,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
// 契约类与实现类都从 `service/` 取：Controller 只依赖**服务**，不碰库、不碰 SQL。
import type { PostConditions } from '../service/post-read.ts'
import { isExcelValidationError, PostExcelService } from '../service/post-excel.ts'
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
      })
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
        })
        .get('/get', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return this.read.findOne(
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
          )
        })
        // `POST list-by-condition` 是**读**：Kotlin 走
        // `receiveOptionalCrudEntity` = `receiveText()` + `readValue`，
        // 所以判据是宽容的 {@link receiveTextBody}（空体 / `null` / 坏 Content-Type
        // 都能进），**不是**写侧那条严格的 `receiveJsonBody`。
        .post('/list-by-condition', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return this.read.findListByCondition(receiveTextBody(rawBody))
        })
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
        })
        .post('/upsert', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.write.upsert(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        })
        .put('/update', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.write.update(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        })
        .delete('/delete', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return this.write.delete(
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
          )
        })
        .delete('/delete-list', ({ request, context }) => {
          requireLegacyPrincipal(context)
          // `?ids=1,2` 在 JVM 上是 **400**（`val ids: List<Long>` 的每个取值各转一个
          // `Long`，逗号不是分隔符），只有 `?ids=1&ids=2` 合法。`legacyIdentifiers`
          // 逐字复刻这条，**不要**在这里补一层逗号切分 —— 前端的
          // `deletePostList()` 正是 `ids.join(',')`，补切分就等于悄悄修掉一个
          // 前端 bug，而迁移的判据是「同一请求两端同结果」。
          return this.write.deleteList(legacyIdentifiers(searchParamsOf(request), 'ids'))
        })
        // ③ Excel 三端点。两条是**二进制响应**（`rawResponse`），
        // 一条是**原始字节请求体**（`rawBody`）—— 四个开关里两个各自只出现一次。
        .get(
          '/export-excel',
          async ({ request, context }) => {
            requireLegacyPrincipal(context)
            const file = await this.excel.export(postExportConditionsOf(searchParamsOf(request)))
            return excelFileResponse(file)
          },
          { detail: { rawResponse: true } },
        )
        .get(
          '/get-import-template',
          async ({ context }) => {
            requireLegacyPrincipal(context)
            return excelFileResponse(await this.excel.importTemplate())
          },
          { detail: { rawResponse: true } },
        )
        .post(
          '/import',
          async ({ rawBytes, request, context }) => {
            requireLegacyPrincipal(context)
            const upload = postExcelUploadOf(rawBytes, request)
            // `ExcelValidationError` → 400，其余异常照旧 500。
            //
            // 为什么要这一层：`importExcel` 把「表头不匹配 / 缺必填 / 强转失败 /
            // 解析失败」全部表达成**同一个异常类型**（语义层只关心「这是用户输入
            // 的问题」），而平台层认的是 `kind` + `status` 那个形状。
            // 不翻的话这些 400 会一路冒到 `normalizeError` 变成
            // `500 服务器内部错误` —— 实测过一次：垃圾字节打回来是 500，
            // 而 JVM 是 `400 Excel 文件解析失败…`。
            try {
              return await this.excel.import(upload.bytes, upload.updateSupport)
            } catch (error) {
              if (isExcelValidationError(error)) {
                throw platformError('validation', error.message)
              }
              throw error
            }
          },
          { detail: { rawBody: true } },
        ),
    )
  }
}

/** `/system/post`，与 Kotlin `PostController` 的 `routeKey` 一致。 */
const POST_ROUTE_KEY = '/system/post'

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
})

/**
 * 导出的条件：**每个键取第一个值**（Kotlin `queryParameters.entries().associate { … }`）。
 *
 * 与六个 `SIMPLE_LIST` 别名的 {@link postConditionsOf} 有一处不同：那边只认契约
 * `queryFields` 里的五个参数（`pageNo` / `pageSize` 与其它键被忽略），而导出这里是
 * **全量透传** —— Kotlin `export-excel` 的 `associate { … }` 把整个 query 交给
 * `operations.page(1, -1, conditions)`，由 `buildParameterCondition` 按
 * `queryFields` 自己挑。理由：导出的「与页面同一套筛选」是契约承诺，
 * 而哪些键算筛选属于契约（`queryFields`）的职责，不在路由层枚举。
 *
 * ## 重复键：取**第一个**，不是最后一个
 *
 * `StringValues.entries()` 在 Ktor 里对重复键**只产出一次**，value 是
 * `get(name)` 的结果 = 第一个值。所以 `?code=e&code=z` 与 `?code=e` 同义、
 * `?code=z&code=e` 与 `?code=z` 同义（182 两向都实测过：前者 80 行含 e，
 * 后者 0 行）。
 *
 * 早先这里用 `for (const [key, value] of query.entries())` 逐个赋值，等价于
 * 「后者覆盖前者」—— `?code=e&code=z` 会按 `z` 过滤（0 行），与 JVM 相反。
 * 现在按「键在则**不覆盖**」写，与 `legacyFirstParameter` 同一口径。
 */
function postExportConditionsOf(query: URLSearchParams): Readonly<Record<string, readonly string[]>> {
  const conditions: Record<string, readonly string[]> = {}
  for (const key of new Set(query.keys())) {
    const first = legacyFirstParameter(query, key)
    if (first !== null) {
      conditions[key] = [first]
    }
  }
  return conditions
}

/**
 * 一个 Excel 文件 → 裸二进制响应（不走信封）。
 *
 * 两个头逐字照抄 `CrudExcelController.respondCrudExcel`：
 *
 * - `Content-Disposition: attachment; filename*=UTF-8''<URL 编码>`
 *   （编码后把 `+` 换回 `%20`：`URLEncoder` 用 `+` 表示空格，而 RFC 5987 要 `%20`）；
 * - `Content-Type` 按**文件后缀**选，`.xls` → `application/vnd.ms-excel`，其余 xlsx。
 *
 * 不套信封的理由见 `Kotlin call.respondBytes`：这一条响应体就是文件本身，
 * 前端 `request.download()` 直接把它当 Blob 落盘；套上 `{code, data}` 会让
 * 用户双击打开一个 JSON。
 */
function excelFileResponse(file: { readonly fileName: string; readonly bytes: Uint8Array }): RawRouteResponse {
  const encoded = encodeURIComponent(file.fileName).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return rawRouteResponse(
    new Response(file.bytes, {
      status: 200,
      headers: {
        'content-type': file.fileName.toLowerCase().endsWith('.xls')
          ? 'application/vnd.ms-excel'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename*=UTF-8''${encoded}`,
      },
    }),
  )
}

/**
 * `POST /import` 的请求体：`CrudExcelController.receiveCrudExcelUpload` 的翻译。
 *
 * ## 判据顺序（逐字照抄，**顺序也对** —— 182 逐条实测过交错时的先后）
 *
 * | 步 | 判据 | 结果 |
 * | --- | --- | --- |
 * | 1 | query 上的 `updateSupport` 重复键 | 400 `请求参数 updateSupport 格式错误` |
 * | 2 | 不是任意 `multipart/*` | 400 `请求体缺失、格式错误或 Content-Type 不受支持` |
 * | 3 | 结构坏了（缺 boundary / 缺分隔符） | 400 `请求体不是合法的 multipart/form-data` |
 * | 4 | 逐 part 顺序：`file` 超 10MB → `Excel 文件不能超过 10 MB`；`updateSupport` 非法 → `请求参数 updateSupport 必须是 true 或 false` | |
 * | 5 | 没有 `file` part | 400 `Excel 文件不能为空` |
 * | 6 | 都正常 | 交给服务层 |
 *
 * 第 1 步先于第 2 步：Kotlin 的 `val updateSupport: Boolean? by request.queryParameters`
 * 是 `receiveCrudExcelUpload()` 的第一行，委托求值先于 `receiveMultipart()`。
 *
 * 第 1 步的文案是**实测**的：`POST /system/post/import` 带 `content-type: text/plain`
 *（或不带）、或不带 `boundary` 的 `multipart/form-data` 时，Kotlin 抛的是
 * `ContentTransformationException`（`receiveMultipart()` 之前的 `receive` 那层），
 * 于是落到 `StatusPages` 的 body-shape 那一支 —— **不是**
 * `请求必须使用 multipart/form-data`（那是 `/infra/file/upload` 的 `requireMultipart()`
 * 才有的文案）。两条端点两条文案，不要合并。
 *
 * 第 3 步的 `请求体不是合法的 multipart/form-data` 仍然**没有** JVM 对照：
 * 结构真的坏掉时 Ktor 抛未分类 `IOException` → 500。TS 侧统一成 400（台账记账）。
 *
 * ## 第 4 步为什么是「逐 part」而不是「两趟」
 *
 * 实测：`updateSupport=abc` 的 form part **在** `file` part **之前** → 报
 * `updateSupport 必须是 true 或 false`；**在**它**之后**且文件超限 → 报
 * `Excel 文件不能超过 10 MB`。也就是 Kotlin 的 `forEachPart {}` 边读边判，
 * 先撞上哪条报哪条。所以这里**必须**在同一个循环里判两件事，不能先扫文件再扫布尔。
 *
 * ## `updateSupport` 的两条通道语义**不同**（最容易搞反的一处）
 *
 * | 通道 | 判据 | `abc` / `1` / `yes` / 空串 | 重复键 |
 * | --- | --- | --- | --- |
 * | query（`val updateSupport: Boolean? by request.queryParameters`） | 只认 `true`（trim + 大小写不敏感） | **false**，不报错 | 400 `请求参数 updateSupport 格式错误` |
 * | form part（`toOptionalBoolean()`） | `true` / `false` | **400** `请求参数 updateSupport 必须是 true 或 false` | 后者覆盖前者 |
 *
 * query 那条**宽容**是 Kotlin 委托 `Boolean?` 的行为：Ktor 的
 * `queryParameters.get(name)?.toBoolean()` 只有 `"true"`（忽略大小写）为真，
 * 其余一律 false；`null` 也 false。于是 `?updateSupport=abc` 与 `?updateSupport=false`
 * 在 JVM 上**同义**（182 实测：都插入 6 行）。写成严格版会让
 * `?updateSupport=abc` 从 200 变 400。
 *
 * form 那条**严格**来自 `toOptionalBoolean()` 里的 `when` 三分支（见 Kotlin 源码）：
 * 空/空白 → `null` → 调用方 `?: false`；`true`/`false` → 布尔；其余抛
 * `ValidationException`。所以空 part 是 false、`abc` 是 400。
 *
 * 合并方式：query 先解析成布尔（宽容），form 每个 part **覆盖**它（严格）。
 * 顺序不能反 —— `?updateSupport=true` + form `false` 实测走 `false`。
 *
 * ## 为什么先鉴权再解析
 *
 * 无令牌打 `POST /import` 带垃圾体在 JVM 上是 **401**（不是 400）—— 与写侧同一处置。
 * 路由里 `requireLegacyPrincipal(context)` 在解析之前。
 */
function postExcelUploadOf(
  rawBytes: Uint8Array | undefined,
  request: Request,
): { readonly bytes: Uint8Array; readonly updateSupport: boolean } {
  // ① query 通道**最先**读，先于 Content-Type 判据。
  //
  // Kotlin 里 `receiveCrudExcelUpload()` 的第一行就是
  // `val updateSupport: Boolean? by request.queryParameters` —— 委托在**函数体
  // 开头**求值，于是重复键的 `ParameterConversionException` 会先于
  // `receiveMultipart()` 抛出。182 实测三组都能印证这个次序：
  // `text/plain` + 重复键、无 Content-Type + 重复键、`multipart/form-data`
  // 不带 boundary + 重复键 —— 三种都回 `请求参数 updateSupport 格式错误`。
  // 判据顺序写反会让这三条从 400（那句文案）变成 400（另一句文案）。
  //
  // 宽容语义与重复键判据见 {@link lenientQueryBooleanOf} 与
  // {@link legacySingleParameter}。
  const query = new URL(request.url).searchParams
  let updateSupport = lenientQueryBooleanOf(legacySingleParameter(query, 'updateSupport'))
  const contentType = request.headers.get('content-type')
  if (!isMultipartContentType(contentType)) {
    // 与 `PlatformWeb.kt` 的 `respondRequestBodyError()` 逐字相同。
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const parts = parseMultipartBody(contentType, rawBytes ?? new Uint8Array(0))
  let fileBytes: Uint8Array | null = null
  for (const part of parts) {
    // 逐 part 判，顺序就是 Kotlin `forEachPart {}` 的顺序（见文件头第 4 步）。
    if (part.fileName !== null) {
      if (part.name === 'file') {
        if (part.bytes.length > MAX_EXCEL_FILE_BYTES) {
          throw platformError('validation', 'Excel 文件不能超过 10 MB')
        }
        fileBytes = part.bytes
      }
      continue
    }
    if (part.name === 'updateSupport') {
      updateSupport = strictFormBooleanOf(new TextDecoder('utf-8').decode(part.bytes))
    }
  }
  if (fileBytes === null) {
    throw platformError('validation', 'Excel 文件不能为空')
  }
  return { bytes: fileBytes, updateSupport }
}

/**
 * query 通道：`String?.toBoolean()` 的语义 —— 只有 `"true"`（trim、大小写不敏感）
 * 为真，其余（含 `null`、空串、`abc`、`1`）一律 **false**，不抛错。
 *
 * 与 {@link strictFormBooleanOf} 的分工见 {@link postExcelUploadOf} 文件头的表。
 */
function lenientQueryBooleanOf(value: string | null): boolean {
  return value?.trim().toLowerCase() === 'true'
}

/**
 * form part 通道：`String?.toOptionalBoolean("updateSupport")` 逐字翻译。
 *
 * 空白 → `false`（Kotlin 的 `isNullOrBlank()` → `null`，调用方 `?: false`）；
 * `true` / `false`（trim、大小写不敏感）→ 布尔；其余 **400**。
 */
function strictFormBooleanOf(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    return false
  }
  const normalized = trimmed.toLowerCase()
  if (normalized === 'true') {
    return true
  }
  if (normalized === 'false') {
    return false
  }
  throw platformError('validation', '请求参数 updateSupport 必须是 true 或 false')
}

/** `CrudExcelController.MAX_EXCEL_FILE_BYTES`。 */
const MAX_EXCEL_FILE_BYTES = 10 * 1024 * 1024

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
