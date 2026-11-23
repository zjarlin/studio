import "reflect-metadata"
import { buildProviderModule, provide as inversifyProvide } from "@inversifyjs/binding-decorators"
import { Context, Service } from "@deepseek-ai/cordis"
import {
  Container,
  ContainerModule,
  decorate,
  inject as inversifyInject,
  injectable as inversifyInjectable,
  multiInject as inversifyMultiInject,
  unmanaged as inversifyUnmanaged,
  type AbstractNewable,
  type BindInWhenOnFluentSyntax,
  type Newable,
  type ServiceIdentifier,
} from "inversify"

import type { ServiceToken, Token } from './tokens.ts'
import { installServiceResolver, notifyResolverChange } from './resolver.ts'
import type { ResolvableToken } from './resolver.ts'
export type { ServiceToken, Token } from './tokens.ts'
export type { ResolvableToken } from './resolver.ts'
export {
  activeResolver,
  installServiceResolver,
  notifyResolverChange,
  onResolverChange,
  requireService,
  resolveService,
  subscribeResolverChange,
  type ServiceResolver,
} from './resolver.ts'

type DecoratedClass = Newable<unknown>

/**
 * `bindInstance` / `bindClass` 的发布选项。
 *
 * 泛型参数是绑定值的类型：投影函数必须能读到端口字段（`port.router`），
 * 写成 `(value: never)` 会让调用方拿到 `never`，参数一访问属性就报「不存在于 never」。
 */
export interface BindOptions<T = unknown> {
  /** 覆盖 Cordis 服务名；默认取 token 的 `Symbol.keyFor()`。 */
  cordisName?: string
  /**
   * 发布到 Cordis 时包装绑定值。
   *
   * 业务插件长期按 `ctx.get('host:xxx')!.value` 取值，而容器里存的是端口对象本身；
   * 默认投影成 `{ value }`，需要原样暴露时传 `(value) => value`。
   */
  cordisValue?: (value: T) => unknown
}

/**
 * 一条已登记的 provider。
 *
 * 三个可选字段都显式带 `| undefined`：本仓开了 `exactOptionalPropertyTypes`，
 * 而登记处是从 `token?: …` 这类参数直接赋值的 —— 不给 `| undefined` 时
 * `contract: token`（类型含 `undefined`）不满足 `contract?: ServiceIdentifier`，
 * 报 TS2379。这不是放宽契约：这三个字段的语义本来就是「可能没有」。
 */
interface DecoratedProviderRegistration {
  readonly implementation: DecoratedClass
  readonly contract?: ServiceIdentifier<unknown> | undefined
  readonly cordisName?: string | undefined
}

const DECORATED_PROVIDER = Symbol("cordis.decorated-provider") as Token<DecoratedProviderRegistration>
const decoratedProviderRegistrations: DecoratedProviderRegistration[] = []

function decorateInjectable(target: Function): void {
  decorate(inversifyInjectable(), target)
}

function registerProvider(
  target: Function,
  token: ServiceIdentifier<unknown> | undefined,
  configure?: (syntax: BindInWhenOnFluentSyntax<unknown>) => void,
  defaultCordisName?: string,
): void {
  decorateInjectable(target)
  const implementation = target as DecoratedClass & { provide?: string }
  inversifyProvide(implementation, configure)(implementation)
  decoratedProviderRegistrations.push({
    implementation,
    contract: token,
    cordisName: implementation.provide ?? cordisNameOf(token) ?? defaultCordisName,
  })
}

function cordisNameOf(token: ServiceIdentifier<unknown> | undefined): string | undefined {
  if (typeof token !== "symbol") return undefined
  return Symbol.keyFor(token) ?? token.description
}

/** 注册一个以自身类型为 token、默认 transient 生命周期的组件。 */
export function Component(): ClassDecorator {
  return (target) => registerProvider(target, undefined)
}

/** 创建带编译期服务类型的 symbol token。 */
export function createToken<T>(description: string): Token<T> {
  return Symbol(description) as Token<T>
}

/** 注册一个 singleton 组件；传入 token 时可作为接口或抽象类的多实现绑定。 */
export function Single(): ClassDecorator
export function Single<T>(token: ServiceToken<T>): ClassDecorator
export function Single<T>(token?: ServiceToken<T>): ClassDecorator {
  return (target) => {
    const defaultName = token === undefined ? target.name.charAt(0).toLowerCase() + target.name.slice(1) : undefined
    registerProvider(target, token, (syntax) => syntax.inSingletonScope(), defaultName)
  }
}

