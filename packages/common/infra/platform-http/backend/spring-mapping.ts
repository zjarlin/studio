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
  /** Controller 方法名。 */
  readonly methodName: string | symbol
  /** 方法级路径；空数组表示前缀本身。 */
  readonly paths: readonly string[]
  /** 合并后的钩子：请求体 / 查询 / 路径参数的模式与 `detail` 元数据。 */
  hook: MappingHook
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

/**
 * 挂在类上的元数据：`@Controller` 的前缀与文档字段。
 *
 * 一个类只允许一个前缀（Spring 的 `@Controller` 也没有「多个基址」的写法）；
 * 方法必须用 `@*Mapping` 标注，`installControllers` 不认裸方法。
 */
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

/**
 * 取「这一层原型自己的」映射表。
 *
 * 必须用 `hasOwnProperty` 判断：直接读 `prototype[ROUTE_TABLE]` 会从父类原型继承同一张表，
 * 子类装饰器随后写进去的映射就会污染父类，重写与覆盖关系也随之失真。
 */
function ownRouteTable(prototype: object): RouteTable | undefined {
  if (!Object.prototype.hasOwnProperty.call(prototype, ROUTE_TABLE)) return undefined
  return (prototype as Record<symbol, unknown>)[ROUTE_TABLE] as RouteTable | undefined
}

function routeTableOf(prototype: object): RouteTable {
  const table = ownRouteTable(prototype)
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

/**
 * 继承链上的全部原型，从基类到子类。
 *
 * 映射表挂在各自原型上，不是 JS 原型继承的数据：子类只做扩展时，必须自己沿链收集
 * 基类映射；子类重写同名方法时，则用子类这一层的整组映射覆盖基类那一组。
 */
export function prototypesOf(prototype: object): readonly object[] {
  const chain: object[] = []
  let current: object | null = prototype
  while (current !== null && current !== Object.prototype) {
    chain.unshift(current)
    current = Object.getPrototypeOf(current)
  }
  return chain
}

/** 把一条映射记到 `prototype` 上；`@GetMapping` 等装饰器与 `installControllers` 共用。 */
export function registerMapping(prototype: object, mapping: MappingMeta): void {
  routeTableOf(prototype).items.push(mapping)
}

/**
 * 读一个类（含父类）上登记的映射，按继承链从基类到子类、同名方法子类覆盖基类返回。
 *
 * 覆盖规则与 Java 一致：子类重写基类的同名方法时，基类那条映射被丢掉，路径由子类
 * 的那条决定（否则同路径会被注册两次，`claim` 会报「同一个端点被两个 Controller
 * 认领」—— 而这是合法的重写，不是冲突）。
 */
export function mappingsOf(prototype: object): readonly MappingMeta[] {
  const winning = new Map<string | symbol, MappingMeta[]>()
  for (const link of prototypesOf(prototype)) {
    const layer = groupByName(ownRouteTable(link)?.items ?? [])
    // 子类这一层的同名方法把基类那一层的同名方法整组替换掉；同层多映射（例如
    // `@RequestMapping({ method: ['GET', 'POST'] })`）仍完整保留。
    for (const key of layer.keys()) winning.delete(key)
    for (const [key, bucket] of layer) winning.set(key, bucket)
  }
  const result: MappingMeta[] = []
  for (const bucket of winning.values()) {
    result.push(...bucket)
  }
  return result
}

/** 同一方法名的多条映射归成一组，顺序保持声明顺序。 */
function groupByName(items: readonly MappingMeta[]): Map<string | symbol, MappingMeta[]> {
  const grouped = new Map<string | symbol, MappingMeta[]>()
  for (const mapping of items) {
    const bucket = grouped.get(mapping.methodName)
    if (bucket === undefined) grouped.set(mapping.methodName, [mapping])
    else bucket.push(mapping)
  }
  return grouped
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

/**
 * 取类级前缀；没有 `@Controller` 时返回 `undefined`。
 *
 * 沿继承链找最近一个带 `@Controller` 的原型：`@Controller` 标在基类上、子类只做
 * 扩展时，子类继承基类前缀（Spring 的 `@RequestMapping` 同理）；子类自己再标一个
 * 则子类优先。
 */
export function controllerMetaOf(prototype: object): ControllerMeta | undefined {
  const chain = prototypesOf(prototype)
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const found = (chain[index] as Record<symbol, unknown>)[CONTROLLER_META] as ControllerMeta | undefined
    if (found !== undefined) return found
  }
  return undefined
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
