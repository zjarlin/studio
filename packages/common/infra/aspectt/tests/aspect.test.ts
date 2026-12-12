import { describe, expect, test } from 'bun:test'
import { defineAspect, parsePointcut, PointcutSyntaxError } from '../shared/index.ts'

/**
 * 切面声明：`defineAspect` 是**唯一的**入口。
 *
 * 这一组用例只钉一件事：写错了要在**解析期**就炸，而不是等织入之后
 * 表现为「某个端点凭空少了一次校验」。
 */

describe('defineAspect：合法声明', () => {
  test('最简形态：一个 id、一句切入点、一条通知', () => {
    const aspect = defineAspect({
      id: 'audit.save',
      pointcut: 'execution(* *Service.save(..))',
      before: () => {},
    })
    expect(aspect.id).toBe('audit.save')
    expect(aspect.order).toBe(0)
    expect(aspect.source).toBe('execution(* *Service.save(..))')
    expect(aspect.when).toBeUndefined()
    expect(aspect.handlers.before).toBeDefined()
  })

  test('切入点被解析成结构，而不是留着原文等织入期再解析', () => {
    const aspect = defineAspect({
      id: 'x',
      pointcut: 'within(ComponentController)',
      after: () => {},
    })
    expect(aspect.expression).toEqual(parsePointcut('within(ComponentController)'))
  })

  test('`order` 缺省是 0，显式写就照抄（包括负数）', () => {
    expect(defineAspect({ id: 'a', pointcut: 'execution(* *(..))', before: () => {}, order: -5 }).order).toBe(-5)
  })

  test('五类通知可以并存（around 不排斥另外四类）', () => {
    const aspect = defineAspect({
      id: 'all',
      pointcut: 'execution(* *(..))',
      before: () => {},
      after: () => {},
      afterThrowing: () => {},
      afterFinally: () => {},
      around: (_joinPoint, next) => next(),
    })
    expect(Object.keys(aspect.handlers).sort()).toEqual(
      ['after', 'afterFinally', 'afterThrowing', 'around', 'before'],
    )
  })
})

describe('defineAspect：写错了在解析期炸', () => {
  test('空 id', () => {
    expect(() => defineAspect({ id: '   ', pointcut: 'execution(* *(..))', before: () => {} })).toThrow(
      /切面 id 不能为空/,
    )
  })

  test('一条通知都没有：它在任何宿主里都不会有效果，却看起来完全正常', () => {
    expect(() => defineAspect({ id: 'empty', pointcut: 'execution(* *(..))' })).toThrow(/一条通知都没有/)
  })

  test('切入点语法错直接透出，带原文与位置', () => {
    expect(() => defineAspect({ id: 'bad', pointcut: 'execution(* ComponentController.list(..)', before: () => {} }))
      .toThrow(PointcutSyntaxError)
  })

  test('不认识的切入点函数：报错而不是「永假」', () => {
    expect(() => defineAspect({ id: 'bad', pointcut: '@annotation(Transactional)', before: () => {} }))
      .toThrow(/不认识的切入点函数/)
  })
})