/** 只声明服务 token 的 provider，生命周期由 Inversify 默认规则决定。 */
export function Provides<T>(token: ServiceToken<T>): ClassDecorator {
  return (target) => registerProvider(target, token)
}

/** 参数或属性注入，token 保持为类型化 class/symbol。 */
export function inject<T>(token: ServiceToken<T>): ParameterDecorator & PropertyDecorator {
  return inversifyInject(token)
}

/** 多实现注入，等价于 Inversify 的 multiInject。 */
export function multiInject<T>(token: ServiceToken<T>): ParameterDecorator & PropertyDecorator {
  return inversifyMultiInject(token)
}

/**
 * 「这一位容器不要管」—— 等价于 Inversify 的 `unmanaged`。
 *
 * 用在**可选的第二参数**上（用例要注入夹具实现的那种）：
 *
 * ```ts
 * constructor(
 *   @inject(DB_CONNECTION) private readonly db: PostDbConnection,
 *   @unmanaged() contracts?: LowcodeContractResolver,
 * ) { … }
 * ```
 *
 * 不标它会直接炸，而且炸在**桥接构造期**而不是取用时：TypeScript 里可选参数的
 * `constructor.length` 仍然把它算进去（实测 `length = 2`），Inversify 于是要求
 * 两位都有注入元数据，缺一位就抛
 * `Found unexpected missing metadata on type "X"` —— 那时所有 `@Single` 都还没装配，
 * 整个宿主起不来。标了 `@unmanaged()` 之后这一位既不计入「必须注入」，
 * 调用方仍然可以手动传。
 */
export function unmanaged(): ParameterDecorator {
  return inversifyUnmanaged()
}

/** 把装饰器 provider 的实现绑定、共享契约别名和注册清单装进同一个容器。 */
export function decoratedProviderModule(): ContainerModule {
  const providerModule = buildProviderModule()
  return new ContainerModule((options) => {
    providerModule.load(options)
    for (const registration of decoratedProviderRegistrations) {
      if (registration.contract && registration.contract !== registration.implementation) {
        options.bind(registration.contract).toService(registration.implementation)
      }
      options.bind(DECORATED_PROVIDER).toConstantValue(registration)
    }
  })
}

/**
 * Cordis Fiber 与 Inversify Container 的桥接服务。
 *
 * 它是全仓**唯一**的注册表：装饰器 provider、宿主端口绑定和宿主自身服务都进这一个
 * 容器。构造时把容器安装成 `resolver.ts` 的全局解析器，端口模块据此在模块顶层读到
 * 宿主实现，不需要 `configureHostXxx()` 之类的第二套 setter。
 *
 * 每次绑定 / 解绑后广播 `notifyResolverChange()`，让端口模块把新实现重新赋给
 * `export let` 的 live binding。
 */
export class InversifyBridge extends Service {
  static provide = "di"

  readonly container = new Container()

  constructor(ctx: Context) {
    super(ctx, InversifyBridge.provide)
    const container = this.container
    ctx.effect(() =>
      installServiceResolver({
        getAll: <T>(token: ResolvableToken<T>) =>
          container.getAll<T>(token as ServiceIdentifier<T>, { optional: true }),
      }),
    )
    this.load(decoratedProviderModule())
    for (const registration of this.container.getAll<DecoratedProviderRegistration>(DECORATED_PROVIDER, { optional: true })) {
      if (!registration.cordisName) continue
      // 桥接构造发生在所有 CompiletimePlugin 之前：此时宿主端口
      // （`HOST_REQUEST_CLIENT`、`HOST_AUTH` 这些）还没 `bindInstance`，凡是构造参数里
      // 注入端口的实现都解析不了。这属于正常时序，不能让它把宿主启动搞失败——
      // 绑定本身就在容器里，消费方照旧 `injectService(token)` / `root.di.get()` 取到；
      // 端口自己那批服务名由 `bindInstance` 负责投影。
      // 除「缺绑定」以外的解析失败仍是装配错误，照常抛出。
      let service: unknown
      try {
        service = this.container.get(registration.implementation)
      } catch (error) {
        // Inversify 的 `BINDING_NOT_FOUND`（`kind === 2`）。
        if ((error as { kind?: number }).kind === 2) continue
        throw error
      }
      ctx.provide(registration.cordisName, service)
    }
  }

  /** 按 token 解析单个服务；多个绑定时沿用 Inversify 的歧义错误。 */
  get<T>(token: ResolvableToken<T>): T {
    return this.container.get<T>(token as ServiceIdentifier<T>)
  }

