import {
  NOT_HANDLED,
  type LegacyRouteModule,
  type LegacyRouteRequest,
  type LegacyRouteSpec,
} from '@zjarlin/system-api/shared'
import { jsonObjectBody } from '@zjarlin/system-api/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import type { AreaApi } from './contract.ts'

/**
 * `GET /system/area/get-by-ip` 的请求参数名。
 *
 * 名字叫 `ip`，实际是地区编号：Kotlin `val ip: Long by call.queryParameters`
 * 之后直接 `findById(Area, ip)`。保留这个参数名是为了不改前端契约
 * （`system-api/system/area` 的 `getAreaByIp`），不是因为这里真的解析 IP。
 */
const IP_PARAMETER = 'ip'

/**
 * `/system/area` 的旧协议路由。
 *
 * 端点集合与 Kotlin `AreaController.installAreaEndpoints` 一一对应，**少一个不加**：
 * 前端 `system-api/system/area` 只用了 `tree` 与 `get-by-ip`，另外三个
 * （`breadcrumb` / `change-parent` / `move`）是同一 Controller 上已有的能力，
 * 迁移要整只 Controller 一起搬，否则「迁了一半」比不迁更难判断。
 */
export function areaRouteModule(area: AreaApi): LegacyRouteModule {
  return {
    routeKey: '/system/area',
    // 整只 Controller 就是一个 `route("/system/area")` 块，没有 CRUD 派生端点，
    // 所以这张表就是 Kotlin 里那段 `installAreaEndpoints` 的逐条转写。
    // 182 逐个方法探过：五个端点各自只认一个方法，其余方法 405 空体；
    // `create` / `page` / `simple-list` 这类没挂的路径连静态前缀都不存在 → 404。
    routes: [
      { method: 'GET', path: '/system/area/tree' },
      { method: 'GET', path: '/system/area/get-by-ip' },
      { method: 'GET', path: '/system/area/breadcrumb' },
      { method: 'PUT', path: '/system/area/change-parent' },
      { method: 'PUT', path: '/system/area/move' },
    ],
    async handle({ request, path, query }: LegacyRouteRequest) {
      if (request.method === 'GET' && path === '/system/area/tree') {
        return area.tree(query.get('keyword'))
      }
      if (request.method === 'GET' && path === '/system/area/get-by-ip') {
        // 查不到地区时 Kotlin 回 `NullBody`，信封里是 `data: null`；
        // 返回 `null` 而不是 404 —— 前端 `AreaForm` 把它直接显示成「地址」空串。
        return area.nameByIp(query.get(IP_PARAMETER) ?? '')
      }
      if (request.method === 'GET' && path === '/system/area/breadcrumb') {
        return area.breadcrumb(query.get('nodeId') ?? '')
      }
      if (request.method === 'PUT' && path === '/system/area/change-parent') {
        const body = await jsonObjectBody(request)
        return area.changeParent({
          nodeId: requiredText(body, 'nodeId'),
          parentId: optionalText(body, 'parentId'),
        })
      }
      if (request.method === 'PUT' && path === '/system/area/move') {
        const body = await jsonObjectBody(request)
        return area.move({
          sourceId: requiredText(body, 'sourceId'),
          targetId: requiredText(body, 'targetId'),
          dropType: requiredText(body, 'dropType'),
        })
      }
      return NOT_HANDLED
    },
  }
}

/**
 * 编号字段统一按字符串读。
 *
 * 前端 Avue / `el-table-v2` 会把它当 number 提交，而雪花与外键在协议里是字符串；
 * 两种形状都要接住，但**不能**用 `String(value)` 兜底任意对象 —— 那样
 * `{"nodeId": {"$gt": 0}}` 会变成 `"[object Object]"` 再被当成编号。
 */
function requiredText(body: Readonly<Record<string, unknown>>, field: string): string {
  const value = textOf(body[field])
  if (value === null) {
    throw platformError('validation', `请求参数 ${field} 不能为空`)
  }
  return value
}

function optionalText(body: Readonly<Record<string, unknown>>, field: string): string | null {
  const value = body[field]
  if (value === undefined || value === null) {
    return null
  }
  const text = textOf(value)
  if (text === null) {
    throw platformError('validation', `请求参数 ${field} 格式错误`)
  }
  return text
}

function textOf(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length === 0 ? null : trimmed
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return String(value)
  }
  return null
}
