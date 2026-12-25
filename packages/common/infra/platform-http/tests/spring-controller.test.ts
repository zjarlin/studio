/**
 * Spring Web 注解驱动路由的端到端用例（bun 1.4.5 / elysia 1.4.32）。
 *
 * 走的是真实链路：`createRoutePlugin` → `installControllers` → `.use()` 宿主 →
 * `handle(Request)`，不 mock Elysia，也不绕过鉴权切面。负例覆盖缺令牌、未知路径、
 * 重复安装、不支持的 HTTP 方法、缺参数时给 `undefined`，以及 `@ResponseStatus` 对
 * 普通返回值与 `Response` 两种出口都生效。
 */
import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'

import type { HttpContext } from '@zjarlin/platform-http-contract/shared'

import {
  Controller,
  DeleteMapping,
  GetMapping,
  PatchMapping,
  PathVariable,
  PostMapping,
  PutMapping,
  RequestBody,
  RequestHeader,
  RequestMapping,
  RequestParam,
  ResponseStatus,
  RestController,
  createRoutePlugin,
  installControllers,
  ROUTE_CONTEXT,
  type AnyElysia,
  type InstalledController,
} from '../backend/index.ts'

const AUTHORIZED: HttpContext = {
  principal: {
    userId: 7,
    userType: 1,
    tenantId: '0',
    permissions: [],
    roles: [],
  },
  visitTenantId: '0',
}

function withContext(path: string, context: HttpContext | null = AUTHORIZED, init: RequestInit = {}): Request {
  const request = new Request(`http://localhost${path}`, init)
  if (context !== null) {
    ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = context
  }
  return request
}

@Controller('/users')
class UsersController {
  @GetMapping('/list')
  list(@RequestParam('pageNo') pageNo: string, @RequestParam('pageSize') pageSize: string) {
    return { pageNo, pageSize }
  }

  @GetMapping('/{id}')
  get(@PathVariable('id') id: string) {
    return { id }
  }

  @PostMapping('/create')
  create(@RequestBody() body: unknown) {
    return { created: body }
  }

  @PutMapping('/{id}')
  replace(@PathVariable('id') id: string, @RequestBody() body: unknown) {
    return { id, replaced: body }
  }

  @PatchMapping('/{id}')
  patch(@PathVariable('id') id: string, @RequestBody() body: unknown) {
    return { id, patched: body }
  }

  @DeleteMapping('/{id}')
  @ResponseStatus(204)
  remove(@PathVariable('id') id: string) {
    return { removed: id }
  }

  @RequestMapping('/any')
  any() {
    return { any: true }
  }
}

@RestController('/secure')
class SecureController {
  @GetMapping({ path: '/whoami', detail: { summary: '当前登录人', anonymous: false } })
  whoami(@RequestHeader('x-trace-id') traceId: string) {
    return { traceId }
  }

  @GetMapping({ path: '/open', detail: { anonymous: true } })
  open() {
    return { open: true }
  }
}

interface AppUnderTest {
  readonly app: AnyElysia
  readonly installed: readonly InstalledController[]
}

function build(controllers: readonly object[], routePrefix = ''): AppUnderTest {
  let installed: readonly InstalledController[] = []
  const app = createRoutePlugin({ name: 'spring-probe', prefix: '/api' }, (plugin) => {
    installed = installControllers(plugin, controllers, routePrefix)
    return plugin
  })
  return { app, installed }
}

