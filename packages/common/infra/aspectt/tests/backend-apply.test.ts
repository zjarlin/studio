import { describe, expect, test } from 'bun:test'
import {
  appliedAspectsOf,
  applyAspects,
  applyAspectsWithHandle,
  createAspectScope,
  createScopedAspectRegistry,
  explainApplication,
  releaseAspects,
} from '../backend/index.ts'
import { defineAspect } from '../shared/index.ts'

/**
 * DI 侧的织入：容器激活实例的那一刻套上切面，卸载时摘干净。
 *
 * 用例只用寄存器 + 显式 `applyAspects`，不引 Inversify —— 这一层的契约是
 * 「给我一个实例，我告诉你织没织」，容器的 `onActivation` 怎么接是宿主的事。
 */

class OrderService {
  saved: string[] = []

  save(id: number): string {
    this.saved.push(String(id))
    return `saved-${id}`
  }

  load(id: number): string {
    return `loaded-${id}`
  }
}

const audit = (id = 'audit') => defineAspect({
  id,
  pointcut: 'execution(* OrderService.save(..))',
  before: () => {},
})

describe('寄存器的版本号', () => {
  test('登记与注销都会推版本，清空也推', () => {
    const registry = createScopedAspectRegistry()
    const start = registry.version()
    const release = registry.register(audit())
    expect(registry.version()).toBeGreaterThan(start)
    const afterRegister = registry.version()
    release()
    expect(registry.version()).toBeGreaterThan(afterRegister)
    const afterRelease = registry.version()
    registry.clear()
    expect(registry.version()).toBeGreaterThan(afterRelease)
  })

  test('重复注销同一 id 只推一次版本（幂等句柄）', () => {
    const registry = createScopedAspectRegistry()
    const release = registry.register(audit())
    release()
    const version = registry.version()
    release()
    expect(registry.version()).toBe(version)
  })
})

describe('applyAspects：没有命中就零改动', () => {
  test('寄存器里一条切面都没有时返回同一个引用', () => {
    const registry = createScopedAspectRegistry()
    const instance = new OrderService()
    expect(applyAspects(instance, { registry })).toBe(instance)
    expect(appliedAspectsOf(instance)).toEqual([])
  })

  test('切面存在但一条都不命中时也返回同一个引用', () => {
    const registry = createScopedAspectRegistry()
    registry.register(defineAspect({ id: 'other', pointcut: 'execution(* Never.touch(..))', before: () => {} }))
    const instance = new OrderService()
    expect(applyAspects(instance, { registry })).toBe(instance)
  })
})

describe('applyAspects：命中后织入并可摘', () => {
  test('织上之后方法走通知链，摘掉之后回到原实现', async () => {
    const registry = createScopedAspectRegistry()
    registry.register(audit())
    const instance = new OrderService()
    const value = applyAspects(instance, { registry })
    expect(value).toBe(instance)
    expect(appliedAspectsOf(instance)).toEqual(['audit'])
    await expect(Promise.resolve(instance.save(1))).resolves.toBe('saved-1')

    releaseAspects(instance)
    expect(appliedAspectsOf(instance)).toEqual([])
    expect(instance.save(2)).toBe('saved-2')
  })

  test('重复 `applyAspects` 同一实例是幂等的：只叠一层', () => {
    const registry = createScopedAspectRegistry()
    registry.register(audit())
    const instance = new OrderService()
    applyAspects(instance, { registry })
    applyAspects(instance, { registry })
    expect(applyAspectsWithHandle(instance, { registry }).methods).toEqual(['save'])
  })

  test('只织命中表达式的方法，别的方法不被换掉', () => {
    const registry = createScopedAspectRegistry()
    registry.register(audit())
    const instance = new OrderService()
    applyAspects(instance, { registry })
    expect(applyAspectsWithHandle(instance, { registry }).methods).toEqual(['save'])
    expect(instance.load(3)).toBe('loaded-3')
  })

  test('`releaseAspects` 对没织过的实例是 no-op', () => {
    expect(() => releaseAspects(new OrderService())).not.toThrow()
  })
})

describe('作用域：卸载时逆序摘光', () => {
  test('两个实例都织上，`releaseAll` 之后全部复原', () => {
    const registry = createScopedAspectRegistry()
    registry.register(audit())
    const scope = createAspectScope()
    const first = new OrderService()
    const second = new OrderService()
    scope.weave(first, { registry })
    scope.weave(second, { registry })
    expect(scope.size()).toBe(2)
    scope.releaseAll()
    expect(appliedAspectsOf(first)).toEqual([])
    expect(appliedAspectsOf(second)).toEqual([])
    expect(first.save(1)).toBe('saved-1')
    expect(scope.size()).toBe(0)
  })

  test('同一个实例织两次只记一次账（幂等不重复摘）', () => {
    const registry = createScopedAspectRegistry()
    registry.register(audit())
    const scope = createAspectScope()
    const instance = new OrderService()
    scope.weave(instance, { registry })
    scope.weave(instance, { registry })
    expect(scope.size()).toBe(1)
    scope.releaseAll()
    expect(appliedAspectsOf(instance)).toEqual([])
  })

  test('释放之后再织要抛错：静默允许会得到一个永远不被摘的实例', () => {
    const scope = createAspectScope()
    scope.releaseAll()
    expect(() => scope.weave(new OrderService())).toThrow(/已经释放/)
  })

  test('`releaseAll` 幂等', () => {
    const scope = createAspectScope()
    scope.releaseAll()
    expect(() => scope.releaseAll()).not.toThrow()
  })
})

describe('诊断', () => {
  test('`explainApplication` 列出每个方法命中的切面与已叠层数', () => {
    const registry = createScopedAspectRegistry()
    registry.register(audit('a'))
    registry.register(audit('b'))
    const instance = new OrderService()
    applyAspects(instance, { registry })
    const rows = explainApplication(instance, { registry })
    expect(rows).toEqual([
      { method: 'save', aspectIds: ['a', 'b'], layers: 1 },
      { method: 'load', aspectIds: [], layers: 0 },
    ])
  })

  test('`explainApplication` 在没织时也能回答「本该命中谁」（layers 为 0）', () => {
    const registry = createScopedAspectRegistry()
    registry.register(audit())
    const rows = explainApplication(new OrderService(), { registry })
    expect(rows.find((row) => row.method === 'save')).toEqual({ method: 'save', aspectIds: ['audit'], layers: 0 })
  })
})
