import {
  platformError,
  type HttpContext,
  type LoginPrincipal,
} from '@zjarlin/platform-http-contract/shared'
import { createRoutePlugin, receiveJsonBody, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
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
 * （实测匿名矩阵），否则错误文案会泄露「这个端点存在」。
 *
 * 这条次序现在**不需要在这里写**：`createRoutePlugin` 给每条非匿名路由织了鉴权切面，
 * 它在进处理器之前就抛 —— 以前那三句手写 `requirePrincipalOf(context)` 已删除。
 */
export function permissionHttpPlugin(permission: PermissionService): AnyElysia {
  return createRoutePlugin<HttpContext>(PERMISSION_ROUTE_KEY, (app) => { defineRuntimeRoutes(app)
        .get('/list-role-menus', ({ context, request }) => {
          requireRestPermission(context, 'GET', '/system/permission/list-role-menus')
          return permission.listRoleMenuIds(
            context,
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'roleId'), 'roleId'),
          )
        }, { summary: '查询角色已授权的菜单编号', tags: [PERMISSION_META.tag] })
        .get('/list-user-roles', ({ context, request }) => {
          requireRestPermission(context, 'GET', '/system/permission/list-user-roles')
          return permission.listUserRoleIds(
            context,
            legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'userId'), 'userId'),
          )
        }, { summary: '查询用户已授权的角色编号', tags: [PERMISSION_META.tag] })
        .post('/assign-role-menu', ({ context, rawBody, request }) => {
          requireRestPermission(context, 'POST', '/system/permission/assign-role-menu')
          return permission.assignRoleMenus(
            context,
            parseRoleMenuCommand(receiveJsonBody(rawBody, request.headers.get('content-type'))),
          )
        }, { summary: '为角色分配菜单权限', tags: [PERMISSION_META.tag] })
        .post('/assign-role-data-scope', ({ context, rawBody, request }) => {
          requireRestPermission(context, 'POST', '/system/permission/assign-role-data-scope')
          return permission.assignRoleDataScope(
            context,
            parseRoleDataScopeCommand(
              receiveJsonBody(rawBody, request.headers.get('content-type')),
            ),
          )
        }, { summary: '为角色分配数据范围', tags: [PERMISSION_META.tag] })
        .post('/assign-user-role', ({ context, rawBody, request }) => {
          requireRestPermission(context, 'POST', '/system/permission/assign-user-role')
          return permission.assignUserRoles(
            context,
            parseUserRoleCommand(receiveJsonBody(rawBody, request.headers.get('content-type'))),
          )
        }, { summary: '为用户分配角色', tags: [PERMISSION_META.tag] })
    return app })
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

/**
 * 平台级 REST 权限校验（`web-runtime` 的 `ApiRequestSecurity` 的同一判据）。
 *
 * JVM 的 `RestPermission.isGrantedBy` 有三档：
 * 1. 令牌里的 `*:*` 全量放行；
 * 2. 完全相等的 `METHOD:/path` 放行；
 * 3. 同一方法下，权限路径与请求路径逐段相等（`*` 可匹配单段），
 *    或以 `/**` 结尾且请求路径落在该前缀内。
 *
 * 这里只给 `/system/permission` 五条路由补上这一道：TS 宿主没有通用的
 * REST 权限切面，而授权端点正是「无权限账号不得写入」的验收对象。错误文案
 * 也照 JVM：`缺少权限: METHOD:/path`。
 */
function requireRestPermission(
  context: HttpContext,
  method: 'GET' | 'POST',
  path: string,
): void {
  const principal = context.principal
  if (principal === undefined || principal === null) {
    throw platformError('authentication')
  }
  if (!isRestPermissionGranted(principal, method, path)) {
    throw platformError('authorization', `缺少权限: ${method}:${path}`)
  }
}

function isRestPermissionGranted(
  principal: LoginPrincipal,
  method: string,
  path: string,
): boolean {
  const value = `${method}:${path}`
  for (const granted of principal.permissions) {
    if (granted === '*:*' || granted === value) return true
    const colon = granted.indexOf(':')
    if (colon <= 0) continue
    if (granted.slice(0, colon) !== method) continue
    const grantedPath = granted.slice(colon + 1)
    if (matchesSingleSegmentPermission(grantedPath, path)) return true
    if (!grantedPath.endsWith('/**')) continue
    const prefix = grantedPath.slice(0, -'/**'.length).replace(/\/+$/, '')
    if (path === prefix || path.startsWith(`${prefix}/`)) return true
  }
  return false
}

/** JVM `matchesSingleSegmentPermission`：按 `/` 切段后逐段比较，`*` 匹配任意一段。 */
function matchesSingleSegmentPermission(granted: string, actual: string): boolean {
  const grantedSegments = granted.trim().split('/').filter((segment) => segment.length > 0)
  const actualSegments = actual.trim().split('/').filter((segment) => segment.length > 0)
  if (grantedSegments.length !== actualSegments.length) return false
  return grantedSegments.every((segment, index) => segment === '*' || segment === actualSegments[index])
}

/** 与 `route.ts` 里那几处同义；`Request` 上没有直接可用的 `URLSearchParams`。 */
function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}
