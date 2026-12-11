import "reflect-metadata"
import { Context, Service } from "@deepseek-ai/cordis"
import {
  Container,
  ContainerModule,
  type Newable,
  type ServiceIdentifier,
} from "inversify"

import type { Contribution } from './contribution.ts'
import { installServiceResolver, notifyResolverChange } from './resolver.ts'
import type { ResolvableToken } from './resolver.ts'
import {
  cordisNameOf,
  decoratedProviderModule,
  type DecoratedProviderRegistration,
  decoratedProviderToken,
} from './providers.ts'
import { unboundOptionalInjectionsOf } from './optional-injection.ts'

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
 * Cordis Fiber 与 Inversify Container 的桥接实现（两半共用）。
 *
 * 它是全仓**唯一**的注册表：装饰器 provider、宿主端口绑定和宿主自身服务都进这一个
 * 容器。构造时把容器安装成 `resolver.ts` 的全局解析器，端口模块据此在模块顶层读到
 * 宿主实现，不需要 `configureHostXxx()` 之类的第二套 setter。
 *
 * 每次绑定 / 解绑后广播 `notifyResolverChange()`，让端口模块把新实现重新赋给
 * `export let` 的 live binding。
 *
 * 这里**只放实现，不放插件身份**：后端与 UI 各自从自己的入口导出具名子类
 * （`InversifyBackend` / `InversifyUi`）。两半边共用同一份容器、装饰器与解析器，
 * 不复制第二套 Inversify；拆开的是「谁可以依赖谁」——后端入口不拉 Vue，
 * UI 入口也不会被后端功能包误用。
 */
export abstract class InversifyBridgeBase extends Service {
  static provide: string = "di"

  readonly container = new Container()
  private readonly cordisProviderReleases = new Map<string, () => void>()

  constructor(ctx: Context) {
    // 不写死名字：由具体子类的 `static provide` 决定，Service 会读 `this.constructor.provide`。
    super(ctx, (new.target as typeof InversifyBridgeBase).provide)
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

  /**
   * 按 token 取**一个**服务。这是容器上唯一的单值读入口。
   *
   * 两种语义靠参数表达，不靠第二个方法名：
   *
   * - 缺省：**必选**。没绑定时抛 `BINDING_NOT_FOUND`；有多个绑定时抛 Inversify 的
   *   歧义错误 —— 两者都是装配错误，静默降级只会让页面看起来坏了。
   * - `{ optional: true }`：可选能力。没绑定返回 `undefined`；**多个绑定仍然抛歧义错**
   *   （实测 `container.get(token, { optional: true })` 照抛 `Ambiguous bindings`），
   *   所以它不等于 `getAll()[0]`：后者会静默挑一个。
   *
   * 名字为什么是 `get` 而不是 `useService`：同一件事在 `di` 上曾有两个名字
   * （`get` / `useService`），而 Vue 的 `useService()` 是**另一个东西** —— 它返回
   * `ComputedRef` 且必须在 `setup` 里调用。两个 `useService` 同行出现时，
   * 看代码的人分不出哪个要 `await`/哪个要 `.value`。现在边界是：**容器只有
   * `get` / `getAll`，`use*` 只属于 Vue 组合式函数**。
   */
  get<T>(token: ResolvableToken<T>): T
  /** 可选能力：没绑定返回 undefined；多绑定或依赖缺失仍然是装配错误。 */
  get<T>(token: ResolvableToken<T>, options: { optional: true }): T | undefined
  get<T>(token: ResolvableToken<T>, options?: { optional: true }): T | undefined {
    return options?.optional
      ? this.container.get<T>(token as ServiceIdentifier<T>, { optional: true })
      : this.container.get<T>(token as ServiceIdentifier<T>)
  }

  /**
   * 按 token 取**全部**服务，容器上唯一的全量读入口。
   *
   * 没有绑定时返回空数组（因此 `getAll` 天生是「可选」的，不需要再传 options）；
   * 这正适合直接喂给前端目录、下拉框数据源或 `routeAppsOf(...)`。
   * `Contribution.order` 的排序在 Vue 侧的 `useAll` 里做，容器这一层不排。
   */
  getAll<T>(token: ResolvableToken<T>): T[] {
    return this.container.getAll<T>(token as ServiceIdentifier<T>, { optional: true })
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
   * 两者都写进同一个 Inversify 容器，消费方一律 `getAll`（Vue 页面用 `useAll`）读取 ——
   * 不存在「静态贡献走容器、动态贡献走另一张表」的第二套机制。
   *
   * 为什么必须有这个入口：`InversifyBackend` / `InversifyUi` 构造时把当时的 `@Single` 注册表一次性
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

  /**
   * 把已经满足依赖的注解 provider 投影到 Cordis；宿主端口晚绑定后再次尝试。
   *
   * ## 「依赖满足」必须把**可选端口**算进去
   *
   * 这里为了投影要 `container.get(implementation)` —— 那是**实例化**，而 `@Single`
   * 是单例。对纯 `@inject` 的 provider，缺依赖时 `get()` 抛 `BINDING_NOT_FOUND`
   * （`kind === 2`），下一轮绑定会重试，没问题。
   *
   * `@optionalInject` 的**不抛**：解析成 `undefined`，`get()` 成功，于是单例被
   * 带着 `undefined` 冻住，端口后来绑上也读不回来。宿主真实的绑定顺序是
   * 「先 `GRM_DB`、后可选端口」，所以这不是理论问题：`ConnectionSettingsService.
   * available` 会恒为 `false`（`/system/database-connection` 永远 404）、
   * `RuntimeCrud` 的发号器永远缺号。
   *
   * 因此先问 {@link unboundOptionalInjectionsOf}：还有可选端口没绑就**先不投影**
   * （也就不实例化），等那个 token 绑上时 `bindValue` 再调一次本方法。
   */
  private publishDecoratedProviders(): void {
    const token = decoratedProviderToken()
    for (const registration of this.container.getAll<DecoratedProviderRegistration>(token, { optional: true })) {
      const name = registration.cordisName
      if (!name || this.cordisProviderReleases.has(name)) continue

      // 可选端口还没绑：现在投影会把 `undefined` 冻进单例。等下一次绑定重试。
      const pending = unboundOptionalInjectionsOf(registration.implementation, (identifier) =>
        this.container.isBound(identifier),
      )
      if (pending.length > 0) continue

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

// 只在这里声明一次 `ctx.di`：两半边的子类都继承同一个基类，若各自再声明一遍，
// 同时 import `/backend` 与 `/frontend` 的程序会报「属性类型不一致」（TS2717）。
declare module "@deepseek-ai/cordis/lib/types/context" {
  interface Context {
    di: InversifyBridgeBase
  }
}
