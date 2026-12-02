import { describe, expect, test } from 'bun:test'

import {
  createAspectRegistry,
  defineAspect,
  explainPointcut,
  memberOf,
  parsePointcut,
  weaveObject,
} from '../shared/index.ts'
import { applyAspects, appliedAspectsOf, releaseAspects } from '../backend/index.ts'

/**
 * `README.md` 里的每个例子都在这里真跑一遍。
 *
 * ## 为什么文档要有用例
 *
 * 这份 README 是照着「我以为 API 长这样」写的，第一次跑就抓到三处错：
 *
 * | 文档里写的 | 实际 |
 * | --- | --- |
 * | `woven.target.saveOrder()` | 就地织入，直接用 `order.saveOrder()` |
 * | `woven.release()` | 句柄上是 `unweave()` |
 * | `within(marked('X'))` | `marked('X')` 本身就是切入点，`within(...)` 只收类名 |
 *
 * 三处都**编译通过**（`release` 只是拼错的方法名、`within(marked(…))` 是字符串），
 * 所以类型检查与「读一遍觉得对」都抓不住它们。而照着这份文档写代码的人会先撞上
 * 运行期报错 —— 或者更糟：`release()` 不存在时**切面不会被摘掉**，热重载后叠两条。
 *
 * 顺带抓到第四个真 bug：`execution(* **.save*(2))` 当初只命中**单参**方法
 * （见 `pointcut.test.ts` 的「`(n)` 里的数字就是个数」）。这条用例就是当初的复现。
 */

describe('README：快速开始', () => {
  test('`execution(* **.save*(2))` + 五类通知的最小子集', async () => {
    const trace: string[] = []
    const registry = createAspectRegistry()

    registry.register(defineAspect({
      id: 'audit',
      pointcut: 'execution(* **.save*(2))',
      order: 10,
      before: (joinPoint) => { trace.push(`写入 ${joinPoint.member.name}`) },
      after: (joinPoint) => { trace.push(`写入完成 ${joinPoint.member.name}`) },
    }))

    const order = {
      saveOrder(id: number, amount: number) {
        return { id, amount }
      },
    }

    const handle = weaveObject(order, registry.all(), {
      className: 'OrderService',
      signature: { saveOrder: { parameterCount: 2 } },
    })

    expect(await order.saveOrder(1, 100)).toEqual({ id: 1, amount: 100 })
    expect(trace).toEqual(['写入 saveOrder', '写入完成 saveOrder'])
    // 文档里写着 `handle.woven` 是 `[{ name, aspectIds }]` 的形状。
    expect(handle.woven).toEqual([{ name: 'saveOrder', aspectIds: ['audit'] }])

    handle.unweave()
    expect(await order.saveOrder(2, 200)).toEqual({ id: 2, amount: 200 })
    expect(trace).toHaveLength(2)
  })

  test('织入是**就地**的：没有 `handle.target` 这一层', async () => {
    const registry = createAspectRegistry()
    registry.register(defineAspect({ id: 'noop', pointcut: 'execution(* *(..))', before: () => {} }))
    const target = { greet: () => 'hi' }
    const handle = weaveObject(target, registry.all(), { className: 'Greeter' })
    expect(await target.greet()).toBe('hi')
    // `handle` 上只有 woven / methods / unweave —— 文档纠正的那一条。
    expect(Object.keys(handle).sort()).toEqual(['methods', 'unweave', 'woven'])
    handle.unweave()
  })
})

describe('README：签名是声明', () => {
  test('没声明 `parameterCount` 时，带个数的切点**不命中**', async () => {
    const registry = createAspectRegistry()
    registry.register(defineAspect({ id: 'two', pointcut: 'execution(* **.save*(2))', before: () => {} }))
    const order = { saveOrder: (a: number, b: number) => a + b }
    const handle = weaveObject(order, registry.all(), { className: 'OrderService' })
    expect(handle.woven).toEqual([])
    expect(await order.saveOrder(1, 2)).toBe(3)
    handle.unweave()
  })

  test('`(2)` 与 `(*, *)` 是同一件事；`(2, *)` 混写报错', () => {
    const two = memberOf({ className: 'OrderService', signature: { m: { parameterCount: 2 } } } as never, 'm')
    expect(parsePointcut('execution(* OrderService.m(2))')).toMatchObject({
      kind: 'execution', pattern: { parameterCount: 2 },
    })
    expect(parsePointcut('execution(* OrderService.m(*, *))')).toMatchObject({
      kind: 'execution', pattern: { parameterCount: 2 },
    })
    expect(two.parameterCount).toBe(2)
    expect(() => parsePointcut('execution(* OrderService.m(2, *))')).toThrow(/不能把「个数」与/)
  })
})

