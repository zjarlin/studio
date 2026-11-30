/**
 * `/system/user` 的旧协议路由。
 *
 * 十四个 CRUD 端点 + 三个 Excel 端点：
 *
 * | 端点 | 方法 | 服务 |
 * | --- | --- | --- |
 * | `simple-list` / `list-all-simple` | GET | `UserReadService.findSimpleList` |
 * | `page` | GET | `UserReadService.findPage` |
 * | `get` | GET | `UserReadService.findOne` |
 * | `list-by-condition` | **只有** POST | `UserReadService.findListByCondition` |
 * | `create` / `upsert` | POST | `UserWriteService` |
 * | `update` / `update-password` / `update-status` | PUT | `UserWriteService` |
 * | `delete` / `delete-list` | DELETE | `UserWriteService` |
 * | `export-excel` / `get-import-template` / `import` | GET / GET / POST | `UserExcelService` |
 *
 * ## 为什么只有两个 SIMPLE_LIST 别名
 *
 * Kotlin 的 `CrudController.SIMPLE_LIST_PATHS` 是六条，但 `SystemUserController`
 * **覆盖了** `installEndpoints()`，手写了两条 `get("/simple-list")` /
 * `get("/list-all-simple")`，没有调用父类的 `registerCrudOperations` 里的别名循环。
 * 所以 `/system/user/list` / `/list-all` / `/list-simple` 在 JVM 上是 **404**，
 * 而 `GET /list-by-condition` 是 **405**（POST 那条存在、GET 叶子没有）。
 *
 * 照抄那六条会让匿名探测从 404 变成 401 —— 那是「凭空多出一条真路由」的典型症状，
 * 而 `/system/user` 这一片是权限系统里最容易被探测的路径。
 *
 * ## 匿名矩阵（182 实测，18 行 × 4 列）
 *
 * ```
 * /system/user/create             405|-        200|401  405|-      405|-
 * /system/user/upsert             405|-        200|401  405|-      405|-
 * /system/user/update             405|-        405|-    200|401    405|-
 * /system/user/delete             405|-        405|-    405|-      200|401
 * /system/user/delete-list        405|-        405|-    405|-      200|401
 * /system/user/get                200|401      405|-    405|-      405|-
 * /system/user/page               200|401      405|-    405|-      405|-
 * /system/user/simple-list        200|401      405|-    405|-      405|-
 * /system/user/list-all-simple    200|401      405|-    405|-      405|-
 * /system/user/list-by-condition  405|-        200|401  405|-      405|-
 * /system/user/update-password    405|-        405|-    200|401    405|-
 * /system/user/update-status      405|-        405|-    200|401    405|-
 * /system/user/export-excel       200|401      405|-    405|-      405|-
 * /system/user/get-import-template 200|401     405|-    405|-      405|-
 * /system/user/import             405|-        200|401  405|-      405|-
 * ```
 *
 * 这张表由宿主 `backend-ts/tests/contracts/anonymous-matrix.test.ts` 逐格回放。
 *
 * ## 三条 Excel 端点：现在是真实现
 *
 * `export-excel` / `get-import-template` / `import` 在 JVM 上是**存在**的
 * （`SystemUserController` 同时实现 `CrudController` 与 `ExcelController`），
 * 匿名探测回 401 而不是 404，所以它们必须进路由表。
 *
 * 它们**曾经**是 `reserved`（`NOT_HANDLED` → 404 `请求地址不存在`）。现在是真实现
 * （{@link UserExcelService}）：`mergeRoutes` 的判据是「已实现的端点不能再列进
 * `reserved`」，两边同时改才不留清单。
 *
 * ## 用户是全仓第一个 `customImport = true` 的模型
 *
 * 于是三条端点的**列来源**与角色/岗位不同：模板的 13 列来自功能包
 * （`SYSTEM_USER_IMPORT_COLUMNS`），而契约的 `importColumns` 只用来算导出的
 * `required` / `options`。语义在 `system-api/backend/excel/operations.ts` 的
 * `templateColumns` 分支里，这里只做协议翻译。
 *
 * ## 写侧的请求体通道与部门 / 角色一致
 *
 * `SystemUserController` 的三条写端点都是 `call.receive<SystemUser>()`，所以判据是
 * {@link receiveJsonBody}（只认 `application/json`、空体与字面量 `null` 都拒），
 * **不是**部门那条宽容的 `receiveCrudWriteBody`。`update-password` / `update-status`
 * 同理（`call.receive<UserPasswordCommand>()`）。
 *
 * 次序永远是「先鉴权、再解析请求体」：无令牌打 `POST /create` 带坏 JSON 在 JVM 上是
 * **401**（182 实测），不是 400 —— 否则错误文案会泄露「这个端点存在」。
 */
