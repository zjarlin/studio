import { describe, expect, test } from 'bun:test'
import {
  currentCall,
  currentContext,
  requireCall,
  runInCall,
  type CallFrame,
} from '../http/call-context.ts'
import {
  createRouteWeaver,
  ROUTE_KIND_MARK,
} from '../http/index.ts'
import { defineAspect } from '../shared/index.ts'

/**
 * 流程上下文：把登录态从「一路显式传参」变成「随异步链传播」。
 *
 * 这一组用例守的是**并发正确性**：把主体存进服务字段会让两个并发请求互相覆盖租户，
 * 而租户是 `where` 条件的来源 —— 那不是「偶尔查错」，是一次跨租户数据泄漏。
 */

const frame = (userId: number, label = 'GET /x'): CallFrame<{ principal: { userId: number } | null }> => ({
  context: { principal: { userId } },
  label,
})

describe('基本语义', () => {
  test('在帧里能取到，出了帧就取不到', () => {
    expect(currentCall()).toBeUndefined()
    const value = runInCall(frame(7), () => currentCall()?.label)
    expect(value).toBe('GET /x')
    expect(currentCall()).toBeUndefined()
  })

  test('同步闭包里能取到（同步处理器不必为了拿上下文变成 async）', () => {
    expect(runInCall(frame(7), () => currentContext<{ principal: { userId: number } }>()?.principal?.userId)).toBe(7)
  })

  test('`requireCall` 在没有帧时抛错，并说明该怎么用', () => {
    expect(() => requireCall()).toThrow(/必须在 runInCall/)
  })

  test('帧可嵌套：内层覆盖外层，出去之后回到外层', () => {
    runInCall(frame(1), () => {
      expect(currentContext<{ principal: { userId: number } }>()?.principal?.userId).toBe(1)
      runInCall(frame(2), () => {
        expect(currentContext<{ principal: { userId: number } }>()?.principal?.userId).toBe(2)
      })
      expect(currentContext<{ principal: { userId: number } }>()?.principal?.userId).toBe(1)
    })
  })
})

describe('并发：交错 await 也不串号', () => {
  test('三个请求各自 await 不同时长，每个只看到自己的主体', async () => {
    const observed = new Map<number, number[]>()
    const work = (userId: number, delay: number) => runInCall(frame(userId), async () => {
      const seen: number[] = []
      for (let round = 0; round < 3; round += 1) {
        await new Promise((resolve) => setTimeout(resolve, delay * (3 - round)))
        seen.push(currentContext<{ principal: { userId: number } }>()?.principal?.userId ?? -1)
      }
      observed.set(userId, seen)
    })
    await Promise.all([work(101, 1), work(202, 2), work(303, 3)])
    expect(observed.get(101)).toEqual([101, 101, 101])
    expect(observed.get(202)).toEqual([202, 202, 202])
    expect(observed.get(303)).toEqual([303, 303, 303])
  })

  test('帧外的并发任务看不到任何帧（定时任务不该被当成匿名用户）', async () => {
    const results = await Promise.all([
      runInCall(frame(9), async () => {
        await new Promise((resolve) => setTimeout(resolve, 1))
        return currentCall() !== undefined
      }),
      (async () => {
        await new Promise((resolve) => setTimeout(resolve, 1))
        return currentCall()
      })(),
    ])
    expect(results[0]).toBe(true)
    expect(results[1]).toBeUndefined()
  })
})

describe('与路由切面配合：切面里能拿到流程上下文', () => {
  test('分发入口建帧后，切面建议与处理器都能读到同一个主体', async () => {
    const seenInAdvice: number[] = []
    const seenInHandler: number[] = []
    const aspects = [defineAspect({
      id: 'spy',
      pointcut: `marked('${ROUTE_KIND_MARK}')`,
      before: () => {
        seenInAdvice.push(currentContext<{ principal: { userId: number } }>()?.principal?.userId ?? -1)
      },
    })]
    const weaver = createRouteWeaver({ aspectsOf: () => aspects })
    const handler = (_context: unknown) => {
      seenInHandler.push(currentContext<{ principal: { userId: number } }>()?.principal?.userId ?? -1)
      return 'ok'
    }
    const wrapped = weaver.weave(
      { routeKey: '/x', method: 'GET', path: '/x', anonymous: undefined },
      handler,
    )
    await runInCall(frame(42), async () => wrapped({} as never))
    expect(seenInAdvice).toEqual([42])
    expect(seenInHandler).toEqual([42])
  })

  test('没有建帧时两条路径都读到 undefined（不冒充匿名身份）', async () => {
    const seen: unknown[] = []
    const aspects = [defineAspect({
      id: 'spy',
      pointcut: `marked('${ROUTE_KIND_MARK}')`,
      before: () => { seen.push(currentContext()) },
    })]
    const weaver = createRouteWeaver({ aspectsOf: () => aspects })
    await weaver.weave({ routeKey: '/x', method: 'GET', path: '/x', anonymous: undefined }, (_context: unknown) => 'ok')({} as never)
    expect(seen).toEqual([undefined])
  })
})
