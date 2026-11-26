import 'reflect-metadata'
import { buildProviderModule, provide as inversifyProvide } from '@inversifyjs/binding-decorators'
import {
  ContainerModule,
  decorate,
  injectable as inversifyInjectable,
  type BindInWhenOnFluentSyntax,
  type Newable,
  type ServiceIdentifier,
} from 'inversify'

import type { ServiceToken, Token } from './tokens.ts'

type DecoratedClass = Newable<unknown>

/**
 * 一条已登记的 provider。
 *
 * 三个可选字段都显式带 `| undefined`：本仓开了 `exactOptionalPropertyTypes`，
 * 而登记处是从 `token?: …` 这类参数直接赋值的 —— 不给 `| undefined` 时
 * `contract: token`（类型含 `undefined`）不满足 `contract?: ServiceIdentifier`，
 * 报 TS2379。这不是放宽契约：这三个字段的语义本来就是「可能没有」。
 */
export interface DecoratedProviderRegistration {
  readonly implementation: DecoratedClass
  readonly contract?: ServiceIdentifier<unknown> | undefined
  readonly cordisName?: string | undefined
  readonly cordisValue?: ((value: unknown) => unknown) | undefined
}

const DECORATED_PROVIDER = Symbol('cordis.decorated-provider') as Token<DecoratedProviderRegistration>
const decoratedProviderRegistrations: DecoratedProviderRegistration[] = []

// 注册表是进程级单例：装饰器在模块求值期写入，桥接构造时一次性装进容器。
export function decoratedProviders(): readonly DecoratedProviderRegistration[] {
  return decoratedProviderRegistrations
}

export function decoratedProviderToken(): Token<DecoratedProviderRegistration> {
  return DECORATED_PROVIDER
}

export function cordisNameOf(token: ServiceIdentifier<unknown> | undefined): string | undefined {
  if (typeof token !== 'symbol') {
    return undefined
  }
  return Symbol.keyFor(token) ?? token.description
}

function registerProvider(
  target: Function,
  token: ServiceIdentifier<unknown> | undefined,
  configure?: (syntax: BindInWhenOnFluentSyntax<unknown>) => void,
  defaultCordisName?: string,
): void {
  decorate(inversifyInjectable(), target)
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
    const defaultName = token === undefined
      ? target.name.charAt(0).toLowerCase() + target.name.slice(1)
      : undefined
    registerProvider(target, token, (syntax) => syntax.inSingletonScope(), defaultName)
  }
}

/** 只声明服务 token 的 provider，生命周期由 Inversify 默认规则决定。 */
export function Provides<T>(token: ServiceToken<T>): ClassDecorator {
  return (target) => registerProvider(target, token)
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