import type { LegacyRouteSpec } from '@zjarlin/system-api/shared'
import {
  crudDetailOf,
  crudRouteSpecs,
  excelDetailOf,
  excelExportConditionsOf,
  excelFileResponse,
  excelUploadOf,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacyOptionalLong,
  legacySingleParameter,
  queryDateTimeRange,
  requireLegacyPrincipal,
  withExcelValidation,
  type LegacyCrudMetadata,
} from '@zjarlin/system-api/backend'
import type { HttpContext } from '@zjarlin/platform-http/shared'
import { visitTenantIdOf } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  receiveTextBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'

import type { UserPageQuery } from '../service/user-read.ts'
import { UserReadService } from '../service/user-read.ts'
import { UserWriteService } from '../service/user-write.ts'
import { UserExcelService } from '../user-excel.ts'

/** `/system/user`，与 Kotlin `SystemUserController.routeKey` 逐字一致。 */
const USER_ROUTE_KEY = '/system/user'

/**
 * 接口文档元数据：`summary` = 动作 + 「用户」，分栏只有一个词。
 *
 * 三条 Excel 与九项 CRUD 走同一份词表；`update-password` / `update-status` 这两个
 * 用户独有的动作不在 `CrudOperation` 里，它们各自在注册那一行写 summary，但
 * `tag` 仍取这一份 —— 分栏词不该因为「这条不在词表里」而换一个。
 */
const USER_META: LegacyCrudMetadata = { displayName: '用户', tag: '用户' }

/**
 * **只有两个**别名，顺序照抄 `installUserEndpoints`（`list-all-simple` 在前）。
 *
 * 六条变两条这件事见文件头第二节：多一条就是 404 → 401 的偏差。
 */
const USER_SIMPLE_LIST_ALIASES: readonly string[] = ['/list-all-simple', '/simple-list']

/** `DEFAULT_USER_PAGE_SIZE`（`SystemUserController.kt` 的最后一行常量）。 */
const DEFAULT_USER_PAGE_SIZE = 10

/** `pageNo ?: 1`（`toUserPageQuery()` 里的 `?:`）。 */
const DEFAULT_USER_PAGE_NO = 1

@Single(ApiController)
export class UserController extends ApiController {
  /** `/system/user`。 */
  readonly routeKey = USER_ROUTE_KEY

