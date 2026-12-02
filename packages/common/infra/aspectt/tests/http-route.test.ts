import { describe, expect, test } from 'bun:test'
import {
  createRouteWeaver,
  ROUTE_KIND_MARK,
  routeClassNameOf,
  routeMemberOf,
  routeMethodNameOf,
  routeTargetIn,
  routeTargetOf,
} from '../http/index.ts'
import { defineAspect } from '../shared/index.ts'
import type { RouteDescriptor } from '../http/index.ts'

/**
 * 路由切点：把切面挂到**闭包处理器**上（`weaveClass` 够不到的那一类）。
 *
 * 用例的重心是「命中不了时不要有任何副作用」：没有切面的宿主必须与引入本层之前
 * 完全一致（同一个函数引用、同步处理器仍是同步），否则「装没装切面」会变成
 * 一个只在时延和异常栈里看得见的差异。
 */

const route = (patch: Partial<RouteDescriptor> = {}): RouteDescriptor => ({
  routeKey: '/iot/component',
  method: 'GET',
  path: '/iot/component/models/:modelId',
  anonymous: undefined,
  ...patch,
})

describe('路由签名', () => {
  test('类名从模块键派生，方法名把路径段拼进去', () => {
    expect(routeClassNameOf('/iot/component')).toBe('IotComponentRoute')
    expect(routeClassNameOf('/')).toBe('Route')
    expect(routeMethodNameOf('GET', '/iot/component/models/:modelId')).toBe('get_iot_component_models_ByModelId')
    expect(routeMethodNameOf('GET', '')).toBe('get')
  })

  test('签名带 `Route` 标记，参数个数恒为 1（Elysia 上下文）', () => {
    const member = routeMemberOf(route())
    expect(member.marks).toEqual([ROUTE_KIND_MARK])
    expect(member.parameterCount).toBe(1)
    expect(member.kind).toBe('method')
    // 匿名是**路由事实**，不是成员事实：它走 `JoinPoint.context`，不进签名。
    expect(member).not.toHaveProperty('anonymous')
  })
})

describe('没有切面时行为零改动', () => {
  test('同步处理器仍然同步返回（不因为「装了切面通道」而变成 Promise）', () => {
    const weaver = createRouteWeaver({ aspectsOf: () => [] })
    const wrapped = weaver.weave(route(), (context: { n: number }) => context.n)
    const value = wrapped({ n: 1 }) as unknown
    // 判据是「返回类型没变」而不是「引用没变」：切面集合在分发时才求值，
    // 所以注册期无法知道将来会不会命中（见 `createRouteWeaver` 的说明）。
    expect(value).toBe(1)
    expect(value).not.toBeInstanceOf(Promise)
  })

  test('返回值与异常原样穿透', async () => {
    const weaver = createRouteWeaver({ aspectsOf: () => [] })
    const payload = { deep: { value: 1 } }
    expect((weaver.weave(route(), (_context: unknown) => payload)({} as never) as unknown)).toBe(payload)
    const failure = new Error('boom')
    const throwing = weaver.weave(route(), (_context: unknown) => { throw failure })
    expect(() => throwing({} as never)).toThrow(failure)
  })

  test('切面集合是**每次分发**求值的，注册后才登记的切面也能生效', () => {
    const weaver = createRouteWeaver({ aspectsOf: () => aspects })
    let aspects = [] as ReturnType<typeof defineAspect>[]
    const handler = weaver.weave(route(), (context: { n: number }) => context.n)
    expect(handler({ n: 1 })).toBe(1)

    const seen: string[] = []
    aspects = [defineAspect({ id: 'late', pointcut: `marked('${ROUTE_KIND_MARK}')`, before: () => { seen.push('late') } })]
    // 注意：命中之后返回的是 Promise（异步模式），这正是「装了切面」的可见差别。
    return Promise.resolve(handler({ n: 2 })).then((value) => {
      expect(value).toBe(2)
      expect(seen).toEqual(['late'])
    })
  })
})