describe('README：两种织入模式', () => {
  test('`mode: \'sync\'` 返回普通值', () => {
    const registry = createAspectRegistry()
    registry.register(defineAspect({ id: 'sync', pointcut: 'execution(* *(..))', before: () => {} }))
    const calc = { double: (n: number) => n * 2 }
    const handle = weaveObject(calc, registry.all(), { className: 'Calc', mode: 'sync' })
    const value = calc.double(2)
    expect(value).toBe(4)
    expect(value).not.toBeInstanceOf(Promise)
    handle.unweave()
  })

  test('`mode: \'sync\'` 遇到异步通知会**当场抛**（不是把 Promise 流进结果）', () => {
    const registry = createAspectRegistry()
    registry.register(defineAspect({ id: 'async', pointcut: 'execution(* *(..))', before: async () => {} }))
    const calc = { double: (n: number) => n * 2 }
    const handle = weaveObject(calc, registry.all(), { className: 'Calc', mode: 'sync' })
    expect(() => calc.double(2)).toThrow(/sync 模式下返回了 Promise/)
    handle.unweave()
  })

  test('默认 `async` 模式恒为 Promise', async () => {
    const registry = createAspectRegistry()
    registry.register(defineAspect({ id: 'a', pointcut: 'execution(* *(..))', before: () => {} }))
    const calc = { double: (n: number) => n * 2 }
    const handle = weaveObject(calc, registry.all(), { className: 'Calc' })
    const value = calc.double(2)
    expect(value).toBeInstanceOf(Promise)
    expect(await value).toBe(4)
    handle.unweave()
  })
})

describe('README：诊断', () => {
  test('`explainPointcut` 的形状与「为什么不命中」', () => {
    const member = memberOf({ className: 'Svc', packageName: '@zjarlin/x' } as never, 'save')
    const explanation = explainPointcut(parsePointcut('execution(* @zjarlin/x:Svc.list(..))'), member)

    // 文档里写的是 `matched` + `steps[{ label, matched, reason }]`。
    expect(explanation.matched).toBe(false)
    expect(explanation.steps).toEqual([
      {
        label: 'execution(* @zjarlin/x:Svc.list(..))',
        matched: false,
        reason: '成员名 save 不匹配 list',
      },
    ])
  })

  test('命中时也给出理由（不是只回一个布尔）', () => {
    const member = memberOf({ className: 'Svc', packageName: '@zjarlin/x' } as never, 'list')
    const explanation = explainPointcut(parsePointcut('execution(* @zjarlin/x:Svc.list(..))'), member)
    expect(explanation.matched).toBe(true)
    expect(explanation.steps[0]?.reason).toBe('全部条件成立')
  })
})

describe('README：接到容器', () => {
  test('`applyAspects` 幂等，`releaseAspects` 摘干净', async () => {
    const registry = createAspectRegistry()
    const trace: string[] = []
    registry.register(defineAspect({
      id: 'audit',
      pointcut: 'execution(* Ent.*(..))',
      before: () => { trace.push('before') },
    }))
    class Ent {
      save(): string {
        return 'saved'
      }
    }
    const instance = new Ent()

    applyAspects(instance, { registry, className: 'Ent', members: ['save'] })
    // 再次激活不该叠第二层（`@Single` 的 provider 会被容器反复 `get`）。
    applyAspects(instance, { registry, className: 'Ent', members: ['save'] })
    expect(appliedAspectsOf(instance)).toEqual(['audit'])
    expect(await instance.save()).toBe('saved')
    expect(trace).toEqual(['before'])

    releaseAspects(instance)
    expect(appliedAspectsOf(instance)).toEqual([])
    expect(await instance.save()).toBe('saved')
    expect(trace).toEqual(['before'])
  })
})