  /**
   * 十四 + 三端点的路由树。
   *
   * **在构造函数里赋值**（不是字段初始化器）：`super()` → 字段初始化器 → 参数属性
   * 赋值的顺序会让字段初始化器阶段的 `this.read` 是 `undefined`。handler 是闭包、
   * 这里其实也不会崩，但与 `PostController` / 部门那三个 Controller 保持同一种写法，
   * 读代码的人不必再判断一次求值顺序。
   */
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(UserReadService) private readonly read: UserReadService,
    @inject(UserWriteService) private readonly write: UserWriteService,
    /**
     * Excel 三端点。
     *
     * **必需注入**，不是可选 —— 与 `RoleController` 的第三位同一个写法。
     *
     * 这里曾经写成 `@unmanaged() excel?: UserExcelService`（为了「单元用例不必造
     * 真库与契约」），而那是一个**装配级缺陷**：`@unmanaged()` 的语义是
     * 「容器不为这一位注入」，于是容器里的 `UserExcelService` 永远递不进来 ——
     * `RoleController` 好端端地能导出，而 `/system/user/export-excel` 每条都是
     * 500「服务器内部错误」（`requireExcel()` 抛的错被 `normalizeError` 归一）。
     * 症状与「服务没实现」一模一样，只有打真应用才看得见。
     *
     * 单元用例要「没装配」那一支时显式传 `undefined`（见
     * `user-route.test.ts` 的「未装配」用例），把可选性留在**调用方**而不是
     * 交给容器 —— 容器里没有「缺一个」的正当情形。
     */
    @inject(UserExcelService) private readonly excel: UserExcelService,
  ) {
    super()
    this.routeApp = this.defineRoutes()
  }

  /**
   * 两个 `SIMPLE_LIST` 别名（**忽略全部 query 参数**）。
   *
   * `findSimpleList()` 一个参数都不收：实测 `?status=0` / `?status=abc` /
   * `?pageNo=99` / `?pageSize=1` 都回同一份列表、不报错 —— 因为 Kotlin 那两条
   * `get("/simple-list")` 的 lambda 里根本没碰 `call.queryParameters`。
   * 这里也**不解析**它们：解析了就会把「参数合法但被忽略」变成「参数非法就 400」。
   */
  private installSimpleListAliases(app: AnyElysia): AnyElysia {
    let configured = app
    for (const alias of USER_SIMPLE_LIST_ALIASES) {
      configured = configured.get(alias, ({ context }) => {
        // 适配器已经按路由表匹配过、并按 `anonymous` 收过主体；这里保留一次兜底
        // 判断 —— 功能包的用例直接调 `handle`（不经过适配器）。
        requireLegacyPrincipal(context)
        return this.read.findSimpleList(visitTenantIdOf(context))
      }, { detail: crudDetailOf(USER_META, 'SIMPLE_LIST') })
    }
    return configured
  }

  private defineRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(USER_ROUTE_KEY, (app) =>
      this.installSimpleListAliases(app)
        .get('/page', ({ request, context }) => {
          requireLegacyPrincipal(context)
          const query = searchParamsOf(request)
          // ⚠️ 六个条件的解析顺序就是 `toUserPageQuery()` 的逐行顺序：
          // `createTime → username → mobile → status → deptId → roleId`，而
          // `pageNo` / `pageSize` 在**这六个之后**。实测 `?pageNo=abc&pageSize=abc`
          // 报 `pageNo`、`?status=abc&pageSize=abc` 报 `status`、`?mobile=a&mobile=b&status=abc`
          // 报 `mobile`。内联或换序都会换掉报错的参数名。
          const pageQuery = userPageQueryOf(query)
          const pageNo = legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo')
            ?? DEFAULT_USER_PAGE_NO
          const pageSize = legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize')
            ?? DEFAULT_USER_PAGE_SIZE
          return this.read.findPage(pageNo, pageSize, pageQuery, visitTenantIdOf(context))
        }, { detail: crudDetailOf(USER_META, 'PAGE') })
        .get('/get', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return this.read.findOne(
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
            visitTenantIdOf(context),
          )
        }, { detail: crudDetailOf(USER_META, 'GET') })
        // `POST list-by-condition` 是**读**：Kotlin 走 `receiveOptionalCrudEntity` =
        // `receiveText()` + `readValue`，所以判据是宽容的 {@link receiveTextBody}
        // （空体 / `null` / 坏 Content-Type 都能进），**不是**写侧那条严格的
        // `receiveJsonBody`。
        .post('/list-by-condition', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return this.read.findListByCondition(receiveTextBody(rawBody), visitTenantIdOf(context))
        }, { detail: crudDetailOf(USER_META, 'LIST_BY_CONDITION') })
        .post('/create', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.write.create(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        }, { detail: crudDetailOf(USER_META, 'CREATE') })
        .post('/upsert', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.write.upsert(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        }, { detail: crudDetailOf(USER_META, 'UPSERT') })
        .put('/update', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.write.update(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
        }, { detail: crudDetailOf(USER_META, 'UPDATE') })
        // 两条 `PUT` 的请求体是 `UserPasswordCommand` / `UserStatusCommand`，同样走
        // `receive<T>()` 的严格通道。**注意方法**：`update-password` 在 JVM 上是 PUT
        // （`installUserEndpoints` 里 `put("/update-password")`），写成 POST 会让
        // 匿名矩阵那两行从 `405|- 405|- 200|401` 变成 `405|- 200|401 405|-`。
        .put('/update-password', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.write.updatePassword(
            context,
            receiveJsonBody(rawBody, request.headers.get('content-type')),
          )
        }, { detail: { summary: '重置用户密码', tags: [USER_META.tag] } })
        .put('/update-status', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.write.updateStatus(
            context,
            receiveJsonBody(rawBody, request.headers.get('content-type')),
          )
        }, { detail: { summary: '修改用户状态', tags: [USER_META.tag] } })
        .delete('/delete', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return this.write.delete(
            context,
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')),
          )
        }, { detail: crudDetailOf(USER_META, 'DELETE') })
        .delete('/delete-list', ({ request, context }) => {
          requireLegacyPrincipal(context)
          // `?ids=1,2` 在 JVM 上是 **400**（`val ids: List<Long>` 的每个取值各转一个
          // `Long`，逗号不是分隔符），只有 `?ids=1&ids=2` 合法。`legacyIdentifiers`
          // 逐字复刻这条，**不要**在这里补一层逗号切分 —— 前端的
          // `deleteUserList()` 正是 `ids.join(',')`，补切分就等于悄悄修掉一个
          // 前端 bug，而迁移的判据是「同一请求两端同结果」。
          return this.write.deleteList(
            context,
            legacyIdentifiers(searchParamsOf(request), 'ids'),
          )
        }, { detail: crudDetailOf(USER_META, 'DELETE_LIST') })
        // ③ Excel 三端点。两条是**二进制响应**（`rawResponse`），一条是**原始字节
        // 请求体**（`rawBody`）—— 四个开关里两个各自只出现一次。
        //
        // 语义在平台层（`system-api/backend/excel/`），本文件的三个 handler 与
        // `/system/role` / `/system/post` 的同名端点逐字同形：判据只有一份。
        .get(
          '/export-excel',
          async ({ request, context }) => {
            requireLegacyPrincipal(context)
            const file = await requireExcel(this.excel).export(
              excelExportConditionsOf(searchParamsOf(request)),
              visitTenantIdOf(context),
            )
            return excelFileResponse(file)
          },
          { detail: { ...excelDetailOf(USER_META, 'EXPORT'), rawResponse: true } },
        )
        .get(
          '/get-import-template',
          async ({ context }) => {
            requireLegacyPrincipal(context)
            return excelFileResponse(
              await requireExcel(this.excel).importTemplate(visitTenantIdOf(context)),
            )
          },
          { detail: { ...excelDetailOf(USER_META, 'TEMPLATE'), rawResponse: true } },
        )
        .post(
          '/import',
          async ({ rawBytes, request, context }) => {
            requireLegacyPrincipal(context)
            // 6 步上传判据（两条布尔通道 + 10MB + 缺 `file` part）在平台层；
            // 用户与角色/岗位逐字相同。
            const upload = excelUploadOf(rawBytes, request)
            // `ExcelValidationError` → 400：不翻的话「表头不匹配 / 缺必填 /
            // 强转失败 / 解析失败」会一路冒成 `500 服务器内部错误`，而 JVM 是 400。
            return await withExcelValidation(
              () => requireExcel(this.excel).import(upload.bytes, upload.updateSupport, context),
            )
          },
          { detail: { ...excelDetailOf(USER_META, 'IMPORT'), rawBody: true } },
        ),
    )
  }
}

