/**
 * 把切面挂到**路由处理器**上：AspectJ 在 JVM 上做不到的那一半。
 *
 * ## 为什么这一层要单独存在
 *
 * `weaveClass` / `weaveObject` 换的是**类/实例的方法** —— 它要求「有这个对象」。
 * 而路由层是一堆闭包：`app.get('/x', ({ context }) => …)` 里的那个函数不进任何类，
 * 没有原型可织，`getAll(ApiController)` 拿到的 Controller 实例上也看不见它
 * （它闭在 `routeApp` getter 里）。
 *
 * 于是「150 处手写 `requirePrincipalOf(context)`」就出现了：每写一条路由都要记得
 * 补一句校验，漏掉的那条**不会有任何报错** —— 它只是少了一次鉴权。
 *
 * 本文件补上这一段：路由注册时把处理器包一层，切面在**分发之前**跑。
 *
 * ## 与 JVM AspectJ 的对应
 *
 * | AspectJ | 本包 |
 * | --- | --- |
 * | `execution(* Controller.*(..))` | 织 Controller 的方法（`weaveClass`） |
 * | `within(@RestController *)` | 织**路由注册**（本文件）—— TS 里 Web 处理器是闭包，没有类 |
 * | `@Around` 建议里 `proceed()` | 包一层 `(ctx) => invokeWithAspects(...)` |
 *
 * 这条差别不是退让：JVM 的 Spring 里处理器是**对象的方法**（所以能织），
 * 而 Elysia 的处理器是**闭包**（只能包）。判据是「有没有可织的成员」。
 *
 * ## 本文件不认识 Elysia
 *
 * 只认「(route 描述, handler) → handler」这个形状。Elysia / Hono / Bun.serve
 * 的差别在调用方（`platform-http` 的 `createRoutePlugin`），不在切面引擎里。
 * 这样换 Web 框架时切面不用重写，也不会把 `elysia` 拖进 `aspectt` 的依赖。
 */

import type { CompiledAspect } from '../shared/aspect.ts'
import { invokeWithAspects, aspectAppliesTo } from '../shared/invoke.ts'
import type { AspectMember } from '../shared/signature.ts'
import {
  ROUTE_KIND_MARK,
  routeClassNameOf,
  routeMethodNameOf,
  routeTargetOf,
  type RouteTarget,
} from './route-target.ts'

export {
  ROUTE_KIND_MARK,
  routeClassNameOf,
  routeMethodNameOf,
  routeTargetOf,
  type RouteTarget,
} from './route-target.ts'
export {
  currentCall,
  currentContext,
  requireCall,
  runInCall,
  type CallFrame,
} from './call-context.ts'
export {
  authenticationError,
  createAuthAspect,
  DEFAULT_UNAUTHENTICATED_MESSAGE,
  principalOf,
  type AuthAspectOptions,
} from './auth-aspect.ts'

/** 一条被织的路由。形状与任何 Web 框架的「路由描述」同构。 */
export interface RouteDescriptor {
  /** 模块键（`/iot/component`）。 */
  readonly routeKey: string
  /** `GET` / `POST`…（大写）。 */
  readonly method: string
  /** 含前缀的路径模板。 */
  readonly path: string
  /** 是否允许匿名；`undefined` = 没声明（按需要主体处理）。 */
  readonly anonymous: boolean | undefined
}

/** 织入选项。 */
export interface RouteWeaveOptions {
  /**
   * 取当前生效的切面。**每次分发都问一次**，不要在这里传快照。
   *
   * 理由：宿主可以在路由注册之后才登记切面（插件装载顺序由拓扑排序决定，
   * 路由模块常常先于鉴权插件就位）。传快照的失效形态是「切面永远不生效」，
   * 而且没有任何报错 —— `cordis-ext` 的 `@optionalInject` 踩的就是这一类。
   */
  readonly aspectsOf: () => readonly CompiledAspect[]
  /** 实例所在包名，参与 `execution(* pkg:Class.*(..))`。 */
  readonly packageName?: string
  /** 类级标记（缺省 `['Route']`，让 `marked('Route')` 能选中全部路由）。 */
  readonly marks?: readonly string[]
  /** 额外的类级标记；与 {@link marks} 合并。 */
  readonly extraMarks?: readonly string[]
}

