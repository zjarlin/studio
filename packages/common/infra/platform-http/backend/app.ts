/**
 * 单 App 组合入口。
 *
 * Elysia 1.4 的 `.use()` 原生接受插件数组，并通过 `MergeElysiaInstances`
 * 把每个插件的 `~Routes` 合并到同一个 App 上。这里只用这一条官方路径：
 * 运行时的普通 `for` 循环逐个 `.use()` 虽然能挂上路由，但返回类型会退化成
 * 基础 `Elysia`，Eden 拿不到任何路径。
 *
 * 组合器每次调用都创建一个新的宿主 App，不提供共享单例。功能包插件仍由
 * `createRoutePlugin()` 各自创建，插件之间的路由表不会因为经过本函数而串台。
 */
import { Elysia, type AnyElysia, type MergeElysiaInstances } from "elysia"

/** 建 App 时固定下来的宿主身份。 */
export interface ApiAppOptions {
  /** Elysia 插件名；同一宿主内应保持唯一。 */
  readonly name: string
}

/**
 * 由插件元组组合出的单个对外 App。
 *
 * `Plugins` 保持调用点的元组形状，`~Routes` 才能逐项合并。调用方如果把插件
 * 装进一个普通数组再传进来，类型会在传参处退化，这正是本类型要拦下的写法。
 */
export type ApiApp<Plugins extends readonly AnyElysia[]> = MergeElysiaInstances<[...Plugins]>

/**
 * 把多个功能包插件组合成一个 Elysia App。
 *
 * `plugins` 写成只读元组，调用点可以直接传 `[tunnelPlugin(service), postPlugin]`
 * 这样的字面量。Elysia 的 `.use()` 类型要求可变元组，但实现只遍历、不写入，
 * 因此这里把只读元组展开成可变元组后交给官方 variadic 重载。
 */
export function createApiApp<const Plugins extends readonly AnyElysia[]>(
  options: ApiAppOptions,
  plugins: Plugins,
): ApiApp<Plugins> {
  return new Elysia({
    name: options.name,
    aot: false,
  }).use(plugins as [...Plugins])
}
