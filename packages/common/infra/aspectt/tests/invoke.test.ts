import { describe, expect, test } from 'bun:test'
import {
  AspectAsyncInSyncWeaveError,
  defineAspect,
  invokeWithAspects,
  invokeWithAspectsSync,
  type AspectMember,
  type JoinPoint,
} from '../shared/index.ts'

/**
 * 通知链：五类通知的顺序、异常语义、两种织入模式。
 *
 * 顺序断言读的是一个 `trace` 数组而不是 mock 的调用顺序 —— 这条链的缺陷形态是
 * 「审计在回滚之后跑」「finally 把业务异常盖掉」，它们都能被一句 trace 说完。
 */

const MEMBER: AspectMember = {
  className: 'OrderService',
  name: 'save',
  kind: 'method',
  parameterCount: 2,
}

/** 造一条只记 trace 的切面。 */
function tracer(id: string, order = 0) {
  return defineAspect({
    id,
    pointcut: 'execution(* *(..))',
    order,
    before: () => { trace.push(`${id}.before`) },
    after: () => { trace.push(`${id}.after`) },
    afterThrowing: () => { trace.push(`${id}.afterThrowing`) },
    afterFinally: () => { trace.push(`${id}.afterFinally`) },
  })
}

let trace: string[] = []

const invokeThrough = (
  aspects: readonly ReturnType<typeof defineAspect>[],
  body: (args: readonly unknown[]) => unknown,
) => invokeWithAspects({ member: MEMBER, receiver: undefined, args: [1, 2], invoke: body, aspects })

describe('洋葱顺序', () => {
  test('before 升序、after 降序（A 最外层）', async () => {
    trace = []
    const result = await invokeThrough(
      [tracer('A', 1), tracer('B', 2), tracer('C', 3)],
      () => { trace.push('body'); return 'ok' },
    )
    expect(result).toBe('ok')
    // `after` 与 `afterFinally` 属于**同一帧**（AspectJ 的编译产物也是每层一组）：
    // 内层的 after/finally 都跑完才退到外层的 after。所以是「降序 + 每层成对」，
    // 而不是「全部 after 跑完再跑全部 finally」—— 后者的形状会让内层的清理
    // 排在外层的审计之后，只在压测里表现为「审计里的耗时包含了下层清理」。
    expect(trace).toEqual([
      'A.before', 'B.before', 'C.before',
      'body',
      'C.after', 'C.afterFinally',
      'B.after', 'B.afterFinally',
      'A.after', 'A.afterFinally',
    ])
  })

  test('同 order 按登记顺序：先登记的在外层', async () => {
    trace = []
    await invokeThrough([tracer('first'), tracer('second')], () => 'ok')
    expect(trace.slice(0, 2)).toEqual(['first.before', 'second.before'])
    // 内层（second）先退场，外层（first）最后退：整条链读起来是「谁先进谁后出」。
    expect(trace).toEqual(['first.before', 'second.before', 'second.after', 'second.afterFinally', 'first.after', 'first.afterFinally'])
  })

  test('around 参与洋葱：它包住内层全部通知与原方法', async () => {
    trace = []
    const around = defineAspect({
      id: 'around',
      pointcut: 'execution(* *(..))',
      order: 1,
      around: async (_joinPoint, next) => {
        trace.push('around.in')
        const value = await next()
        trace.push('around.out')
        return `wrapped(${String(value)})`
      },
    })
    const inner = defineAspect({ id: 'inner', pointcut: 'execution(* *(..))', order: 2, before: () => { trace.push('inner.before') } })
    const result = await invokeThrough([around, inner], () => { trace.push('body'); return 'ok' })
    expect(trace).toEqual(['around.in', 'inner.before', 'body', 'around.out'])
    expect(result).toBe('wrapped(ok)')
  })
})

describe('异常语义', () => {
  test('业务抛错：after 不跑、afterThrowing 与 afterFinally 降序跑、错误继续传播', async () => {
    trace = []
    const failure = new Error('数据库炸了')
    const promise = invokeThrough([tracer('A', 1), tracer('B', 2)], () => { throw failure })
    await expect(promise).rejects.toBe(failure)
    expect(trace).toEqual([
      'A.before', 'B.before',
      'B.afterThrowing', 'B.afterFinally',
      'A.afterThrowing', 'A.afterFinally',
    ])
  })

  test('afterThrowing 自己抛错：替换当前错误，但保留 cause（根因不被盖掉）', async () => {
    const failure = new Error('根因')
    const aspect = defineAspect({
      id: 'audit',
      pointcut: 'execution(* *(..))',
      afterThrowing: () => { throw new Error('审计写不进去') },
    })
    const received = await invokeThrough([aspect], () => { throw failure }).catch((error: unknown) => error)
    expect((received as Error).message).toBe('审计写不进去')
    expect((received as Error).cause).toBe(failure)
  })

  test('afterFinally 自己抛错：同样替换并保留 cause（JS 的 finally 语义，但可追溯）', async () => {
    const failure = new Error('根因')
    const aspect = defineAspect({
      id: 'cleanup',
      pointcut: 'execution(* *(..))',
      afterFinally: () => { throw new Error('清理失败') },
    })
    const received = await invokeThrough([aspect], () => { throw failure }).catch((error: unknown) => error)
    expect((received as Error).message).toBe('清理失败')
    expect((received as Error).cause).toBe(failure)
  })

  test('afterThrowing 的返回值被忽略：不能把异常吞成成功', async () => {
    const aspect = defineAspect({
      id: 'swallow',
      pointcut: 'execution(* *(..))',
      // @ts-expect-error —— 故意返回一个值，验证运行时也忽略它
      afterThrowing: () => '我吞了',
    })
    await expect(invokeThrough([aspect], () => { throw new Error('boom') })).rejects.toThrow('boom')
  })

  test('around 不调 next 就是短路（唯一能改变控制流的地方）', async () => {
    trace = []
    const shortCircuit = defineAspect({
      id: 'guard',
      pointcut: 'execution(* *(..))',
      around: () => 'cached',
    })
    const result = await invokeThrough([shortCircuit, tracer('inner', 2)], () => { trace.push('body'); return 'ok' })
    expect(result).toBe('cached')
    expect(trace).toEqual([])
  })

  test('around 自己 catch 就是恢复（AspectJ 同语义）', async () => {
    const recover = defineAspect({
      id: 'recover',
      pointcut: 'execution(* *(..))',
      around: async (_joinPoint, next) => {
        try {
          return await next()
        } catch {
          return 'fallback'
        }
      },
    })
    await expect(invokeThrough([recover], () => { throw new Error('boom') })).resolves.toBe('fallback')
  })
})

