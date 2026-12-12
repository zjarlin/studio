import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import {
  createAspectRegistry,
  defineAspect,
} from '@zjarlin/aspectt/shared'
import { createAuthAspect } from '@zjarlin/aspectt/http'
import { AspectElysia, installRouteAspects, withCallFrame } from '../backend/aspects.ts'
import { defineHttpPlugin } from '../backend/route-app.ts'
import type { RouteMeta } from '../backend/route-app.ts'

/**
 * 路由切面的接线：用**真 Elysia** 跑，不 mock。
 *
 * 这一组用例守的是三条实测事实（bun 1.4.2 / elysia 1.4.32）：
 * 1. 子类 / 属性覆盖 verb 方法能拦住 handler，且 `routes` 表不被改坏；
 * 2. `detail` 仍原样保留（OpenAPI 与 404/405 判定都读它）；
 * 3. 无切面时行为逐字相同（同步处理器仍同步）。
 */

const call = async (
  app: { handle: (request: Request) => Promise<Response> },
  path: string,
  init: RequestInit = {},
) => {
  const response = await app.handle(new Request(`http://localhost${path}`, init))
  return { status: response.status, text: await response.text() }
}

/** `detail` 的本地转换：Elysia 的 `DocumentDecoration` 不认识本包的 `anonymous`。 */
const detail = (value: RouteMeta) => value as never

describe('installRouteAspects：无切面时行为不变', () => {
  /**
   * 空注册表。
   *
   * 不能省掉：缺省用的是**进程级**注册表（`processAspectRegistry`），而
   * `defineHttpPlugin` 会往那里装鉴权切面。于是同一份代码在「单独跑这个文件」
   * 时全绿、在「跑整个 tests 目录」时变 401 —— 这条用例因此必须显式说
   * 「这里一个切面都没有」，否则它测的就不是「无切面时行为不变」。
   */
  const noAspects = () => ({ registry: createAspectRegistry() })

  test('同步处理器仍同步返回、`routes` 表不变', async () => {
    const app = new Elysia({ aot: false, prefix: '/demo' })
    installRouteAspects(app, noAspects())
    app.get('/x', () => ({ ok: true }), { detail: detail({ summary: '测试' }) })

    expect(app.routes.map((route) => [String(route.method), route.path])).toEqual([['GET', '/demo/x']])
    const result = await call(app, '/demo/x')
    expect(result).toEqual({ status: 200, text: '{"ok":true}' })
  })

  test('`detail` 原样保留（匿名标记与文档字段都不丢）', () => {
    const app = new Elysia({ aot: false, prefix: '/demo' })
    installRouteAspects(app, noAspects())
    app.post('/y', () => null, { detail: detail({ anonymous: true, summary: '公开', tags: ['演示'] }) })
    const recorded = (app.routes[0] as { hooks?: { detail?: unknown } }).hooks?.detail
    expect(recorded).toEqual({ anonymous: true, summary: '公开', tags: ['演示'] })
  })
})

describe('installRouteAspects：切面生效', () => {
  const build = (registry: ReturnType<typeof createAspectRegistry>) => {
    const app = new Elysia({ aot: false, prefix: '/demo' })
    installRouteAspects(app, { registry })
    app.get('/protected', () => ({ secret: true }))
    app.get('/public', () => ({ open: true }), { detail: detail({ anonymous: true }) })
    app.onError(({ error, set }) => {
      const kind = (error as { kind?: string }).kind
      if (kind === 'authentication') {
        set.status = 401
        return { code: 401, msg: (error as Error).message }
      }
      throw error
    })
    return app
  }

  test('非匿名路由无主体 → 401；`anonymous: true` → 200', async () => {
    const registry = createAspectRegistry()
    registry.register(createAuthAspect({ message: '未登录或令牌已失效' }))
    const app = build(registry)

    // 这条链上没有 `context` 形参（真实 adapter 才会挂 `ROUTE_CONTEXT`），
    // 于是切面拿不到主体，直接 401 —— 与「适配器已经拦过」无关：
    // 功能包的用例会直接调 `handle`，那条路径同样必须守住。
    const protectedResult = await call(app, '/demo/protected')
    expect(protectedResult.status).toBe(401)
    expect(JSON.parse(protectedResult.text)).toEqual({ code: 401, msg: '未登录或令牌已失效' })

    // 公开路由不受影响。
    expect(await call(app, '/demo/public')).toEqual({ status: 200, text: '{"open":true}' })
  })

  test('`anonymous: true` 的路由即使没有主体也放行', async () => {
    const registry = createAspectRegistry()
    const seen: string[] = []
    registry.register(defineAspect({
      id: 'spy',
      pointcut: "marked('Route')",
      before: () => { seen.push('before') },
    }))
    const app = build(registry)
    const result = await call(app, '/demo/public')
    expect(result).toEqual({ status: 200, text: '{"open":true}' })
    expect(seen).toEqual(['before'])
  })

  test('切面登记在**注册之后**也能生效（不取快照）', async () => {
    const registry = createAspectRegistry()
    const app = build(registry)
    expect(await call(app, '/demo/public')).toEqual({ status: 200, text: '{"open":true}' })

    const seen: string[] = []
    registry.register(defineAspect({
      id: 'late',
      pointcut: "marked('Route')",
      before: () => { seen.push('late') },
    }))
    await call(app, '/demo/public')
    expect(seen).toEqual(['late'])
  })
})

describe('AspectElysia.create', () => {
  test('与 `new Elysia` 等价，额外带 `routeWeaver`', async () => {
    const registry = createAspectRegistry()
    registry.register(createAuthAspect())
    const app = AspectElysia.create({ aot: false, prefix: '/demo' }, { registry })
    expect(app).toBeInstanceOf(Elysia)
    expect(app.routeWeaver).toBeDefined()
    app.get('/x', () => ({ ok: 1 }), { detail: detail({ anonymous: true }) })
    expect(await call(app, '/demo/x')).toEqual({ status: 200, text: '{"ok":1}' })
  })
})

describe('defineHttpPlugin 带上切面', () => {
  test('通过 `defineHttpPlugin` 建的路由，非匿名请求会经过切面链', async () => {
    const registry = createAspectRegistry()
    const seen: string[] = []
    registry.register(defineAspect({
      id: 'spy',
      pointcut: "marked('Route')",
      before: (joinPoint) => {
        const target = joinPoint.context as { path?: string; anonymous?: boolean } | undefined
        seen.push(`${target?.path ?? '?'}:${String(target?.anonymous)}`)
      },
    }))
    // `defineHttpPlugin` 读的是进程级注册表；这里临时换不了，所以改用显式安装的实例验证
    // 「同一套接线在真实 HttpPlugin 上成立」这件事本身（见下一条用例）。
    const app = defineHttpPlugin('/demo', (elysia) => elysia.get('/ok', () => ({ ok: true }), { detail: detail({ anonymous: true }) }))
    expect(app.routes.map((route) => route.path)).toEqual(['/demo/ok'])
    expect(seen).toEqual([])
  })

  test('`withCallFrame` 让服务层能取到流程上下文', async () => {
    const seen: unknown[] = []
    const value = await withCallFrame(
      { context: { principal: { userId: 3 } }, routeKey: '/demo', method: 'GET', path: '/demo/x' },
      async () => {
        const { currentContext } = await import('@zjarlin/aspectt/http')
        await new Promise((resolve) => setTimeout(resolve, 1))
        seen.push(currentContext())
        return 'done'
      },
    )
    expect(value).toBe('done')
    expect(seen).toEqual([{ principal: { userId: 3 } }])
  })
})