describe('切入点能选中路由', () => {
  test("`marked('Route')` 选中全部路由，`execution` 不行（它不是类方法）", () => {
    const hits: string[] = []
    const aspects = [
      defineAspect({ id: 'marked', pointcut: `marked('${ROUTE_KIND_MARK}')`, before: () => { hits.push('marked') } }),
      defineAspect({ id: 'exec', pointcut: 'execution(* IotComponentRoute.*(..))', before: () => { hits.push('exec') } }),
    ]
    const weaver = createRouteWeaver({ aspectsOf: () => aspects })
    return Promise.resolve(weaver.weave(route(), (_context: unknown) => 'ok')({} as never)).then(() => {
      // 两个都会命中：签名里既有 `Route` 标记，类名也确实是 `IotComponentRoute`。
      // 前者推荐（压不掉的字符串），后者只用于诊断定位。
      expect(hits.sort()).toEqual(['exec', 'marked'])
    })
  })

  test('按包名 + 类名精确切某一块路由：别的包不会被切到', async () => {
    const hits: string[] = []
    const aspects = [
      defineAspect({
        id: 'iot',
        pointcut: 'execution(* @zjarlin/iot-assembly-ui:IotComponentRoute.*(..))',
        before: () => { hits.push('iot') },
      }),
    ]
    const iot = createRouteWeaver({ aspectsOf: () => aspects, packageName: '@zjarlin/iot-assembly-ui' })
    await iot.weave(route(), (_context: unknown) => 'ok')({} as never)
    const system = createRouteWeaver({ aspectsOf: () => aspects, packageName: '@zjarlin/system-user' })
    await system.weave(route(), (_context: unknown) => 'ok')({} as never)
    expect(hits).toEqual(['iot'])
  })

  test('`args(1)` 命中（处理器只有一个上下文入参）', async () => {
    const hits: string[] = []
    const aspects = [defineAspect({ id: 'one', pointcut: 'args(1)', before: () => { hits.push('one') } })]
    const weaver = createRouteWeaver({ aspectsOf: () => aspects })
    await weaver.weave(route(), (_context: unknown) => 'ok')({} as never)
    expect(hits).toEqual(['one'])
  })
})

describe('路由事实透传', () => {
  test('建议里的 `JoinPoint.context` 是 RouteTarget（含 anonymous 三态）', async () => {
    const seen: unknown[] = []
    const aspects = [defineAspect({
      id: 'spy',
      pointcut: `marked('${ROUTE_KIND_MARK}')`,
      before: (joinPoint) => { seen.push(joinPoint.context) },
    })]
    const weaver = createRouteWeaver({ aspectsOf: () => aspects })
    await weaver.weave(route({ anonymous: true }), (_context: unknown) => 'ok')({} as never)
    expect(routeTargetOf(seen[0])).toEqual({
      routeKey: '/iot/component',
      method: 'GET',
      path: '/iot/component/models/:modelId',
      anonymous: true,
    })
  })

  test('`anonymous` 的三种取值不合并：true / false / undefined 各是各的', () => {
    expect(routeTargetOf({ routeKey: '/a', method: 'GET', path: '/a', anonymous: true })?.anonymous).toBe(true)
    expect(routeTargetOf({ routeKey: '/a', method: 'GET', path: '/a', anonymous: false })?.anonymous).toBe(false)
    expect(routeTargetOf({ routeKey: '/a', method: 'GET', path: '/a' })?.anonymous).toBeUndefined()
    expect(routeTargetOf(null)).toBeUndefined()
    expect(routeTargetOf({ method: 'GET' })).toBeUndefined()
  })

  test('`routeTargetIn` 两条到达路径都认', () => {
    const target = { routeKey: '/a', method: 'GET', path: '/a' }
    expect(routeTargetIn(target)?.routeKey).toBe('/a')
    expect(routeTargetIn({ routeTarget: target })?.routeKey).toBe('/a')
    expect(routeTargetIn({})).toBeUndefined()
  })

  test('处理器抛错照常传播，切面的 afterThrowing 看得到', async () => {
    const seen: string[] = []
    const aspects = [defineAspect({
      id: 'watch',
      pointcut: `marked('${ROUTE_KIND_MARK}')`,
      afterThrowing: () => { seen.push('threw') },
    })]
    const weaver = createRouteWeaver({ aspectsOf: () => aspects })
    const failure = new Error('handler 炸了')
    const wrapped = weaver.weave(route(), (_context: unknown) => { throw failure })
    await expect(Promise.resolve(wrapped({} as never))).rejects.toBe(failure)
    expect(seen).toEqual(['threw'])
  })

  test('`this` 原样转发给处理器（Elysia 处理器不用 this，但宿主可能用）', async () => {
    const aspects = [defineAspect({ id: 'any', pointcut: `marked('${ROUTE_KIND_MARK}')`, before: () => {} })]
    const weaver = createRouteWeaver({ aspectsOf: () => aspects })
    const receiver = { name: 'receiver' }
    const wrapped = weaver.weave(route(), function (this: unknown, _context: unknown) {
      return (this as { name?: string }).name
    })
    await expect(Promise.resolve(wrapped.call(receiver, {} as never))).resolves.toBe('receiver')
  })
})
