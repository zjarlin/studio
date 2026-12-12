/**
 * 路由切面的接线：把 `@zjarlin/aspectt` 挂到 `createRoutePlugin` 上。
 *
 * ## 为什么接在这里，而不是每个功能包各写一次
 *
 * 功能包的路由是链式闭包（`app.get(path, handler, { detail })`）：没有类、没有原型、
 * 处理器不进任何容器。要在这一层做横切，唯一的落点是**注册那一刻**把 handler 包一层。
 * 这个动作只该有一份实现 —— 每个功能包各写一次，就会出现「一半路由有鉴权、
 * 一半没有」那种看不出来的差异（正是当前 150 处手写 `requirePrincipalOf` 的形态）。
 *
 * ## 为什么用「子类覆盖 verb 方法」
 *
 * 实测三条可行路径（bun 1.4.2 / elysia 1.4.32）：
 *
 * | 做法 | 结果 |
 * | --- | --- |
 * | 子类覆盖 `.get` / `.post` / … | ✅ 链式调用与 `routes` 都保持原样 |
 * | Proxy 包 Elysia 实例 | ✅ 也成立（`instanceof` 仍为真），但每次属性读多一跳 |
 * | 注册后改 `routes[i].handler` | ❌ 无效：`handle()` 用的是编译期闭包 |
 *
 * 选子类：它不改变对象的身份与属性访问路径，也不需要在 `configure` 返回之后
 * 再遍历一遍路由表去「补包装」（那样会漏掉 `use()` 进来的子应用）。
 *
 * ## 切面从哪儿来：**进程级注册表，每次分发求值**
 *
 * 不在这里传快照。宿主的装载顺序是拓扑排序出来的，路由模块常常先于鉴权插件就位；
 * 传快照的失效形态是「切面永远不生效」且无任何报错。
 */

import { Elysia } from "elysia"

import { processAspectRegistry, type AspectRegistry } from "@zjarlin/aspectt/shared"
import { createRouteWeaver, type RouteDescriptor, type RouteWeaver } from "@zjarlin/aspectt/http"
import { runInCall } from "@zjarlin/aspectt/http"

/** 覆盖注册的那几个 verb 方法。`all` / `use` / `group` 不在此列（它们不是「一条路由」）。 */
const VERBS = [
    "get",
    "post",
    "put",
    "delete",
    "patch",
    "head",
    "options",
    "trace",
    "connect",
] as const

/** 路由怎么拿到切面集合。宿主可以换掉（测试、按请求装配）。 */
export interface RouteAspectWiringOptions {
    /** 切面来源。缺省 `processAspectRegistry`（`@Single` 同构的进程级表）。 */
    readonly registry?: AspectRegistry
    /** 实例所在包名，参与 `execution(* pkg:Class.*(..))`。 */
    readonly packageName?: string
    /** 关掉织入（宿主自己的测试夹具用；生产恒开）。 */
    readonly disabled?: boolean
}

/**
 * 建一个「会织切面的 Elysia」。
 *
 * 与 `new Elysia({...})` 严格等价，多出来的只有「注册 handler 时包一层」。
 * 没有登记任何切面时行为逐字相同：包装函数在分发时发现切面为空，直接
 * 调用原 handler 并返回它的原值（同步处理器仍同步）。
 */
export class AspectElysia extends Elysia {
    static create(
        options: ConstructorParameters<typeof Elysia>[0],
        wiring: RouteAspectWiringOptions = {},
    ): AspectElysia {
        const instance = new AspectElysia(options as never)
        const registry = wiring.registry ?? processAspectRegistry
        // `routeKey` 从 prefix 里取：`createRoutePlugin` 建实例时一定带了它。
        const routeKey = typeof options?.prefix === "string" ? options.prefix : ""
            ; (instance as AspectElysiaInternal).__routeWeaver = createRouteWeaver({
                aspectsOf: () => registry.all(),
                ...(wiring.packageName === undefined ? {} : { packageName: wiring.packageName }),
            })
            ; (instance as AspectElysiaInternal).__routeKey = routeKey
            ; (instance as AspectElysiaInternal).__aspectsDisabled = wiring.disabled === true
        return instance
    }

    /** 内部：本实例的织入器（`createRoutePlugin` 不直接用，留给诊断与用例）。 */
    get routeWeaver(): RouteWeaver | undefined {
        return (this as AspectElysiaInternal).__routeWeaver
    }
}

