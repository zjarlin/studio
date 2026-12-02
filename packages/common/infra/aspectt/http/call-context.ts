/**
 * 一次调用的「流程上下文」：让**没有 `context` 形参**的代码也能拿到登录态。
 *
 * ## 为什么需要它（用户的原始抱怨）
 *
 * 现在 150 处写法是 `handler → requirePrincipalOf(context) → service.save(context, …)`。
 * 也就是说 `HttpContext` 是**一路显式往下传**的：每一层都要多一个形参，每个服务方法
 * 都要多一条 `context: HttpContext` 签名，而绝大多数层只是把它转手交给下一层。
 *
 * 三个具体的代价：
 *
 * | 形态 | 代价 |
 * | --- | --- |
 * | 每个 handler 第一行手写 `requirePrincipalOf(context)` | 漏写**不会报错**，只是少一次鉴权 |
 * | 服务方法多一个 `context` 形参 | 纯函数被污染，单测必须造一个假上下文 |
 * | 需要主体时靠 `context.principal!` | 非空断言把「忘了判空」变成运行时 crash |
 *
 * 本文件给出第二条路：`context` 在**分发入口**被放进
 * `AsyncLocalStorage`，服务里用 `currentCall()` 取。切面则用它统一做鉴权，
 * 于是「漏写一行校验」这类缺陷从「可能有」变成「结构上不可能」。
 *
 * ## 为什么是 AsyncLocalStorage 而不是「服务里存一个字段」
 *
 * 服务是**单例**：把主体存成服务字段后，两个并发请求会互相覆盖租户，
 * 而租户是 `where` 条件的来源 —— 那不是「偶尔查错」，是**一次跨租户数据泄漏**。
 * `AsyncLocalStorage` 的语义是「每个异步调用链一份」，实测在 Bun 下交错 await
 * 也不会串号（`values [101,101,202,202,303,303]`，见测试）。
 *
 * ## 它不是什么
 *
 * 它不是「全局变量」：`currentCall()` 在**没有请求的**上下文里（定时任务、
 * 启动期、单测直接调 service）返回 `undefined` —— 那种调用本来就没有登录态，
 * 给一个空对象当「匿名」会让「定时任务被当成匿名用户」这种缺陷变得合法。
 * 需要主体的调用点必须显式处理「没有流程上下文」这一支。
 */

import { AsyncLocalStorage } from 'node:async_hooks'

/** 一次调用里随异步链传播的事实。业务侧只读。 */
export interface CallFrame<Ctx = unknown> {
  /** 本次调用的身份载体（HTTP 上是 `HttpContext`）。 */
  readonly context: Ctx
  /**
   * 这次调用**是什么**：`GET /iot/component/models/:modelId`。
   *
   * 日志与审计需要它，而它不该作为一个形参一路传下去。格式是
   * `${method} ${path}`（path 含前缀，与路由表逐字一致）。
   */
  readonly label: string
  /** 路由模块键；非 HTTP 调用可以不给。 */
  readonly routeKey?: string
  /** 请求 id：一次请求一个，用于把散落的多条日志串起来。只是透传，本包不生成。 */
  readonly requestId?: string
}

const FRAMES = new AsyncLocalStorage<CallFrame>()

/**
 * 在一个调用帧里跑 `run`。
 *
 * `run` 可以是同步函数：`AsyncLocalStorage.run` 会同步调用它，并把上下文
 * 交给它内部产生的所有异步续延 —— 所以「同步处理器」不需要为了拿到上下文
 * 而被强行变成 async。
 */
export function runInCall<Ctx, T>(frame: CallFrame<Ctx>, run: () => T): T {
  return FRAMES.run(frame as CallFrame, run)
}

/** 当前调用帧；不在任何调用里时是 `undefined`（见文件头最后一段）。 */
export function currentCall<Ctx = unknown>(): CallFrame<Ctx> | undefined {
  return FRAMES.getStore() as CallFrame<Ctx> | undefined
}

/** 当前调用帧，没有就抛：用在「必须有登录态」的服务里，报错信息指向调用方式。 */
export function requireCall<Ctx = unknown>(): CallFrame<Ctx> {
  const frame = currentCall<Ctx>()
  if (frame === undefined) {
    throw new Error(
      '当前没有调用上下文：这段代码必须在 runInCall(...) 里执行（HTTP 分发入口会建一个；'
        + '定时任务 / 启动期 / 单测直接调 service 时需要自己包一层）。',
    )
  }
  return frame
}

/** 当前调用帧里的身份载体；没有调用时是 `undefined`。 */
export function currentContext<Ctx = unknown>(): Ctx | undefined {
  return currentCall<Ctx>()?.context
}
