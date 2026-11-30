import type { HttpContext } from '@zjarlin/platform-http/shared'
import {
  defineRouteApp,
  receiveJsonBody,
  requirePrincipalOf,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import {
  legacyIdentifier,
  legacySingleParameter,
  type LegacyCrudMetadata,
} from '@zjarlin/system-api/backend'
import {
  parseRoleDataScopeCommand,
  parseRoleMenuCommand,
  parseUserRoleCommand,
  type PermissionService,
} from './permission.ts'
/**
 * `/system/permission` 五条路由。
 *
 * 与 Kotlin `installPermissionEndpoints` 逐条对应（`PermissionController.kt`）：
 *
 * ```
 * GET  /list-role-menus?roleId=      → listRoleMenuIds
 * POST /assign-role-menu             → assignRoleMenus
 * POST /assign-role-data-scope       → assignRoleDataScope
 * GET  /list-user-roles?userId=      → listUserRoleIds
 * POST /assign-user-role             → assignUserRoles
 * ```
 *
 * ## 两条 GET 用 `legacySingleParameter` + `legacyIdentifier`
 *
 * Kotlin 是 `val roleId: Long by call.queryParameters` —— Ktor 的委托语义是
 * 「重复键抛 `ParameterConversionException`」，所以 `?roleId=1&roleId=155` 回
 * **`400 请求参数 roleId 格式错误`**（实测），而不是「取第一个」。这与 CRUD 条件
 * 参数（`legacyFirstParameter`，重复取第一个且不报错）是**两条**路径，
 * 不要统一。
 *
 * `?roleId=`（空串）是 `格式错误`，完全不带才是 `不能为空` —— 这两句被前端分成
 * 不同提示，`legacyIdentifier` 里已经钉住。
 *
 * ## 三条 POST 用 `receiveJsonBody`（严格 JSON）
 *
 * Kotlin 是 `call.receive<T>()`：`Content-Type` 必须正好是 `application/json`
 * （容忍 `; charset=…` 与大小写），空体 / 坏 JSON / 数组 / 字面量 `null` 一律
 * `400 请求体缺失、格式错误或 Content-Type 不受支持`。实测 `text/plain` +
 * 合法 JSON 也是 400。
 *
 * 这与 `/system/dept` 写侧的 `receiveText()` 通道**相反**（那条不看
 * `Content-Type`、空体视为「不带条件」）。同一个包里两条通道并存，照抄。
 *
 * ## 鉴权在解析请求体**之前**
 *
 * 无令牌打 `POST /assign-role-menu` 带坏 JSON 在 JVM 上是 401 而不是 400
 * （实测匿名矩阵），否则错误文案会泄露「这个端点存在」。适配器已经拦过一次，
 * 这里是与 role / dept 一致的**兜底** —— 功能包的用例直接调 `handle` 时走的是
 * 这一条。
 */
export function permissionRouteApp(permission: PermissionService): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(PERMISSION_ROUTE_KEY, (app) =>
    app
      .get('/list-role-menus', ({ context, request }) =>
        permission.listRoleMenuIds(
          context,
          legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'roleId'), 'roleId'),
        ), { detail: { summary: '查询角色已授权的菜单编号', tags: [PERMISSION_META.tag] } })
      .get('/list-user-roles', ({ context, request }) =>
        permission.listUserRoleIds(
          context,
          legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'userId'), 'userId'),
        ), { detail: { summary: '查询用户已授权的角色编号', tags: [PERMISSION_META.tag] } })
      .post('/assign-role-menu', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        return permission.assignRoleMenus(
          context,
          parseRoleMenuCommand(receiveJsonBody(rawBody, request.headers.get('content-type'))),
        )
      }, { detail: { summary: '为角色分配菜单权限', tags: [PERMISSION_META.tag] } })
      .post('/assign-role-data-scope', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        return permission.assignRoleDataScope(
          context,
          parseRoleDataScopeCommand(
            receiveJsonBody(rawBody, request.headers.get('content-type')),
          ),
        )
      }, { detail: { summary: '为角色分配数据范围', tags: [PERMISSION_META.tag] } })
      .post('/assign-user-role', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        return permission.assignUserRoles(
          context,
          parseUserRoleCommand(receiveJsonBody(rawBody, request.headers.get('content-type'))),
        )
      }, { detail: { summary: '为用户分配角色', tags: [PERMISSION_META.tag] } }))
}

/**
 * `/system/permission`，与 Kotlin `PermissionController.routeKey` 逐字一致。
 *
 * 它**不是** `/system/user` 或 `/system/role` 的子路径：适配器按最长前缀分流，
 * 挂到那两个下面都会让本路由的 `NOT_HANDLED` 落到隔壁模块的兜底上。
 */
const PERMISSION_ROUTE_KEY = '/system/permission'

/**
 * 接口文档元数据。
 *
 * 五条端点全是**授权命令**，没有 CRUD 词表可用（`CrudOperation` 的十二个动作
 * 里没有「授权」），所以 `displayName` 只用于分栏，五条 summary 各自写在注册行上。
 */
const PERMISSION_META: LegacyCrudMetadata = { displayName: '授权', tag: '授权' }

/** 与 `route.ts` 里那几处同义；`Request` 上没有直接可用的 `URLSearchParams`。 */
function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}