/** 单条路由的签名（诊断与 `args(n)` 用）。 */
export function routeMemberOf(route: RouteDescriptor, options: Omit<RouteWeaveOptions, 'aspectsOf'> = {}): AspectMember {
  const marks = [...new Set([...(options.marks ?? [ROUTE_KIND_MARK]), ...(options.extraMarks ?? [])])]
  return {
    className: routeClassNameOf(route.routeKey),
    ...(options.packageName === undefined ? {} : { packageName: options.packageName }),
    name: routeMethodNameOf(route.method, route.path),
    kind: 'method',
    // 路由处理器始终只有「Elysia 上下文」一个入参：`args(1)` 是这条切点的稳定判据。
    parameterCount: 1,
    isAsync: true,
    marks,
  }
}

/**
 * 造一个「包处理器」的函数。
 *
 * 返回的 `weave` 在**注册时**调用一次（每条路由一次），返回包装后的处理器；
 * 切面集合在**分发时**才求值（见 {@link RouteWeaveOptions.aspectsOf}）。
 *
 * ## 为什么不是「注册时命中不了就返回原函数」
 *
 * 那样做能省一次函数调用，但会引入一个**静默失效**：路由通常由 Controller 的
 * 构造期注册，而切面可能在插件装载的后一阶段才登记 —— 于是「先注册的路由永远
 * 不被切」。本仓已经踩过同形的坑（`@optionalInject` 在绑定顺序上固化成
 * `undefined`），所以这里选「每次分发求值」。
 *
 * 代价只有一次 `filter`：没有切面命中时**同步处理器仍然同步返回**（不包
 * `Promise`），所以「装没装切面」不会改变返回类型 —— 这条由用例钉住。
 */
/**
 * 包处理器的入口。
 *
 * `handler` 的类型是**任意函数**而不是 `(context) => unknown`：调用方（Web 框架适配层）
 * 把它的具体签名带进来，本层原样转出。写成收窄的函数类型会逼每个调用点写一次
 * `as never` / `as any`，而那正是「类型检查在这里失效」的形态 —— 尤其是 Elysia
 * 的上下文类型是链式累积的，收窄成 `unknown` 再转回原类型需要两次断言。
 */
export interface RouteWeaver {
  /** 泛型只为**保留处理器签名**：调用方拿回的类型与传进来的一致，不需要二次断言。 */
  weave<H extends (...args: never[]) => unknown>(route: RouteDescriptor, handler: H): H
}

export function createRouteWeaver(options: RouteWeaveOptions): RouteWeaver {
  function weave<H extends (...args: never[]) => unknown>(route: RouteDescriptor, handler: H): H {
    const member = routeMemberOf(route, options)
    const target: RouteTarget = {
      routeKey: route.routeKey,
      method: route.method,
      path: route.path,
      anonymous: route.anonymous,
    }
    const original = handler as unknown as (context: unknown) => unknown
    const wrapped = function weavedRouteHandler(this: unknown, context: unknown): unknown {
      const aspects = options.aspectsOf().filter((aspect) => aspectAppliesTo(aspect, member))
      if (aspects.length === 0) {
        // 没有切面：直接转发，不产生 Promise 包装（同步处理器保持同步）。
        return original.call(this, context)
      }
      return invokeWithAspects({
        member,
        receiver: this,
        args: [context],
        invoke: (args) => original.call(this, args[0]),
        aspects,
        context: target,
      })
    }
    return wrapped as unknown as H
  }
  return { weave }
}

/**
 * 从处理器收到的上下文里取路由事实。
 *
 * 两处都要试：`context.routeTarget`（宿主显式放进 ctx 的）与 `JoinPoint.context`
 * （切面拿到的）。放在一起是因为**同一个值有两条到达路径** —— 建议里拿到的是
 * 后者，处理器里拿到的是前者；两边判据必须一致。
 */
export function routeTargetIn(context: unknown): RouteTarget | undefined {
  if (context === null || typeof context !== 'object') return undefined
  const direct = routeTargetOf(context)
  if (direct !== undefined) return direct
  const nested = (context as { routeTarget?: unknown }).routeTarget
  return routeTargetOf(nested)
}