describe('around 改参', () => {
  test('`next(newArgs)` 用新入参；不传沿用原入参', async () => {
    const seen: (readonly unknown[])[] = []
    const aspect = defineAspect({
      id: 'trim',
      pointcut: 'execution(* *(..))',
      around: (_joinPoint, next) => next('trimmed', 2),
    })
    await invokeThrough([aspect], (args) => { seen.push(args); return null })
    expect(seen).toEqual([['trimmed', 2]])
  })

  test('`next()` 的入参个数不对要立刻抛错，而不是让参数变成 undefined', async () => {
    const aspect = defineAspect({
      id: 'bad',
      pointcut: 'execution(* *(..))',
      around: (_joinPoint, next) => next(1),
    })
    await expect(invokeThrough([aspect], () => 'ok')).rejects.toThrow(/传了 1 个参数.*声明了 2 个/)
  })
})

describe('when：条件不满足时整条切面跳过，内层照常', () => {
  test('返回 false 时通知一条都不跑', async () => {
    trace = []
    let calls = 0
    const aspect = defineAspect({
      id: 'conditional',
      pointcut: 'execution(* *(..))',
      when: () => { calls += 1; return false },
      before: () => { trace.push('should-not-run') },
    })
    const result = await invokeThrough([aspect], () => { trace.push('body'); return 'ok' })
    expect(result).toBe('ok')
    expect(trace).toEqual(['body'])
    expect(calls).toBe(1)
  })

  test('when 收到的是本次连接点（能按入参分流）', async () => {
    const seen: JoinPoint[] = []
    const aspect = defineAspect({
      id: 'conditional',
      pointcut: 'execution(* *(..))',
      when: (joinPoint) => { seen.push(joinPoint); return false },
      before: () => {},
    })
    await invokeThrough([aspect], () => 'ok')
    expect(seen[0]?.member.name).toBe('save')
    expect(seen[0]?.args).toEqual([1, 2])
  })
})

describe('sync 织入模式', () => {
  const syncInvoke = (
    aspects: readonly ReturnType<typeof defineAspect>[],
    body: (args: readonly unknown[]) => unknown,
  ) => invokeWithAspectsSync({ member: MEMBER, receiver: undefined, args: [1, 2], invoke: body, aspects })

  test('同步通知走完全程，结果仍是普通值', () => {
    trace = []
    const value = syncInvoke([tracer('A')], () => { trace.push('body'); return 42 })
    expect(value).toBe(42)
    expect(trace).toEqual(['A.before', 'body', 'A.after', 'A.afterFinally'])
  })

  test('通知返回 Promise 立刻抛 AspectAsyncInSyncWeaveError，并指出是哪条切面的哪个通知', () => {
    const aspect = defineAspect({
      id: 'async-before',
      pointcut: 'execution(* *(..))',
      before: async () => {},
    })
    let received: unknown
    try {
      syncInvoke([aspect], () => 1)
    } catch (error) {
      received = error
    }
    expect(received).toBeInstanceOf(AspectAsyncInSyncWeaveError)
    expect((received as AspectAsyncInSyncWeaveError).aspectId).toBe('async-before')
    expect((received as AspectAsyncInSyncWeaveError).advice).toBe('before')
    expect((received as Error).message).toContain('OrderService.save')
  })

  test('sync 下的违约不会被 afterThrowing 当成业务错误观察', () => {
    trace = []
    const aspect = defineAspect({
      id: 'async-around',
      pointcut: 'execution(* *(..))',
      around: async (_joinPoint, next) => next(),
      afterThrowing: () => { trace.push('afterThrowing') },
    })
    expect(() => syncInvoke([aspect], () => 1)).toThrow(AspectAsyncInSyncWeaveError)
    expect(trace).toEqual([])
  })

  test('async 模式接受同步通知：结果恒为 Promise（类型与运行时一致）', async () => {
    const aspect = defineAspect({ id: 'sync-before', pointcut: 'execution(* *(..))', before: () => {} })
    const returned = invokeWithAspects({ member: MEMBER, receiver: undefined, args: [], invoke: () => 'v', aspects: [aspect] })
    expect(returned).toBeInstanceOf(Promise)
    await expect(returned).resolves.toBe('v')
  })
})