/**
 * 用户的 Excel 能力是**全开**的（`exportEnabled` + `importEnabled`）。
 *
 * 与岗位 / 角色相同、与部门不同：部门三个路径在 JVM 上四个方法全 404（没有
 * `ExcelController`），用户与岗位则有 —— 匿名矩阵里这三条必须是 `200|401`。
 *
 * 这三条**曾经**叫 `userExcelReserved()`（`NOT_HANDLED` → 404 `请求地址不存在`），
 * 现在是真实现：`mergeRoutes` 的判据是「已实现的端点不能再列进 `reserved`」，
 * 两边同时改才不留清单。
 */
export const USER_EXCEL_ROUTE_SPECS: readonly LegacyRouteSpec[] = crudRouteSpecs(USER_ROUTE_KEY, {
  operations: [],
  excel: { exportEnabled: true, importEnabled: true },
  metadata: USER_META,
})

/** Excel 服务实例；缺省是**装配事故**，不是「这条端点不存在」。 */
function requireExcel(excel: UserExcelService | undefined): UserExcelService {
  if (excel === undefined) {
    throw new Error('用户 Excel 能力未装配：请在 UserController 传入 UserExcelService')
  }
  return excel
}

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/**
 * `toUserPageQuery()` 的六个条件，**顺序即错误优先级**（见 `UserPageQuery` 的注释）。
 *
 * 三条与别的模块不同、且都必须照抄：
 * - `createTime` 是**区间**（`queryDateTimeRange`，最多两段）；
 * - `username` / `mobile` 是 `String?` 的委托：**重复键 400**（`legacySingleParameter`），
 *   而部门 / 角色那边同名参数用的是 `legacyFirstParameter`（重复键取第一个）；
 * - `deptId` / `roleId` 是 **int64**（`legacyOptionalLong`）：`?deptId=2147483648`
 *   是**合法**的（越 int32、在 int64 内），按 int32 判会把它变成 400。
 */
function userPageQueryOf(query: URLSearchParams): UserPageQuery {
  const createTime = queryDateTimeRange(query, 'createTime')
  const username = legacySingleParameter(query, 'username')
  const mobile = legacySingleParameter(query, 'mobile')
  const status = legacyOptionalInt(legacySingleParameter(query, 'status'), 'status')
  const deptId = legacyOptionalLong(legacySingleParameter(query, 'deptId'), 'deptId')
  const roleId = legacyOptionalLong(legacySingleParameter(query, 'roleId'), 'roleId')
  return {
    createTimeRange: createTime,
    username,
    mobile,
    status,
    deptId,
    roleId,
  }
}
