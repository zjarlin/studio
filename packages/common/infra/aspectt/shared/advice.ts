/**
 * 通知（Advice）与连接点（JoinPoint）：与 AspectJ 的五类通知逐条对应，
 * 但返回值的形状按 TypeScript 的 `Promise` 语义重新定义。
 *
 * ## 为什么 `around` 必须**显式**给出返回值，不能「不返回就沿用原结果」
 *
 * AspectJ 里 `@Around` 的规矩是「必须 `return proceed()`，否则原结果被丢掉」，
 * 这条规矩靠**人记**，忘掉的症状是「接口全都返回 `null` 而类型检查全绿」——
 * TS 的 `unknown` 返回类型甚至不会报错。
 *
 * 本包把这件事变成类型上的选择：
 *
 * | 通知 | 返回 | 语义 |
 * | --- | --- | --- |
 * | `before` | `void \| Promise<void>` | 只做副作用（校验、审计、打点） |
 * | `after` | `void \| Promise<void>` | 正常返回后执行（不改变结果，不改异常） |
 * | `afterThrowing` | `void \| Promise<void>` | 抛错后执行（观察，不吞） |
 * | `afterFinally` | `void \| Promise<void>` | 无论成败都执行（等价 `try/finally`） |
 * | `around` | **必须** `Promise<unknown> \| unknown` | 想沿用原结果必须自己 `await next()` 并返回它 |
 *
 * `around` 的返回值是**唯一**能被链上后续环节看到的东西：{@link Proceed} 的调用
 * 结果就是「原方法 + 内层切面」的最终值。少写一个 `return` 会让整条链返回
 * `undefined` —— 这与 AspectJ 一致，只是这里在类型上至少要求你写点什么返回。
 *
 * ## 异常语义
 *
 * 一条中间件链的直觉是「`onError` 里吞掉错误就等于恢复」。本包**不允许**：
 * `afterThrowing` 与 `afterFinally` 的返回值被忽略，抛出的错误继续向上传播
 * （若它们自己抛错，则替换原错误并保留 `cause`）。理由：横切关注点里最危险的动作
 * 是「悄悄把业务异常变成成功」，而回滚、审计这类通知恰好都写在错误路径上。
 * 唯一能改变控制流的是 `around` —— 它可以不调 `next()`（短路）或自己 `catch` 掉。
 *
 * ## 同步与异步：**声明**，不是按需
 *
 * 早期设计是「按需异步」：同步输入就同步输出，遇到 `Promise` 才切异步。它被否决了，
 * 因为返回类型会**取决于运行时** —— 同一个方法这次返回 `string`、下次返回
 * `Promise<string>`，而 `await` 一个普通值在 TS 里合法，于是漏写 `await` 的那一半
 * 调用点**不会报错**，只会静默拿到一个 `Promise` 当字符串用。
 *
 * 现在织入点显式选一种模式（`weaveClass` / `weaveObject` 的 `mode`）：
 *
 * | 模式 | 织入后的方法返回 | 通知体 |
 * | --- | --- | --- |
 * | `async`（默认） | 恒为 `Promise` | 同步 / 异步都行 |
 * | `sync` | 恒为普通值 | **必须同步**（返回 thenable 立刻抛） |
 *
 * 纯函数（标识派生、数值归一、时间格式化）必须显式写 `mode: 'sync'`，
 * 否则调用点拿到的会是 `Promise`。判据与实现见 `invoke.ts` 文件头。
 */

/** 一次连接点的静态描述。 */
export interface JoinPoint {
  /** 被调的成员（类名、成员名、是否静态、参数个数…）。 */
  readonly member: import('./signature.ts').AspectMember
  /** 本次调用的接收者（实例）；静态成员是构造器。 */
  readonly receiver: unknown
  /** 入参快照（**只读**：改它不会改到真实参数，往 `around` 里改请用 `next(...)`）。 */
  readonly args: readonly unknown[]
  /**
   * 织入点自带的、**核心不解释**的上下文。
   *
   * 为什么需要它：`member` 只能表达「类 / 方法 / 参数个数」，而某些织入点还有
   * 核心不认识的事实 —— HTTP 路由的路径与模块键、消息信封的 topic。
   * 让核心认识这些概念会把 `aspectt` 变成「半个 HTTP 框架」；
   * 而让调用方把它们塞进 `marks`（`'path:/a/b'`）又会让通配与诊断都失真。
   *
   * 所以留一个不透明的槽：写入方与读取方是**同一个集成层**
   * （`aspectt/http` 写 {@link RouteTarget}，`aspectt/http` 自己读），核心只负责透传。
   */
  readonly context?: unknown
}

/**
 * 继续执行链上的下一环。
 *
 * 不传参数 = 用原入参；传了 = 用新入参（AspectJ 的 `proceed(newArgs)`）。
 * 入参个数会在运行时被校验：`next(1)` 调一个两参方法**立刻抛错**，
 * 而不是让第二个参数变成 `undefined` 混进业务代码（那种缺陷在日志里看起来像
 * 「用户没填某个字段」）。
 */
export interface Proceed {
  (...nextArgs: readonly unknown[]): unknown | Promise<unknown>
}

/** `before` / `after` / `afterThrowing` / `afterFinally` 的通知体。 */
export type SideEffectAdvice = (joinPoint: JoinPoint) => void | Promise<void>

/** `around` 的通知体：必须显式返回结果（见文件头）。 */
export type AroundAdvice = (joinPoint: JoinPoint, next: Proceed) => unknown | Promise<unknown>

/** 一条通知的五种形态之一。 */
export type AdviceKind = 'before' | 'after' | 'afterThrowing' | 'afterFinally' | 'around'
