/**
 * 路由层连接点：**唯一**一个「核心不认识、集成层认识」的上下文形状。
 *
 * ## 为什么不在 `aspectt` 核心定义 HTTP 概念
 *
 * 核心只谈「类 / 方法 / 参数个数」，它对 HTTP 一无所知 —— 换个宿主（消息队列、
 * 定时任务、RPC）时切面照样能用。一旦把 `path` / `anonymous` 写进 `AspectMember`，
 * 这个包就变成「半个 HTTP 框架」，非 HTTP 宿主得为自己不存在的方法名兜底。
 *
 * 所以事实放在 `JoinPoint.context` 这个不透明槽里，**写入方与读取方都是本文件**：
 * `createRoutePlugin` 织入时写，鉴权切面读。两侧同包，形状改动一次编译就能暴露。
 */
export interface RouteTarget {
  /** 路由模块键（`/iot/component`）。诊断与日志需要它来定位是哪块。 */
  readonly routeKey: string
  /** `RouteSpec.method` 的大写形式。 */
  readonly method: string
  /** 含前缀的完整路径模板（`/iot/component/models/:modelId`）。 */
  readonly path: string
  /**
   * 这条路由是否允许匿名。
   *
   * 三态必须分开：`true` = 显式声明匿名；`false` = 显式声明需要主体；
   * `undefined` = 没写 `detail.anonymous`，按「需要主体」处理（旧协议的默认）。
   * 只有真的三态存在时，`auth-aspect` 才能在不带声明的情况下也守住。
   */
  readonly anonymous: boolean | undefined
}

/** 从连接点上下文里取路由事实；不是路由层织入的就回 `undefined`。 */
export function routeTargetOf(context: unknown): RouteTarget | undefined {
  if (context === null || typeof context !== 'object') return undefined
  const candidate = context as Partial<RouteTarget>
  if (typeof candidate.routeKey !== 'string') return undefined
  if (typeof candidate.method !== 'string') return undefined
  if (typeof candidate.path !== 'string') return undefined
  return {
    routeKey: candidate.routeKey,
    method: candidate.method,
    path: candidate.path,
    anonymous: typeof candidate.anonymous === 'boolean' ? candidate.anonymous : undefined,
  }
}

/**
 * 路由层成员的签名。
 *
 * 为什么用「路由键拼出来的类名」而不是 `Elysia` / `Elysia 插件`：
 * 切入点表达式要能一眼看出命中哪一块（`execution(* @zjarlin/platform-http:Route.iot_component.*(..))`
 * 读起来仍然很糟），所以真正推荐的是 {@link ROUTE_KIND_MARK} 配合 `marked()`，
 * 名字只用于诊断输出。
 */
export const ROUTE_KIND_MARK = 'Route'

/** 路由成员的类名：模块键 → 合法标识符（`/iot/component` → `IotComponent`）。 */
export function routeClassNameOf(routeKey: string): string {
  const parts = routeKey.split(/[^A-Za-z0-9]+/).filter((part) => part.length > 0)
  const joined = parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('')
  return joined.length === 0 ? 'Route' : `${joined}Route`
}

/** 路由成员的方法名：`GET /pages/:code` → `getPagesByCode`。 */
export function routeMethodNameOf(method: string, path: string): string {
  const verb = method.toLowerCase()
  const tail = path
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.startsWith(':')
      ? `By${segment.slice(1).charAt(0).toUpperCase()}${segment.slice(2)}`
      : segment.replace(/[^A-Za-z0-9]+/g, '_'))
    .join('_')
  return tail.length === 0 ? verb : `${verb}_${tail}`
}
