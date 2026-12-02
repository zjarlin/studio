/**
 * 通知链的执行：把「一组切面」组成一圈洋葱。
 *
 * ## 洋葱顺序（与 AspectJ 一致，且被用例逐条钉住）
 *
 * 三条切面 A(1) / B(2) / C(3)（`order` 升序，A 最外层）织同一个方法：
 *
 * ```
 * A.before → B.before → C.before → [原方法] → C.after → B.after → A.after
 * ```
 *
 * - `before` 按 `order` **升序**（小的在外层，先跑）；
 * - `after` / `afterThrowing` / `afterFinally` 按 `order` **降序**（内层先跑完再退到外层）；
 * - `around` 参与洋葱本身：它包住「更内层的所有通知 + 原方法」，同一切面里
 *   `before` 先跑（它在 `around` 之外）。
 *
 * ## 为什么有 `async` / `sync` 两种织入模式，而不是「按需异步」
 *
 * 「按需异步」（同步输入就同步输出、遇到 Promise 才切异步）听起来最优雅，
 * 但它让**返回类型取决于运行时**：同一个方法这次返回 `string`、下次返回
 * `Promise<string>`，而 `await` 一个普通值在 TS 里是合法的 —— 于是漏写 `await`
 * 的那一半调用点**不会报错**，只会静默拿到一个 `Promise` 当字符串用。
 *
 * 所以本包把这件事变成**声明**：织入点在 `weaveClass` / `weaveObject` 时选一种模式。
 *
 * | 模式 | 织入后的方法返回 | 通知体 | 用在哪 |
 * | --- | --- | --- | --- |
 * | `async`（默认） | 恒为 `Promise` | 同步 / 异步都行 | 服务方法、HTTP 处理器、Repository |
 * | `sync` | 恒为普通值 | **必须同步** | 纯函数（标识派生、数值归一、时间格式化） |
 *
 * `sync` 模式下任何通知返回 thenable 会**立刻抛** {@link AspectAsyncInSyncWeaveError}，
 * 并指出是哪条切面的哪个通知 —— 而不是让一个 `Promise` 悄悄流进纯函数的结果里。
 *
 * ## 异常语义（两种模式相同）
 *
 * `after` / `afterThrowing` / `afterFinally` 的返回值被忽略，抛出的错误继续传播；
 * 它们自己抛错时替换当前错误并保留 `cause`。唯一能改变控制流的是 `around`：
 * 它不调 `next()` 就是短路，自己 `catch` 掉就是恢复。
 *
 * 「吞掉错误」被刻意限制在 `around` 一个地方：横切里最危险的动作是把业务异常
 * 变成成功，而回滚、审计这些通知恰好都写在错误路径上。
 */

import type { JoinPoint, Proceed } from './advice.ts'
import type { CompiledAspect } from './aspect.ts'
import { matchesPointcut } from './pointcut.ts'
import type { AspectMember } from './signature.ts'

/** 一次织入调用的输入。 */
export interface InvokeInput {
  /** 被调的成员签名。 */
  readonly member: AspectMember
  /** 接收者（实例 / 静态成员的构造器）。 */
  readonly receiver: unknown
  /** 真实入参。 */
  readonly args: readonly unknown[]
  /** 原方法（链的最内层）。 */
  readonly invoke: (args: readonly unknown[]) => unknown
  /** 已按 `order` 升序排好、且**已命中**的切面。 */
  readonly aspects: readonly CompiledAspect[]
  /** 透传给 `JoinPoint.context` 的集成层上下文（核心不解释，见 `advice.ts`）。 */
  readonly context?: unknown
}

/** 通知在 `sync` 织入模式下返回了 Promise。 */
export class AspectAsyncInSyncWeaveError extends Error {
  constructor(
    readonly aspectId: string,
    readonly advice: string,
    readonly member: string,
  ) {
    super(
      `切面 \`${aspectId}\` 的 ${advice} 在 sync 模式下返回了 Promise，`
        + `${member} 是同步织入（纯函数不能变成异步）。`
        + '要么把这个通知改成同步，要么把这个方法的织入模式改成 async。',
    )
    this.name = 'AspectAsyncInSyncWeaveError'
  }
}

/** 「没有错误」的哨兵：与「错误值是 `undefined`」区分开（`throw undefined` 是合法的）。 */
const NO_ERROR = Symbol('aspectt.no-error')

function isThenable(value: unknown): value is Promise<unknown> {
  return value !== null
    && (typeof value === 'object' || typeof value === 'function')
    && typeof (value as { then?: unknown }).then === 'function'
}

/** 执行一次「带切面」的调用（异步模式）：结果恒为 `Promise`。 */
export async function invokeWithAspects(input: InvokeInput): Promise<unknown> {
  return runAsync(input, 0, input.args)
}

/**
 * 执行一次「带切面」的调用（同步模式）：结果恒为普通值。
 *
 * 任何通知返回 thenable 都会抛 {@link AspectAsyncInSyncWeaveError}。
 */
export function invokeWithAspectsSync(input: InvokeInput): unknown {
  return runSync(input, 0, input.args)
}

function joinPointOf(input: InvokeInput, args: readonly unknown[]): JoinPoint {
  // `exactOptionalPropertyTypes` 下不能写 `context: undefined`：显式 `undefined`
  // 与会话「没有这一位」是两件事，而下游用 `in` / `hasOwn` 判读时能看出差别。
  return {
    member: input.member,
    receiver: input.receiver,
    args,
    ...(input.context === undefined ? {} : { context: input.context }),
  }
}

// ------------------------------------------------------------------ 异步通道