interface AspectElysiaInternal {
    __routeWeaver?: RouteWeaver
    __routeKey?: string
    __aspectsDisabled?: boolean
}

/**
 * 把 verb 方法包一层：注册时织 handler。
 *
 * 为什么用 `Object.defineProperty` 而不是类里的方法：Elysia 的 verb 方法返回
 * **同一实例**（链式），覆盖时要把「父类方法的返回值」原样交回；写成类方法后
 * `super.get(...)` 在 TS 里对重载签名会丢类型（实测 `AnyElysia` 与 `Elysia<…>`
 * 的连锁泛型对不上，报 TS2375）。运行时用属性覆盖，类型上仍然按父类声明。
 */
export function installRouteAspects(instance: object, wiring: RouteAspectWiringOptions = {}): void {
    const registry = wiring.registry ?? processAspectRegistry
    const target = instance as unknown as Record<string, unknown> & AspectElysiaInternal
    const routeKey = typeof (instance as { config?: { prefix?: unknown } }).config?.prefix === "string"
        ? String((instance as { config: { prefix: string } }).config.prefix)
        : target.__routeKey ?? ""
    const weaver = createRouteWeaver({
        aspectsOf: () => registry.all(),
        ...(wiring.packageName === undefined ? {} : { packageName: wiring.packageName }),
    })

    for (const verb of VERBS) {
        const original = target[verb]
        if (typeof original !== "function") continue
        const method = verb.toUpperCase()
        target[verb] = function weavedRegistration(
            this: unknown,
            path: string,
            handler: unknown,
            ...rest: unknown[]
        ): unknown {
            if (wiring.disabled !== true && typeof handler === "function") {
                const descriptor: RouteDescriptor = {
                    routeKey,
                    method,
                    path: joinPath(routeKey, path),
                    // `anonymous` 从 `detail` 里读：那是 Elysia 唯一的自由元数据槽，
                    // 也是 `routesOf()` 读同一份事实的地方 —— 两处必须是同一个来源。
                    anonymous: anonymousOf(rest[0]),
                }
                handler = weaver.weave(descriptor, handler as never)
            }
            const result = (original as (this: unknown, ...args: unknown[]) => unknown).call(this, path, handler, ...rest)
            // 链式返回的可能是本实例，也可能是子类的累积实例：两种都要继续可织。
            if (result !== undefined && result !== null && result !== instance && result !== this) {
                // 链式返回的是**同一实例**（Elysia 的 verb 方法返回 `this`），这里只是兜底：
                // 真有另一个对象返回时也要能继续织，否则「`use()` 进来的子应用不被织」
                // 会表现为「部分端点没有鉴权」。
                installRouteAspects(result as object, wiring)
            }
            return result
        }
    }
}

/** `detail.anonymous === true` 才是匿名；其余（含缺省）都算需要主体。 */
function anonymousOf(detail: unknown): boolean | undefined {
    if (detail === null || typeof detail !== "object") return undefined
    const value = (detail as { detail?: unknown }).detail
    if (value === null || typeof value !== "object") return undefined
    const anonymous = (value as { anonymous?: unknown }).anonymous
    return typeof anonymous === "boolean" ? anonymous : undefined
}

/** prefix + 相对路径 → 完整路径（与 `app.routes[i].path` 同形，用于诊断）。 */
function joinPath(routeKey: string, path: string): string {
    if (path.length === 0) return routeKey.length === 0 ? "/" : routeKey
    if (routeKey.length === 0) return path.startsWith("/") ? path : `/${path}`
    const head = routeKey.endsWith("/") ? routeKey.slice(0, -1) : routeKey
    return path.startsWith("/") ? `${head}${path}` : `${head}/${path}`
}

/**
 * 在一次分发里跑「建帧 → 执行」。
 *
 * 为什么要建帧：服务层要靠 `currentContext()` 取登录态（见
 * `@zjarlin/aspectt/http` 的 `call-context.ts`）。不建帧的后果是服务里永远拿不到主体，
 * 而唯一的替代方案是「把 `context` 一路当形参传下去」—— 那正是要消除的东西。
 */
export function withCallFrame<T>(
    input: { context: unknown; routeKey: string; method: string; path: string },
    run: () => T,
): T {
    return runInCall(
        {
            context: input.context,
            label: `${input.method} ${input.path}`,
            routeKey: input.routeKey,
        },
        run,
    )
}
