import { describe, expect, test } from 'bun:test'
import { ROUTE_CONTEXT } from '@zjarlin/platform-http/backend'
import { principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { permissionHttpPlugin, type PermissionService } from '../backend/index.ts'

/**
 * `/system/permission` 五条的 REST 权限闸门。
 *
 * 判据与 JVM `web-runtime` 的 `ApiRequestSecurity`（`RestPermission.isGrantedBy`）一致：
 * `*:*` 全放行；`METHOD:/path` 精确匹配；同方法下 `*` 匹配单段；`/**` 匹配前缀。
 * 这里刻意走 Elysia 的 `app.handle(Request)` 而不是旧的 `HttpPlugin.handle({…})`
 * 适配器 —— 后者是迁移期夹具，`createRoutePlugin` 已改成官方插件入口。
 */

function signedIn(permissions: readonly string[]): HttpContext {
  return {
    principal: principal({
      userId: 9,
      userType: 2,
      tenantId: '2002',
      permissions,
      roles: [],
    }),
    visitTenantId: '2002',
    accessToken: 'permission-test-token',
  }
}

const ANONYMOUS: HttpContext = { principal: null, visitTenantId: '2002', accessToken: null }

function serviceDouble(): { calls: string[]; service: PermissionService } {
  const calls: string[] = []
  const service = {
    listRoleMenuIds: async () => {
      calls.push('list-role-menus')
      return ['2']
    },
    listUserRoleIds: async () => {
      calls.push('list-user-roles')
      return ['2']
    },
    assignRoleMenus: async () => {
      calls.push('assign-role-menu')
      return true
    },
    assignRoleDataScope: async () => {
      calls.push('assign-role-data-scope')
      return true
    },
    assignUserRoles: async () => {
      calls.push('assign-user-role')
      return true
    },
  } as unknown as PermissionService
  return { calls, service }
}

interface Result {
  readonly status: number
  readonly body: unknown
  readonly text: string
}

async function call(
  app: ReturnType<typeof permissionHttpPlugin>,
  method: 'GET' | 'POST',
  path: string,
  context: HttpContext,
  body?: string,
): Promise<Result> {
  const request = new Request(`http://localhost${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { body, headers: { 'content-type': 'application/json' } }),
  })
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = context
  const response = await app.handle(request)
  const text = await response.text()
  let parsed: unknown = text
  try {
    parsed = JSON.parse(text)
  } catch {
    // 非 JSON 响应保留原文，断言会直接显示它。
  }
  return { status: response.status, body: parsed, text }
}

const ROUTES = [
  ['GET', '/system/permission/list-role-menus?roleId=155'],
  ['GET', '/system/permission/list-user-roles?userId=5'],
  ['POST', '/system/permission/assign-role-menu'],
  ['POST', '/system/permission/assign-role-data-scope'],
  ['POST', '/system/permission/assign-user-role'],
] as const

function errorOf(result: Result): { kind?: string; message?: string } {
  return (result.body ?? {}) as { kind?: string; message?: string }
}

describe('REST 权限闸门', () => {
  test('无任何权限：五条都是 403，且先于请求体/参数解析', async () => {
    const { calls, service } = serviceDouble()
    const app = permissionHttpPlugin(service)
    const cases = [
      ['GET', '/system/permission/list-role-menus?roleId=not-a-number', 'GET:/system/permission/list-role-menus'],
      ['GET', '/system/permission/list-user-roles?userId=not-a-number', 'GET:/system/permission/list-user-roles'],
      ['POST', '/system/permission/assign-role-menu', 'POST:/system/permission/assign-role-menu'],
      ['POST', '/system/permission/assign-role-data-scope', 'POST:/system/permission/assign-role-data-scope'],
      ['POST', '/system/permission/assign-user-role', 'POST:/system/permission/assign-user-role'],
    ] as const
    for (const [method, path, value] of cases) {
      const result = await call(app, method, path, signedIn([]), method === 'POST' ? '{bad' : undefined)
      expect(result.status).toBe(403)
      expect(errorOf(result)).toMatchObject({
        kind: 'authorization',
        message: `缺少权限: ${value}`,
      })
    }
    expect(calls).toEqual([])
  })

  test('*:* 放行五条', async () => {
    const { calls, service } = serviceDouble()
    const app = permissionHttpPlugin(service)
    for (const [method, path] of ROUTES) {
      const result = await call(app, method, path, signedIn(['*:*']), method === 'POST' ? '{}' : undefined)
      expect(result.status).toBe(200)
    }
    expect(calls).toEqual([
      'list-role-menus',
      'list-user-roles',
      'assign-role-menu',
      'assign-role-data-scope',
      'assign-user-role',
    ])
  })

  test('POST:/system/permission/** 只放 POST；GET 要自己的方法权限', async () => {
    const { service } = serviceDouble()
    const app = permissionHttpPlugin(service)
    expect((await call(app, 'POST', '/system/permission/assign-role-menu', signedIn(['POST:/system/permission/**']), '{}')).status).toBe(200)
    const denied = await call(app, 'GET', '/system/permission/list-role-menus?roleId=155', signedIn(['POST:/system/permission/**']))
    expect(denied.status).toBe(403)
    expect(errorOf(denied).message).toBe('缺少权限: GET:/system/permission/list-role-menus')
  })

  test('精确路径与单段通配 * 放行；* 不跨段', async () => {
    const { service } = serviceDouble()
    const app = permissionHttpPlugin(service)
    expect((await call(app, 'GET', '/system/permission/list-role-menus?roleId=155', signedIn(['GET:/system/permission/list-role-menus']))).status).toBe(200)
    expect((await call(app, 'GET', '/system/permission/list-role-menus?roleId=155', signedIn(['GET:/system/permission/*']))).status).toBe(200)
    const extra = await call(app, 'GET', '/system/permission/list-role-menus/extra?roleId=155', signedIn(['GET:/system/permission/*']))
    expect(extra.status).toBe(404)
  })

  test('匿名仍是 401（鉴权切面在前）', async () => {
    const { service } = serviceDouble()
    const app = permissionHttpPlugin(service)
    const result = await call(app, 'POST', '/system/permission/assign-role-menu', ANONYMOUS, '{bad')
    expect(result.status).toBe(401)
  })
})
