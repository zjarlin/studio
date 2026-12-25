/**
 * Spring Web 注解到路由的注册器。
 *
 * 不引入第二套 HTTP 运行时：每条 `@GetMapping` / `@PostMapping` 等最终都落成
 * `app.get(path, handler, hook)` —— 与功能包手写 Elysia 路由得到同一条链：
 * 同一个 `createRoutePlugin` 实例、同一组切面（鉴权、访问日志）、同一份
 * `app.routes`（OpenAPI 与冲突判重都读它）。注解只是写法的糖，没有独立的路由表。
 *
 * 运行时不做反射：装饰器只在类原型上盖一个不可枚举的符号表，`installControllers`
 * 读这份表并逐条调用 Elysia 的 verb 方法。因此它不依赖 `emitDecoratorMetadata`，
 * 也不要求装饰器在 TS 5（标准装饰器）还是旧实验装饰器下编译 —— 两种写法都只是
 * 在同一个方法上调用同一个符号写入函数。
 */

import type { AnyElysia } from "./route-app.ts"

/** 一条 `@*Mapping` 的元数据，挂在方法所属类的原型上。 */
export interface MappingMeta {
  readonly kind: "http"
  /** 大写 HTTP 方法；空串表示不限方法（`@RequestMapping`）。 */
  readonly method: string
  /** `@RequestMapping({ method })` 显式声明的 HTTP 方法；缺省由装饰器决定。 */
  readonly httpMethod?: string
  /** Controller 方法名。 */
  readonly methodName: string | symbol
  /** 方法级路径；空数组表示前缀本身。 */
  readonly paths: readonly string[]
  /** 合并后的钩子：请求体 / 查询 / 路径参数的模式与 `detail` 元数据。 */
  readonly hook: MappingHook
}

/** 一条映射的钩子形状：Elysia 的 `{ body, query, params, detail, ... }`。 */
export interface MappingHook {
  readonly body?: unknown
  readonly query?: unknown
  readonly params?: unknown
  readonly headers?: unknown
  readonly detail?: Record<string, unknown>
  readonly [key: string]: unknown
}

/** 挂在类上的元数据：`@Controller` 的前缀与文档字段。 */
export interface ControllerMeta {
  readonly kind: "controller"
  readonly prefix: string
  readonly detail?: Record<string, unknown>
}

const ROUTE_TABLE: unique symbol = Symbol.for("zjarlin.platform-http.spring.routes")
const CONTROLLER_META: unique symbol = Symbol.for("zjarlin.platform-http.spring.controller")

interface RouteTable {
  readonly items: MappingMeta[]
}

function routeTableOf(prototype: object): RouteTable {
  const table = (prototype as Record<symbol, unknown>)[ROUTE_TABLE] as RouteTable | undefined
  if (table !== undefined) return table
  const created: RouteTable = { items: [] }
  Object.defineProperty(prototype, ROUTE_TABLE, {
    value: created,
    enumerable: false,
    configurable: true,
    writable: true,
  })
  return created
}

/** 把一条映射记到 `prototype` 上；`@GetMapping` 等装饰器与 `installControllers` 共用。 */
export function registerMapping(prototype: object, mapping: MappingMeta): void {
  routeTableOf(prototype).items.push(mapping)
}

/** 读一个类上登记的映射，按方法声明顺序返回。 */
export function mappingsOf(prototype: object): readonly MappingMeta[] {
  return routeTableOf(prototype).items
}

/** 合入类级 `@Controller` 元数据；后写的 `@Controller` 以后写的前缀为准。 */
export function registerController(prototype: object, meta: ControllerMeta): void {
  Object.defineProperty(prototype, CONTROLLER_META, {
    value: meta,
    enumerable: false,
    configurable: true,
    writable: true,
  })
}

/** 取类级前缀；没有 `@Controller` 时返回 `undefined`。 */
export function controllerMetaOf(prototype: object): ControllerMeta | undefined {
  return (prototype as Record<symbol, unknown>)[CONTROLLER_META] as ControllerMeta | undefined
}

/** 方法级路径支持单串或数组；数组里可以出现空串（挂在 Controller 前缀本身）。 */
export type PathOrPaths = string | readonly string[]

/** 类前缀与方法路径拼接：斜杠归一，空串表示类前缀本身。 */
export function joinPrefix(prefix: string, path: string): string {
  if (path.length === 0) return prefix.length === 0 ? "/" : prefix
  if (prefix.length === 0) return path.startsWith("/") ? path : `/${path}`
  const head = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix
  return path.startsWith("/") ? `${head}${path}` : `${head}/${path}`
}

export type { AnyElysia }
