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
  type AbstractNewable,
  type BindInWhenOnFluentSyntax,
  type Newable,
  type ServiceIdentifier,
} from "inversify"

/** 不依赖字符串的服务标识符；接口契约请使用抽象类或 createToken 创建的 symbol。 */
export type Token<T> = symbol & { readonly __serviceType?: T }
export type ServiceToken<T> = Newable<T> | AbstractNewable<T> | Token<T>

type DecoratedClass = Newable<unknown>

interface DecoratedProviderRegistration {
  readonly implementation: DecoratedClass
  readonly contract?: ServiceIdentifier<unknown>
  readonly cordisName?: string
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
): void {
  decorateInjectable(target)
  const implementation = target as DecoratedClass & { provide?: string }
  inversifyProvide(implementation, configure)(implementation)
  decoratedProviderRegistrations.push({
    implementation,
    contract: token,
    cordisName: implementation.provide ?? cordisNameOf(token),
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
  return (target) =>
    registerProvider(target, token, (syntax) => {
      syntax.inSingletonScope()
    })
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

/** Cordis Fiber 与 Inversify Container 的桥接服务。 */
export class InversifyBridge extends Service {
  static provide = "di"

  readonly container = new Container()

  constructor(ctx: Context) {
    super(ctx, InversifyBridge.provide)
    this.load(decoratedProviderModule())
    for (const registration of this.container.getAll<DecoratedProviderRegistration>(DECORATED_PROVIDER, { optional: true })) {
      if (!registration.cordisName) continue
      const service = this.container.get(registration.implementation)
      ctx.provide(registration.cordisName, service)
    }
  }

  /** 按 token 解析单个服务；多个绑定时沿用 Inversify 的歧义错误。 */
  get<T>(token: Token<T>): T
  get<T>(token: Newable<T> | AbstractNewable<T>): T
  get<T>(token: ServiceToken<T>): T {
    return this.container.get(token)
  }

  /** 按 token 解析全部服务；没有绑定时返回空数组，便于直接驱动目录和下拉框。 */
  getAll<T>(token: Token<T>): T[]
  getAll<T>(token: Newable<T> | AbstractNewable<T>): T[]
  getAll<T>(token: ServiceToken<T>): T[] {
    return this.container.getAll(token, { optional: true })
  }

  /** 注册一个已有实例，并把解绑动作绑定到当前 Cordis Fiber。 */
  bindInstance<T>(token: ServiceToken<T>, value: T): void {
    const container = this.container
    this.ctx.effect(
      () => {
        const binding = container.bind(token).toConstantValue(value).getIdentifier()
        return () => container.unbind(binding)
      },
      `di.bindInstance(${describeToken(token)})`,
    )
  }

  /** 注册一个 singleton class，并把解绑动作绑定到当前 Cordis Fiber。 */
  bindClass<T>(token: ServiceToken<T>, implementation: Newable<T>): void {
    const container = this.container
    this.ctx.effect(
      () => {
        const binding = container.bind(token).to(implementation).inSingletonScope().getIdentifier()
        return () => container.unbind(binding)
      },
      `di.bindClass(${describeToken(token)})`,
    )
  }

  /** 装载显式 ContainerModule，并把模块卸载绑定到当前 Cordis Fiber。 */
  load(module: ContainerModule): void {
    const container = this.container
    this.ctx.effect(
      () => {
        container.load(module)
        return () => container.unload(module)
      },
      "di.load()",
    )
  }

}

function describeToken(token: ServiceToken<unknown>): string {
  if (typeof token === "symbol") return token.toString()
  return (token as Function).name || "anonymous"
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