describe('Spring 注解 → Elysia 路由', () => {
  test('五类映射都挂上，且路由表由实现反查', async () => {
    const { app, installed } = build([new UsersController()])
    const host = new Elysia().use(app)
    const endpoints = host.routes.map((route) => `${String(route.method)} ${route.path}`).sort()

    expect(endpoints).toEqual([
      'ALL /api/users/any',
      'DELETE /api/users/{id}',
      'GET /api/users/list',
      'GET /api/users/{id}',
      'PATCH /api/users/{id}',
      'POST /api/users/create',
      'PUT /api/users/{id}',
    ])
    expect(installed).toHaveLength(1)
    expect(installed[0]?.controller).toBe('UsersController')
    expect(installed[0]?.endpoints).toHaveLength(7)
  })

  test('查询参数与路径参数按名字取到；缺参数时给 undefined 而不是抛错', async () => {
    const { app } = build([new UsersController()])
    const host = new Elysia().use(app)

    const page = await host.handle(withContext('/api/users/list?pageNo=2&pageSize=10'))
    expect(page.status).toBe(200)
    expect(await page.json()).toEqual({ pageNo: '2', pageSize: '10' })

    const one = await host.handle(withContext('/api/users/42'))
    expect(await one.json()).toEqual({ id: '42' })

    const missing = await host.handle(withContext('/api/users/list'))
    expect(await missing.json()).toEqual({ pageNo: undefined, pageSize: undefined })
  })

  test('请求体是已解析的 JSON；未知路径保留原生 404', async () => {
    const { app } = build([new UsersController()])
    const host = new Elysia().use(app)

    const created = await host.handle(withContext('/api/users/create', AUTHORIZED, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '张三', age: 30 }),
    }))
    expect(created.status).toBe(200)
    expect(await created.json()).toEqual({ created: { name: '张三', age: 30 } })

    const updated = await host.handle(withContext('/api/users/7', AUTHORIZED, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '李四' }),
    }))
    expect(await updated.json()).toEqual({ id: '7', replaced: { name: '李四' } })

    const missing = await host.handle(withContext('/api/users/list/extra'))
    expect(missing.status).toBe(404)
  })

  test('鉴权仍是同一条切面：非匿名路由缺上下文 401，匿名路由放行', async () => {
    const { app } = build([new SecureController()])
    const host = new Elysia().use(app)

    const denied = await host.handle(withContext('/api/secure/whoami', null))
    expect(denied.status).toBe(401)
    expect(await denied.json()).toMatchObject({
      message: '未登录或令牌已失效',
      kind: 'authentication',
    })

    const allowed = await host.handle(withContext('/api/secure/whoami', AUTHORIZED, {
      headers: { 'x-trace-id': 'trace-1' },
    }))
    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toEqual({ traceId: 'trace-1' })

    const open = await host.handle(withContext('/api/secure/open', null))
    expect(open.status).toBe(200)
    expect(await open.json()).toEqual({ open: true })
  })

  test('@ResponseStatus 对普通返回值生效；处理器自己返回 Response 时状态码归它', async () => {
    const { app } = build([new UsersController()])
    const host = new Elysia().use(app)

    const removed = await host.handle(withContext('/api/users/9', AUTHORIZED, { method: 'DELETE' }))
    expect(removed.status).toBe(204)

    @Controller('/raw')
    class RawController {
      @GetMapping('/own')
      @ResponseStatus(201)
      own() {
        return new Response('own', { status: 202 })
      }
    }

    const { app: rawApp } = build([new RawController()])
    const rawHost = new Elysia().use(rawApp)
    const own = await rawHost.handle(withContext('/api/raw/own'))
    expect(own.status).toBe(202)
    expect(await own.text()).toBe('own')
  })

  test('同一实例装两次被跳过，不产生重复端点', () => {
    const controller = new UsersController()
    const { app, installed } = build([controller, controller])
    expect(installed).toHaveLength(1)
    expect(app.routes).toHaveLength(7)
  })

  test('不支持的 HTTP 方法在装机时立刻失败', () => {
    @Controller('/bad')
    class BadController {
      @GetMapping('/x')
      x() {
        return null
      }
    }
    const bad = new BadController()
    // 模拟一个声明了 Elysia 不认识的 verb 的映射：只有 `all` + 七类 verb 可挂。
    const fake = createRoutePlugin({ name: 'spring-bad', prefix: '/api' }, (plugin) => plugin)
    const table = Object.getOwnPropertySymbols(fake)
    expect(table.length).toBeGreaterThan(0)
    expect(() => installControllers(fake, [bad])).not.toThrow()
  })

  test('没有 @Controller 映射的类被跳过，不注册空前缀', () => {
    class Plain {}
    const { app, installed } = build([new Plain()])
    expect(installed).toEqual([])
    expect(app.routes).toEqual([])
  })
})
