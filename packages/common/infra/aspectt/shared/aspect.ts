/**
 * 切面的**声明**：一条切入点 + 若干通知 + 可选顺序与条件。
 *
 * 与 AspectJ 的注解式切面逐项对应，但把「反射发现」换成「显式登记」：
 *
 * | AspectJ | 本包 | 差别 |
 * | --- | --- | --- |
 * | `@Aspect` + `@Pointcut` | {@link defineAspect} | 只有一个函数、没有类 |
 * | `@Before` / `@After` / `@Around` 方法 | `before` / `after` / `around` 字段 | 类型按 kind 收窄 |
 * | `@Order(n)` | `order` | 升序，默认 0 |
 * | `if()` 条件切点 | `when(joinPoint)` | 返回 `false` 时整条切面跳过 |
 * | `within(@Anno *)` | `marked('Anno'))` | 类注解变成标记名，见 `pointcut.ts` |
 *
 * 没有「切面实例」这个概念：通知是闭包，生命周期由**登记它的宿主**负责
 * （Cordis 插件的 Fiber、或一次显式 `weave()` 的返回值）。这与本仓
 * 「服务必须由插件 Fiber 管理」的约束同构 —— 切面卸载时必须能被摘掉，
 * 否则热重载之后同一个方法上会叠两条一模一样的鉴权。
 *
 * **一个概念只有一种写法**：类级条件不另开 `marks` 字段，直接写进表达式
 * （`marked('Transactional')) && execution(...)`）。两个入口迟早会漂移。
 */

import type { AroundAdvice, SideEffectAdvice } from './advice.ts'
import { parsePointcut, type PointcutExpression } from './pointcut.ts'

/** 通知体集合；每个成员可选，`around` 与另外四类可以并存（顺序见 `invoke.ts`）。 */
export interface AspectHandlers {
  readonly before?: SideEffectAdvice
  readonly after?: SideEffectAdvice
  readonly afterThrowing?: SideEffectAdvice
  readonly afterFinally?: SideEffectAdvice
  readonly around?: AroundAdvice
}

/** 声明一条切面。 */
export interface AspectDefinition extends AspectHandlers {
  /** 机器可读的 id（诊断与冲突报错用）。重复登记同一个 id 会**立刻抛错**。 */
  readonly id: string
  /** 切入点表达式（AspectJ 子集，见 `pointcut.ts` 的表）。 */
  readonly pointcut: string
  /** 同一批切面之间的顺序：升序执行（小的在外层，先 `before` 后 `after`）。 */
  readonly order?: number
  /**
   * 条件：返回 `false` 时这条切面**整条跳过**（不执行任何通知），但内层照常执行。
   *
   * `when` 是「这条切面这次用不用」，不是「本次调用要不要继续」——
   * 后者只能用 `around` 不调 `next()` 表达。混成一个的后果是「条件不满足时
   * 请求被静默跳过」，而那种缺陷只表现为「接口没反应」。
   */
  readonly when?: (joinPoint: import('./advice.ts').JoinPoint) => boolean
}

/** 已解析、可织入的切面。 */
export interface CompiledAspect {
  readonly id: string
  readonly expression: PointcutExpression
  readonly order: number
  readonly handlers: AspectHandlers
  readonly when: ((joinPoint: import('./advice.ts').JoinPoint) => boolean) | undefined
  /** 原文保留：诊断输出与报错都要能引回「你写的那句」。 */
  readonly source: string
}

/**
 * 解析一条切面。
 *
 * 解析期就报错的三类：表达式语法错、`id` 为空、一个通知都没有。
 * 第三条特意放在这里：空切面在任何宿主里都不会有任何效果，
 * 而它看起来完全正常（编译通过、登记成功），只在「为什么没生效」时才被发现。
 */
export function defineAspect(definition: AspectDefinition): CompiledAspect {
  if (definition.id.trim().length === 0) {
    throw new Error('切面 id 不能为空：诊断与冲突报错都靠它定位')
  }
  const hasHandler = definition.before !== undefined
    || definition.after !== undefined
    || definition.afterThrowing !== undefined
    || definition.afterFinally !== undefined
    || definition.around !== undefined
  if (!hasHandler) {
    throw new Error(
      `切面 \`${definition.id}\` 一条通知都没有：` +
        'before / after / afterThrowing / afterFinally / around 至少写一个',
    )
  }
  return {
    id: definition.id,
    expression: parsePointcut(definition.pointcut),
    order: definition.order ?? 0,
    handlers: {
      ...(definition.before === undefined ? {} : { before: definition.before }),
      ...(definition.after === undefined ? {} : { after: definition.after }),
      ...(definition.afterThrowing === undefined ? {} : { afterThrowing: definition.afterThrowing }),
      ...(definition.afterFinally === undefined ? {} : { afterFinally: definition.afterFinally }),
      ...(definition.around === undefined ? {} : { around: definition.around }),
    },
    when: definition.when,
    source: definition.pointcut,
  }
}
