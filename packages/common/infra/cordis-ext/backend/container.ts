import { Container, ContainerModule, type ServiceIdentifier } from 'inversify'
import { installServiceResolver, notifyResolverChange } from './resolver.ts'
import type { ResolvableToken } from './resolver.ts'
import type { Contribution } from './contribution.ts'

export { Container, ContainerModule }

/**
 * 无 Cordis 运行时宿主用的容器句柄。
 *
 * 它同时是「唯一注册表」：`@ui-kit/host` 那批端口模块在模块顶层
 * 通过 `resolveService()` 读到的、Vue 组件通过 `useService()` 读到的，都是这里的绑定。
 * 页面图元沙箱、截图夹具、验收脚本因此不再需要 `configureHostXxx()` 那套模块级 setter。
 */
export interface DiContainerHandle {
  /** 底层容器；需要 `toService` / `inSingletonScope` 等高级绑定时直接用。 */
  readonly container: Container
  /** 绑定实例并广播变更（端口模块据此重赋值 live binding）；返回解绑函数。 */
  bind<T>(token: ResolvableToken<T>, value: T): () => void
  /**
   * 追加一条贡献点绑定（多实现目录的一项）；返回解绑函数。
   *
   * 与 `bind` 的差别就是 Cordis 宿主里 `contribute` 与 `bindInstance` 的差别：
   * 这里**追加**、`bind` **替换**。同一 token 内 `id` 重复立刻抛错，与
   * `InversifyBackend.contribute()` / `InversifyUi.contribute()` 同一套判据 —— 无 Cordis 的夹具 / 预览写贡献点时
   * 不该有第二套语义。
   */
  contribute<T extends Contribution>(token: ResolvableToken<T>, value: T): () => void
  /** 主动取一个必选服务；可选能力传 `{ optional: true }`。 */
  useService<T>(token: ResolvableToken<T>): T
  useService<T>(token: ResolvableToken<T>, options: { optional: true }): T | undefined
  /** 主动取全部服务；没有绑定时返回空数组。 */
  useAll<T>(token: ResolvableToken<T>): T[]
  /** 当前绑定值；未绑定时 undefined。 */
  resolve<T>(token: ResolvableToken<T>): T | undefined
  /** 卸载解析器并清空容器。 */
  dispose(): void
}

/** 只构造容器；不带解析器安装（装饰器容器在 `frontend/container.ts` 组装）。 */
export function createDiContainer(): Container {
  return new Container()
}

/** 把容器装成进程级解析器；返回释放函数。 */
export function installContainerResolver(container: Container): () => void {
  return installServiceResolver({
    getAll: <T>(token: ResolvableToken<T>) =>
      container.getAll<T>(token as ServiceIdentifier<T>, { optional: true })
  })
}

/**
 * 创建一个已装成全局解析器的容器。
 *
 * ```ts
 * const di = createHostContainer()
 * di.bind(HOST_I18N, { translate: (key) => key, locale: () => 'zh-CN', registerMessages: () => {} })
 * ```
 */
export function createHostContainer(): DiContainerHandle {
  const container = new Container()
  const release = installContainerResolver(container)
  const handle: DiContainerHandle = {
    container,
    bind<T>(token: ResolvableToken<T>, value: T): () => void {
      const identifier = token as ServiceIdentifier<T>
      if (container.isBound(identifier)) container.unbind(identifier)
      const binding = container.bind(identifier).toConstantValue(value).getIdentifier()
      notifyResolverChange()
      return () => {
        container.unbind(binding)
        notifyResolverChange()
      }
    },
    contribute<T extends Contribution>(token: ResolvableToken<T>, value: T): () => void {
      const identifier = token as ServiceIdentifier<T>
      const existing = container.getAll<T>(identifier, { optional: true })
      if (existing.some((item) => (item as Contribution).id === value.id)) {
        throw new Error(`贡献重复注册：${identifier.toString()}#${value.id}`)
      }
      const binding = container.bind(identifier).toConstantValue(value).getIdentifier()
      notifyResolverChange()
      return () => {
        container.unbind(binding)
        notifyResolverChange()
      }
    },
    useService<T>(token: ResolvableToken<T>, options?: { optional: true }): T | undefined {
      return options?.optional
        ? container.get<T>(token as ServiceIdentifier<T>, { optional: true })
        : container.get<T>(token as ServiceIdentifier<T>)
    },
    useAll<T>(token: ResolvableToken<T>): T[] {
      return container.getAll<T>(token as ServiceIdentifier<T>, { optional: true })
    },
    resolve<T>(token: ResolvableToken<T>): T | undefined {
      const services = container.getAll<T>(token as ServiceIdentifier<T>, { optional: true })
      if (services.length > 1) {
        throw new Error('同一端口存在多个绑定，无法解析唯一实现')
      }
      return services[0]
    },
    dispose(): void {
      release()
      container.unbindAll()
      notifyResolverChange()
    }
  }
  return handle
}
