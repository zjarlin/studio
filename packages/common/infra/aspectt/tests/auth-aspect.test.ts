import { describe, expect, test } from 'bun:test'
import {
  authenticationError,
  createAuthAspect,
  DEFAULT_UNAUTHENTICATED_MESSAGE,
  principalOf,
} from '../http/auth-aspect.ts'
import { createRouteWeaver, ROUTE_KIND_MARK } from '../http/index.ts'
import { runInCall } from '../http/call-context.ts'
import { platformLikeError } from './support/platform-error.ts'

/**
 * 鉴权切面：一条声明守住全部非匿名路由。
 *
 * 判据的重点是**默认方向**：`anonymous` 缺省（`undefined`）也要拦。
 * 反过来（缺省放行）的失效形态是「忘了标注 = 忘了鉴权」，而它没有任何症状。
 */

const route = (patch: Partial<{ routeKey: string; method: string; path: string; anonymous: boolean | undefined }> = {}) => ({
  routeKey: '/iot/component',
  method: 'GET',
  path: '/iot/component/models/:modelId',
  anonymous: undefined as boolean | undefined,
  ...patch,
})

const weaveWith = (aspects: readonly ReturnType<typeof createAuthAspect>[]) => {
  const weaver = createRouteWeaver({ aspectsOf: () => aspects })
  return (descriptor: ReturnType<typeof route>, context: unknown) =>
    weaver.weave(descriptor, (_ctx: unknown) => 'handler-ran')(context as never)
}

describe('默认拦', () => {
  test('没写 `anonymous`（undefined）+ 无主体 → 401', async () => {
    const call = weaveWith([createAuthAspect()])
    const failure = await Promise.resolve(call(route(), { context: { principal: null } })).catch((error: unknown) => error)
    expect(platformLikeError(failure)).toEqual({ kind: 'authentication', status: 401 })
    expect((failure as Error).message).toBe(DEFAULT_UNAUTHENTICATED_MESSAGE)
  })

  test('`anonymous: false` 与未声明同等对待', async () => {
    const call = weaveWith([createAuthAspect()])
    await expect(Promise.resolve(call(route({ anonymous: false }), { context: {} }))).rejects.toThrow(/未登录/)
  })

  test('有主体时放行，处理器照常跑', async () => {
    const call = weaveWith([createAuthAspect()])
    await expect(Promise.resolve(call(route(), { context: { principal: { userId: 7 } } }))).resolves.toBe('handler-ran')
  })

  test('`anonymous: true` 直接放行（即使没有主体）', async () => {
    const call = weaveWith([createAuthAspect()])
    await expect(Promise.resolve(call(route({ anonymous: true }), { context: { principal: null } }))).resolves.toBe('handler-ran')
  })

  test('文案可配：旧协议与平台层各用各的，但同一个进程里只有一个值', async () => {
    const legacy = weaveWith([createAuthAspect({ message: '未登录或令牌已失效' })])
    await expect(Promise.resolve(legacy(route(), { context: {} }))).rejects.toThrow('未登录或令牌已失效')
  })
})

describe('显式开口的清单', () => {
  test('`anonymousRoutes` 返回 true 的路由不需要主体', async () => {
    const call = weaveWith([createAuthAspect({
      anonymousRoutes: (target) => target.path === '/iot/component/models/:modelId',
    })])
    await expect(Promise.resolve(call(route(), { context: {} }))).resolves.toBe('handler-ran')
    // 清单之外照拦。
    await expect(Promise.resolve(call(route({ path: '/iot/component/save' }), { context: {} }))).rejects.toThrow()
  })
})

describe('配置错误不静默', () => {
  test('织到非路由成员上要抛错（否则「写法不对所以永远不生效」）', async () => {
    const aspect = createAuthAspect()
    const call = aspect.handlers.before as (joinPoint: unknown) => void
    expect(() => call({
      member: { className: 'OrderService', name: 'save', kind: 'method' },
      receiver: undefined,
      args: [{ principal: { userId: 1 } }],
    })).toThrow(/只能在路由层生效/)
  })

  test('切面 id 与 order 可配（鉴权默认最外层）', () => {
    expect(createAuthAspect().id).toBe('route.auth')
    expect(createAuthAspect().order).toBe(-1000)
    expect(createAuthAspect({ id: 'legacy.auth', order: 5 }).id).toBe('legacy.auth')
  })

  test('切入点只看 `Route` 标记，不会误伤业务类', () => {
    expect(createAuthAspect().source).toBe(`marked('${ROUTE_KIND_MARK}')`)
  })
})

describe('主体来源', () => {
  test('`principalOf` 读 Elysia 上下文里的 `context.principal`', () => {
    const joinPoint = {
      member: { className: 'R', name: 'get', kind: 'method' as const },
      receiver: undefined,
      args: [{ context: { principal: { userId: 3 } } }],
    }
    expect(principalOf(joinPoint)).toEqual({ userId: 3 })
  })

  test('`principal: null` 与「没有这一位」都回 undefined（不冒充匿名对象）', () => {
    const member = { className: 'R', name: 'get', kind: 'method' as const }
    expect(principalOf({ member, receiver: undefined, args: [{ context: { principal: null } }] })).toBeUndefined()
    expect(principalOf({ member, receiver: undefined, args: [{}] })).toBeUndefined()
    expect(principalOf({ member, receiver: undefined, args: [null] })).toBeUndefined()
  })

  test('入参里没有主体时，回落到流程上下文（处理器不接收 `context` 形参的写法）', async () => {
    const aspect = createAuthAspect()
    const joinPoint = (context: unknown) => ({
      member: { className: 'IotComponentRoute', name: 'get', kind: 'method' as const },
      receiver: undefined,
      args: [{ context: {} }],
      context,
    })
    // 没有流程上下文 → 401。
    expect(() => (aspect.handlers.before as (jp: unknown) => void)(
      joinPoint({ routeKey: '/x', method: 'GET', path: '/x' }),
    )).toThrow(/未登录/)
    // 有流程上下文且其中有主体 → 放行。
    await runInCall({ context: { principal: { userId: 11 } }, label: 'GET /x' }, () => {
      expect(() => (aspect.handlers.before as (jp: unknown) => void)(
        joinPoint({ routeKey: '/x', method: 'GET', path: '/x' }),
      )).not.toThrow()
    })
  })

  test('入参里的主体优先于流程上下文（同一个值有两条到达路径时，取已验证的那份）', async () => {
    const aspect = createAuthAspect()
    const seen: unknown[] = []
    // 入参没有主体，流程上下文有 —— 走回落；把两处都放上主体时，行为一致。
    await runInCall({ context: { principal: { userId: 1 } }, label: 'GET /x' }, () => {
      seen.push(principalOf({
        member: { className: 'R', name: 'get', kind: 'method' as const },
        receiver: undefined,
        args: [{ context: { principal: { userId: 2 } } }],
      }))
    })
    expect(seen).toEqual([{ userId: 2 }])
  })
})

describe('错误形状与平台一致', () => {
  test('`authenticationError` 的 `kind` / `status` 与 `platformError` 同形', () => {
    const error = authenticationError('未登录')
    expect(error).toBeInstanceOf(Error)
    expect(error.kind).toBe('authentication')
    expect(error.status).toBe(401)
    // 形状判据：适配器与 Elysia 的 onError 都按 `kind` 查表，不看 `instanceof`。
    expect(Object.keys(error).sort()).toEqual(['kind', 'status'])
  })
})
