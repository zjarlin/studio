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
  optional as inversifyOptional,
  unmanaged as inversifyUnmanaged,
  type AbstractNewable,
  type BindInWhenOnFluentSyntax,
  type Newable,
  type ServiceIdentifier,
} from "inversify"

import type { ServiceToken, Token } from './tokens.ts'
import type { Contribution } from './contribution.ts'
export { Contribution } from './contribution.ts'
import { installServiceResolver, notifyResolverChange } from './resolver.ts'
import type { ResolvableToken } from './resolver.ts'
export type { ServiceToken, Token } from './tokens.ts'
export type { ResolvableToken } from './resolver.ts'
export {
  activeResolver,
  installServiceResolver,
  notifyResolverChange,
  onResolverChange,
  resolveRequiredService,
  resolveService,
  subscribeResolverChange,
  useService,
  type UseServiceOptions,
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
  readonly cordisValue?: ((value: unknown) => unknown) | undefined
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
  const implementation = target as DecoratedClass & {
    provide?: string
    cordisValue?: (value: unknown) => unknown
  }
  inversifyProvide(implementation, configure)(implementation)
  decoratedProviderRegistrations.push({
    implementation,
    contract: token,
    cordisName: implementation.provide ?? cordisNameOf(token) ?? defaultCordisName,
    cordisValue: implementation.cordisValue,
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

/**
 * 「有就注入，没有就是 `undefined`」—— 给**可选的宿主端口**用。
 *
 * 与 {@link inject} 的区别只有一条，但后果很大：`inject` 在没有绑定时抛
 * `BINDING_NOT_FOUND`（实测 `kind === 2`），而 `getAll()` 会把这个异常原样抛出去
 * —— 于是**一个可选端口缺失，整批 provider 一起解析失败**。
 *
 * 这不是假设：`/system/database-connection` 的 Controller 要的
 * `ConnectionSettingsService` 只在服务端入口存在（它要读 `node:fs`
 * 写覆盖文件），契约夹具与浏览器形态都没有。用 `inject` 的话，
 * `root.di.getAll(ApiController)` 会在那一个 Controller 上炸掉，
 * 其余十六个 Controller 的路由一条都挂不上 —— 症状是「整站 404」，
 * 而根因是「这条可选端点没数据」。
 *
 * ## 用它的纪律
 *
 * 只给**宿主可选端口**用，不给功能包内部依赖用。功能包内部依赖缺失是装配错误，
 * 应当响亮失败（`inject` 的默认行为）；把内部依赖写成可选，等于把「接线漏了」
 * 变成运行期 `undefined` 引发的另一处 `TypeError`。
 *
 * 消费方必须显式判空并给出确定语义 —— 典型是 Controller 把 `routeApp` 置为
 * `undefined`（见 `@zjarlin/platform-http/backend` 的 `ApiController.routeApp`），
 * 由 `routeAppsOf` 跳过，而不是让 handler 在请求期才炸。
 */
export function optionalInject<T>(token: ServiceToken<T>): ParameterDecorator {
  const markInjected = inversifyInject(token) as ParameterDecorator
  const markOptional = inversifyOptional() as ParameterDecorator
  // 顺序不能反：`optional()` 是**改已有元数据**（`updateMetadataOptional`），
  // 它作用在 `inject()` 刚写下的那条记录上。反过来先标 optional、再注入，
  // `inject()` 会整条覆盖掉可选位，症状是「标了可选却仍然 BINDING_NOT_FOUND」。
  return (target, propertyKey, parameterIndex) => {
    markInjected(target, propertyKey, parameterIndex)
    markOptional(target, propertyKey, parameterIndex)
  }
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
 *   @inject(GRM_DB) private readonly db: PostDbConnection,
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
  private readonly cordisProviderReleases = new Map<string, () => void>()

  constructor(ctx: Context) {
    super(ctx, InversifyBridge.provide)
    ctx.effect(() => () => {
      for (const release of this.cordisProviderReleases.values()) release()
      this.cordisProviderReleases.clear()
    })
    const container = this.container
    ctx.effect(() =>
      installServiceResolver({
        getAll: <T>(token: ResolvableToken<T>) =>
          container.getAll<T>(token as ServiceIdentifier<T>, { optional: true }),
      }),
    )
    this.load(decoratedProviderModule())
    this.publishDecoratedProviders()
  }

  /** 按 token 主动取一个必选服务；多个绑定时沿用 Inversify 的歧义错误。 */
  useService<T>(token: ResolvableToken<T>): T
  /** 按 token 主动取一个可选服务；没有绑定时返回 undefined。 */
  useService<T>(token: ResolvableToken<T>, options: { optional: true }): T | undefined
  useService<T>(token: ResolvableToken<T>, options?: { optional: true }): T | undefined {
    return options?.optional
      ? this.container.get<T>(token as ServiceIdentifier<T>, { optional: true })
      : this.container.get<T>(token as ServiceIdentifier<T>)
  }

  /** 按 token 解析单个服务；保留旧名，新增代码使用 useService。 */
  get<T>(token: ResolvableToken<T>): T {
    return this.container.get<T>(token as ServiceIdentifier<T>)
  }

  /** 缺少可选契约返回 undefined；实现冲突或其依赖缺失仍是装配错误。 */
  getOptional<T>(token: ResolvableToken<T>): T | undefined {
    return this.useService(token, { optional: true })
  }

  /** 按 token 主动取全部服务；没有绑定时返回空数组。 */
  useAll<T>(token: ResolvableToken<T>): T[] {
    return this.container.getAll<T>(token as ServiceIdentifier<T>, { optional: true })
  }

  /** 按 token 解析全部服务；保留旧名，新增代码使用 useAll。 */
  getAll<T>(token: ResolvableToken<T>): T[] {
    return this.useAll(token)
  }

  /**
   * 追加一条**贡献点**绑定（多实现目录的一项），并绑定到**调用方**的 Cordis Fiber。
   *
   * 与 {@link bindInstance} 的区别只有一条，但语义完全不同：
   *
   * | 方法 | 语义 | 用途 |
   * | --- | --- | --- |
   * | `bindInstance` | **替换**（先解绑同名 token） | 单值端口，例如预览覆盖宿主实现 |
   * | `contribute` | **追加**（多绑定） | 贡献点，例如「顶栏多一个按钮」 |
   *
   * 它和 `@Single(Token)` 是同一件事的两种生命周期：注解在**模块求值期**登记、
   * 随宿主进程存活；这里在**插件 Fiber 内**登记、随插件卸载自动摘除。
   * 两者都写进同一个 Inversify 容器，消费方一律 `getAll` / `useAll` 读取 ——
   * 不存在「静态贡献走容器、动态贡献走另一张表」的第二套机制。
   *
   * 为什么必须有这个入口：`InversifyBridge` 构造时把当时的 `@Single` 注册表一次性
   * 装进容器，之后再求值的模块**不会补登记**（实测：bridge 之后动态 import 的
   * `@Single` 既不在容器里，也不出现在 Cordis 服务名上）。市场插件、`./cordis-plugin`、
   * `./layout-plugin` 都是运行期装载的，只能用这条路径。
   *
   * 同一 token 内 `id` 重复会**立刻抛错**：静默追加的失败症状是「两个包都装了，
   * 界面只出现一个」，而代码里两处看起来都对。
   */
  contribute<T extends Contribution>(token: ResolvableToken<T>, value: T): () => void {
    const container = this.container
    const identifier = token as ServiceIdentifier<T>
    if (this.getAll<T>(token).some((existing) => existing.id === value.id)) {
      throw new Error(`贡献重复注册：${describeToken(token)}#${value.id}`)
    }
    let release: () => void = () => {}
    // `this.ctx` 已被 Cordis 的 tracker 换成**调用方**上下文，所以 effect 归该 Fiber。
    this.ctx.effect(
      () => {
        const binding = container.bind(identifier).toConstantValue(value).getIdentifier()
        notifyResolverChange()
        release = () => {
          container.unbind(binding)
          notifyResolverChange()
        }
        return release
      },
      `di.contribute(${describeToken(token)}#${value.id})`,
    )
    return () => release()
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
        this.publishDecoratedProviders()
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
      const effect = this.ctx.effect
    effect(
      () => {
        if (container.isBound(identifier)) container.unbind(identifier)
        const binding = container.bind(identifier).toConstantValue(value).getIdentifier()
        const releaseCordis = this.publishToCordis(token, value, options)
        notifyResolverChange()
        this.publishDecoratedProviders()
        return () => {
          releaseCordis()
          container.unbind(binding)
          notifyResolverChange()
        }
      },
      label,
    )
  }

  /** 把已经满足依赖的注解 provider 投影到 Cordis；宿主端口晚绑定后再次尝试。 */
  private publishDecoratedProviders(): void {
    for (const registration of this.container.getAll<DecoratedProviderRegistration>(DECORATED_PROVIDER, { optional: true })) {
      const name = registration.cordisName
      if (!name || this.cordisProviderReleases.has(name)) continue

      let service: unknown
      try {
        service = this.container.get(registration.implementation)
      } catch (error) {
        if ((error as { kind?: number }).kind === 2) continue
        throw error
      }

      try {
        const value = registration.cordisValue?.(service) ?? service
        this.cordisProviderReleases.set(name, this.ctx.provide(name, value))
      } catch {
        // 同一作用域已有显式 Cordis 服务时，保留已有实现。
      }
    }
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
