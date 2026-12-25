/**
 * Spring Web 注解驱动路由：`@Controller` 类 → 一组 Elysia 路由。
 *
 * 设计约束（与仓内 `docs/agents/controller-and-response.md` 的边界一致）：
 *
 * - **没有独立的路由表**：每条映射都调 `app.get/post/…`，与手写 Elysia 路由
 *   落在同一个 `createRoutePlugin` 实例上，切面（鉴权、访问日志）与
 *   `app.routes`（OpenAPI、端点判重）自动生效。
 * - **实例化交给调用方**：`installControllers(app, controllers)` 收的已经是实例
 *   （通常是 `root.di.getAll(...)` 或按类名从容器 `get()` 来的）。
 *   本层不做 `new`，也不猜构造参数。
 */

import type { AnyElysia } from './route-app.ts'
import { controllerMetaOf, joinPrefix, mappingsOf, type MappingHook, type MappingMeta } from './spring-mapping.ts'
import { parameterBindingsOf, responseStatusOf, type ParameterBinding } from './spring-decorators.ts'

type ArgumentSource =
  | { readonly kind: 'pathVariable'; readonly name: string }
  | { readonly kind: 'requestParam'; readonly name: string }
  | { readonly kind: 'requestBody' }
  | { readonly kind: 'requestHeader'; readonly name: string }
  | { readonly kind: 'request' }
  | { readonly kind: 'context' }

interface BoundParameter {
  readonly index: number
  readonly source: ArgumentSource
}

/** 装机结果：每个 Controller 实例实际挂上过的端点，供诊断与用例断言。 */
export interface InstalledController {
  readonly controller: string
  readonly prefix: string
  readonly endpoints: readonly string[]
}

type VerbName = 'get' | 'post' | 'put' | 'delete' | 'patch' | 'head' | 'options' | 'all'
type VerbFunction = (path: string, handler: unknown, hook?: unknown) => unknown

const VERB_NAMES: readonly VerbName[] = ['get', 'post', 'put', 'delete', 'patch', 'head', 'options', 'all']

/**
 * 把一批 `@Controller` 实例装到宿主的路由实例上。
 *
 * `app` 必须是 `createRoutePlugin` 建出来的实例（或任意 Elysia 实例）：本函数只调用
 * 它已有的 verb 方法，不创建新的 Elysia。`routePrefix` 是挂在所有 Controller 前面的
 * 部署前缀，处理器的 `params` / `query` 仍只看到 Controller 自己的那段路径。
 *
 * 同一个 Controller 实例装两次直接跳过（返回的清单里不会出现重复端点），不会
 * 静默覆盖已有路由。没有 `@Controller` 方法映射的类被跳过。
 */
export function installControllers(
  app: AnyElysia,
  controllers: Iterable<object>,
  routePrefix = '',
): readonly InstalledController[] {
  const installed: InstalledController[] = []
  const seen = new Set<object>()
  const verbs = verbTable(app)
  for (const controller of controllers) {
    if (controller === null || typeof controller !== 'object') continue
    if (seen.has(controller)) continue
    seen.add(controller)
    const ctor = controller.constructor as { readonly prototype: object; readonly name: string }
    const prototype = ctor.prototype
    const prefix = controllerMetaOf(prototype)?.prefix ?? ''
    const mappings = mappingsOf(prototype)
    if (mappings.length === 0) continue
    const endpoints: string[] = []
    for (const mapping of mappings) {
      const method = mapping.method.toUpperCase()
      const verb = method === '' ? 'all' : verbs.get(method)
      if (verb === undefined) {
        throw new Error(
          `Controller ${ctor.name} 声明了不支持的 HTTP 方法 ${method}（路径 ${mapping.paths.join(', ') || prefix}）。`,
        )
      }
      const paths = mapping.paths.length === 0 ? [prefix] : mapping.paths.map((path) => joinPrefix(prefix, path))
      const parameters = bindParameters(prototype, mapping)
      const status = responseStatusOf(prototype, mapping.methodName)
      const handler = (...args: unknown[]) => dispatch(controller, mapping, parameters, args[0])
      for (const path of paths) {
        const routerPath = joinPrefix(routePrefix, path)
        registerVerb(app, verb, routerPath, handler, mapping.hook, status)
        endpoints.push(`${method === '' ? 'ALL' : method} ${routerPath}`)
      }
    }
    installed.push({
      controller: ctor.name,
      prefix: joinPrefix(routePrefix, prefix),
      endpoints,
    })
  }
  return installed
}