  /** 缺少可选契约返回 undefined；实现冲突或其依赖缺失仍是装配错误。 */
  getOptional<T>(token: ResolvableToken<T>): T | undefined {
    return this.container.get<T>(token as ServiceIdentifier<T>, { optional: true })
  }

  /** 按 token 解析全部服务；没有绑定时返回空数组，便于直接驱动目录和下拉框。 */
  getAll<T>(token: ResolvableToken<T>): T[] {
    return this.container.getAll<T>(token as ServiceIdentifier<T>, { optional: true })
  }

  /**
   * 注册一个已有实例，并把解绑动作绑定到当前 Cordis Fiber。
   *
   * 端口绑定统一走这里：`root.di.bindInstance(HOST_CONFIG, service)`。
   * 重复绑定同一 token（例如独立预览覆盖宿主实现）会先解绑旧绑定，不做静默累加。
   */
  bindInstance<T>(token: ResolvableToken<T>, value: T, options: BindOptions<T> = {}): void {
    return this.bindValue(token, value, `di.bindInstance(${describeToken(token)})`, options)
  }

  /** 注册一个 singleton class，并把解绑动作绑定到当前 Cordis Fiber。 */
  bindClass<T>(token: ResolvableToken<T>, implementation: Newable<T>, options: BindOptions<T> = {}): void {
    const container = this.container
    const identifier = token as ServiceIdentifier<T>
    this.ctx.effect(
      () => {
        if (container.isBound(identifier)) container.unbind(identifier)
        const binding = container.bind(identifier).to(implementation).inSingletonScope().getIdentifier()
        const releaseCordis = this.publishToCordis(token, container.get<T>(identifier), options)
        notifyResolverChange()
        return () => {
          releaseCordis()
          container.unbind(binding)
          notifyResolverChange()
        }
      },
      `di.bindClass(${describeToken(token)})`,
    )
  }

  /**
   * 绑定一个常量，并按 token 名自动发布成 Cordis 服务。
   *
   * Cordis 侧不需要再手写 `ctx.provide('host:xxx', ...)`：同一个对象既进容器，
   * 又以 `Symbol.keyFor(token)`（或 `options.cordisName`）为名出现在 `ctx.get()` 上。
   * 这正是「一套注册表」的落点 —— 容器是唯一事实源，Cordis 只是它的投影。
   */
  private bindValue<T>(
    token: ResolvableToken<T>,
    value: T,
    label: string,
    options: BindOptions<T>,
  ): void {
    const container = this.container
    const identifier = token as ServiceIdentifier<T>
    this.ctx.effect(
      () => {
        if (container.isBound(identifier)) container.unbind(identifier)
        const binding = container.bind(identifier).toConstantValue(value).getIdentifier()
        const releaseCordis = this.publishToCordis(token, value, options)
        notifyResolverChange()
        return () => {
          releaseCordis()
          container.unbind(binding)
          notifyResolverChange()
        }
      },
      label,
    )
  }

  /** 把绑定对象发布到 Cordis；名字已占用时跳过（另一个插件负责那个名字）。 */
  private publishToCordis<T>(token: ResolvableToken<T>, value: T, options: BindOptions<T>): () => void {
    const name = options.cordisName ?? cordisNameOf(token as ServiceIdentifier<unknown>)
    if (!name) return () => {}
    if (this.ctx.get(name, false) !== undefined) return () => {}
    const project: (value: T) => unknown = options.cordisValue ?? ((next) => ({ value: next }))
    try {
      return this.ctx.provide(name, project(value))
    } catch {
      // 同 scope 内已由别的 fiber 提供：容器绑定仍然生效，Cordis 侧沿用现有实现。
      return () => {}
    }
  }

  /** 装载显式 ContainerModule，并把模块卸载绑定到当前 Cordis Fiber。 */
  load(module: ContainerModule): void {
    const container = this.container
    this.ctx.effect(
      () => {
        container.load(module)
        notifyResolverChange()
        return () => {
          container.unload(module)
          notifyResolverChange()
        }
      },
      "di.load()",
    )
  }
}

function describeToken(token: unknown): string {
  if (typeof token === "symbol") return token.toString()
  if (typeof token === "function") return token.name || "anonymous"
  return "anonymous"
}

declare module "@deepseek-ai/cordis" {
  interface Context {
    di: InversifyBridge
  }
}

export const name = "zjarlin/cordis-ext"
export const provide = InversifyBridge.provide

/** Cordis 插件入口。 */
export function apply(ctx: Context): void {
  ctx.plugin(InversifyBridge)
}

export { Container, ContainerModule }

export default { name, provide, apply }