async function runAsync(input: InvokeInput, index: number, args: readonly unknown[]): Promise<unknown> {
  const aspect = input.aspects[index]
  // 链的尽头 = 原方法。
  if (aspect === undefined) return input.invoke(args)

  const joinPoint = joinPointOf(input, args)
  if (aspect.when !== undefined && !aspect.when(joinPoint)) {
    // 条件不满足：整条切面跳过，**但内层照常**（见 `AspectDefinition.when`）。
    return runAsync(input, index + 1, args)
  }

  const { before, after, afterThrowing, afterFinally, around } = aspect.handlers
  let failure: unknown = NO_ERROR
  try {
    if (before !== undefined) await before(joinPoint)
    const inner = around !== undefined
      ? await around(joinPoint, proceedAsync(input, index, args))
      : await runAsync(input, index + 1, args)
    if (after !== undefined) await after(joinPoint)
    return inner
  } catch (error) {
    failure = error
    if (afterThrowing !== undefined) {
      try {
        await afterThrowing(joinPoint)
      } catch (notificationError) {
        failure = withCause(notificationError, failure)
      }
    }
    throw failure
  } finally {
    if (afterFinally !== undefined) {
      try {
        await afterFinally(joinPoint)
      } catch (notificationError) {
        // `finally` 里 `throw` 会替换正在传播的错误（JS 语义）。照做，但把原错误
        // 挂成 `cause`：不挂的话「记账失败」会把「业务为什么失败」整条盖掉。
        throw withCause(notificationError, failure === NO_ERROR ? undefined : failure)
      }
    }
  }
}

/** `around` 收到的 `next`：不传参数沿用原入参，传了就用新的（AspectJ `proceed(newArgs)`）。 */
function proceedAsync(input: InvokeInput, index: number, args: readonly unknown[]): Proceed {
  return (...nextArgs: readonly unknown[]) => {
    const forwarded = nextArgs.length === 0 ? args : nextArgs
    assertArity(input.member, forwarded)
    return runAsync(input, index + 1, forwarded)
  }
}

// ------------------------------------------------------------------ 同步通道

function runSync(input: InvokeInput, index: number, args: readonly unknown[]): unknown {
  const aspect = input.aspects[index]
  if (aspect === undefined) return input.invoke(args)

  const joinPoint = joinPointOf(input, args)
  if (aspect.when !== undefined && !aspect.when(joinPoint)) {
    return runSync(input, index + 1, args)
  }

  const { before, after, afterThrowing, afterFinally, around } = aspect.handlers
  const label = `${input.member.className}.${input.member.name}`
  let failure: unknown = NO_ERROR
  try {
    if (before !== undefined) requireSync(before(joinPoint), aspect.id, 'before', label)
    const inner = around !== undefined
      ? around(joinPoint, proceedSync(input, index, args))
      : runSync(input, index + 1, args)
    requireSync(inner, aspect.id, 'around', label)
    if (after !== undefined) requireSync(after(joinPoint), aspect.id, 'after', label)
    return inner
  } catch (error) {
    // 通知违约（本该同步却返回 Promise）不是业务错误，不该被 `afterThrowing` 观察。
    if (error instanceof AspectAsyncInSyncWeaveError) throw error
    failure = error
    if (afterThrowing !== undefined) {
      try {
        requireSync(afterThrowing(joinPoint), aspect.id, 'afterThrowing', label)
      } catch (notificationError) {
        failure = withCause(notificationError, failure)
      }
    }
    throw failure
  } finally {
    if (afterFinally !== undefined) {
      try {
        requireSync(afterFinally(joinPoint), aspect.id, 'afterFinally', label)
      } catch (notificationError) {
        throw withCause(notificationError, failure === NO_ERROR ? undefined : failure)
      }
    }
  }
}

function proceedSync(input: InvokeInput, index: number, args: readonly unknown[]): Proceed {
  return (...nextArgs: readonly unknown[]) => {
    const forwarded = nextArgs.length === 0 ? args : nextArgs
    assertArity(input.member, forwarded)
    return runSync(input, index + 1, forwarded)
  }
}

function requireSync(value: unknown, aspectId: string, advice: string, member: string): void {
  if (isThenable(value)) throw new AspectAsyncInSyncWeaveError(aspectId, advice, member)
}

// ------------------------------------------------------------------ 公共

/**
 * `next(newArgs)` 的入参个数校验。
 *
 * 不校验的后果很具体：`next(1)` 调一个两参方法 → 第二个参数是 `undefined`，
 * 业务代码里 `if (id === undefined)` 的分支把它当成「没传」，于是「改一半」
 * 变成一次成功的部分更新。报错比静默好。
 */
function assertArity(member: AspectMember, args: readonly unknown[]): void {
  if (member.parameterCount === undefined) return
  if (args.length === member.parameterCount) return
  throw new Error(
    `切面 around 的 next() 传了 ${args.length} 个参数，`
      + `但 ${member.className}.${member.name} 声明了 ${member.parameterCount} 个`,
  )
}

/** 一条切面对一个成员是否生效：表达式命中即可（类级条件写在表达式里）。 */
export function aspectAppliesTo(aspect: CompiledAspect, member: AspectMember): boolean {
  return matchesPointcut(aspect.expression, member)
}

function withCause(error: unknown, cause: unknown): unknown {
  if (cause === undefined) return error
  if (error instanceof Error) {
    if (error.cause === undefined) {
      // 不覆盖已有的 `cause`：内层那一个通常更接近根因。
      Object.defineProperty(error, 'cause', { value: cause, configurable: true, writable: true })
    }
    return error
  }
  return Object.assign(new Error(String(error)), { cause })
}