function verbTable(app: AnyElysia): Map<string, VerbName> {
  const table = new Map<string, VerbName>()
  const candidate = app as unknown as Record<string, unknown>
  for (const name of VERB_NAMES) {
    if (name === 'all') continue
    if (typeof candidate[name] === 'function') table.set(name.toUpperCase(), name)
  }
  return table
}

function bindParameters(prototype: object, mapping: MappingMeta): readonly BoundParameter[] {
  const bindings: readonly ParameterBinding[] = parameterBindingsOf(prototype, mapping.methodName)
  return bindings.map((binding) => ({ index: binding.index, source: sourceOf(binding.binding) }))
}

function sourceOf(binding: ParameterBinding['binding']): ArgumentSource {
  switch (binding.kind) {
    case 'pathVariable':
      return { kind: 'pathVariable', name: binding.name ?? '' }
    case 'requestParam':
      return { kind: 'requestParam', name: binding.name ?? '' }
    case 'requestBody':
      return { kind: 'requestBody' }
    case 'requestHeader':
      return { kind: 'requestHeader', name: binding.name }
    case 'request':
      return { kind: 'request' }
    case 'context':
      return { kind: 'context' }
  }
}

function registerVerb(
  app: AnyElysia,
  verb: VerbName,
  path: string,
  handler: (...args: unknown[]) => unknown,
  hook: MappingHook,
  status: number | undefined,
): void {
  const target = app as unknown as Record<VerbName, VerbFunction | undefined>
  const register = target[verb]
  if (typeof register !== 'function') {
    throw new Error(`宿主路由实例不支持 ${verb.toUpperCase()}。`)
  }
  const wrapped = status === undefined
    ? handler
    : (context: unknown) => {
        const value = handler(context)
        const set = readSet(context)
        if (set !== undefined) set.status = status
        return value
      }
  if (Object.keys(hook).length === 0) {
    register.call(app, path, wrapped)
    return
  }
  register.call(app, path, wrapped, hook)
}

/**
 * `@ResponseStatus` 通过 `set.status` 生效，而不是改写返回值：处理器可能返回
 * 已经成型的 `Response`（状态码是它自己的事实），也可能返回普通对象（交给
 * Elysia 序列化）；两条路径都走 `set.status` 才能共用一个出口。
 */
function readSet(context: unknown): { status?: number | string } | undefined {
  if (context === null || typeof context !== 'object') return undefined
  if (!('set' in context)) return undefined
  const set = context.set as unknown
  if (set === null || typeof set !== 'object') return undefined
  // Elysia 的 `set` 是它自己的可变状态袋：只有 `status` 这一格本层会写。
  return set as { status?: number | string }
}

/**
 * 按参数绑定把 Elysia 上下文拆成方法实参，再以原形参顺序调用 Controller 方法。
 *
 * `name` 缺省时退化成「容器里唯一那个键」：运行时拿不到 TS 形参名（转译后是
 * `a0`），所以缺名字只在容器里恰好一项时可用，多项时返回 `undefined`。
 */
function dispatch(
  controller: object,
  mapping: MappingMeta,
  parameters: readonly BoundParameter[],
  context: unknown,
): unknown {
  const fn = (controller as Record<string | symbol, unknown>)[mapping.methodName]
  if (typeof fn !== 'function') {
    throw new Error(`Controller ${(controller as object).constructor.name} 缺少方法 ${String(mapping.methodName)}`)
  }
  const args: unknown[] = []
  for (const parameter of parameters) {
    args[parameter.index] = valueOf(parameter.source, context)
  }
  return (fn as (...input: unknown[]) => unknown).apply(controller, args)
}

function valueOf(source: ArgumentSource, context: unknown): unknown {
  const record = context !== null && typeof context === 'object' ? (context as Record<string, unknown>) : {}
  switch (source.kind) {
    case 'pathVariable':
      return pick(record.params, source.name)
    case 'requestParam':
      return pick(record.query, source.name)
    case 'requestBody':
      return record.body
    case 'requestHeader':
      if (record.request instanceof Request) return record.request.headers.get(source.name) ?? ''
      return ''
    case 'request':
      return record.request
    case 'context':
      return context
  }
}

function pick(container: unknown, name: string): unknown {
  if (container === null || typeof container !== 'object') return undefined
  const record = container as Record<string, unknown>
  if (name.length === 0) {
    const values = Object.values(record)
    return values.length === 1 ? values[0] : undefined
  }
  return record[name]
}
