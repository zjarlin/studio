import { Container, ContainerModule, type ServiceIdentifier } from 'inversify'
import { installServiceResolver, notifyResolverChange } from './resolver.ts'
import type { ResolvableToken } from './resolver.ts'
import type { Contribution } from './contribution.ts'

export { Container, ContainerModule }

/**
 * 无 Cordis 运行时宿主用的容器句柄。
 *
 * 它同时是「唯一注册表」：`@zjarlin/ui-ports/host` 那批端口模块在模块顶层
 * 通过 `getServiceOptional()` 读到的、Vue 组件通过 `useService()` 读到的，都是这里的绑定。
 * 页面图元沙箱、截图夹具、验收脚本因此不再需要 `configureHostXxx()` 那套模块级 setter。
 *
 * 读入口与 `InversifyBridgeBase` **同名同义**：只有 `get` / `getAll`。
 * 两边各自发明名字（这里曾有 `useService` / `useAll` / `resolve`）的代价是
 * 「同一句话三个写法」，而夹具与宿主一旦语义分叉，最不容易被发现。
 */
export interface DiContainerHandle {
  /** 底层容器；需要 `toService` / `inSingletonScope` 等高级绑定时直接用。 */
  readonly container: Container
  /**
   * 绑定实例（**替换**语义：同 token 重复绑定会顶掉前一个），并广播变更
   * （端口模块据此重赋值 live binding）；返回解绑函数。
   *
   * 名字与 Cordis 宿主上的 `bindInstance` **逐字同义** —— 这是同一个动作的两种宿主
   * 形态（有 Fiber / 无 Fiber），不该一边叫 `bindInstance` 一边叫 `bind`。改动前它叫
   * `bind`，调用点写 `di.bindInstance(HOST_DICT, …)`，而容器上恰好也有一个原生
   * `container.bind(token).toConstantValue(…)`，两者**签名与语义都不同**却同名前缀，
   * 读代码时容易以为是同一个东西。
   */
  bindInstance<T>(token: ResolvableToken<T>, value: T): () => void
  /**
   * 追加一条贡献点绑定（多实现目录的一项）；返回解绑函数。
   *
   * 与 `bindInstance` 的差别就是 Cordis 宿主里同名两方法的差别：
   * 这里**追加**、`bindInstance` **替换**。同一 token 内 `id` 重复立刻抛错，与
   * `InversifyBackend.contribute()` / `InversifyUi.contribute()` 同一套判据 —— 无 Cordis 的夹具 / 预览写贡献点时
   * 不该有第二套语义。
   */
  contribute<T extends Contribution>(token: ResolvableToken<T>, value: T): () => void
  /**
   * 取一个服务：缺省必选（未绑定抛错），`{ optional: true }` 返回 `undefined`。
   * 多个绑定两种情况都抛歧义错 —— 与 `InversifyBridgeBase.get()` 同一条判据。
   */
  get<T>(token: ResolvableToken<T>): T
  get<T>(token: ResolvableToken<T>, options: { optional: true }): T | undefined
  get<T>(token: ResolvableToken<T>, options?: { optional: true }): T | undefined
  /** 取全部服务；没有绑定时返回空数组。 */
  getAll<T>(token: ResolvableToken<T>): T[]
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
 * di.bindInstance(HOST_I18N, { translate: (key) => key, locale: () => 'zh-CN', registerMessages: () => {} })
 * ```
 */
export function createHostContainer(): DiContainerHandle {
  const container = new Container()
  const release = installContainerResolver(container)
  const handle: DiContainerHandle = {
    container,
    bindInstance<T>(token: ResolvableToken<T>, value: T): () => void {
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
    get<T>(token: ResolvableToken<T>, options?: { optional: true }): T | undefined {
      return options?.optional
        ? container.get<T>(token as ServiceIdentifier<T>, { optional: true })
        : container.get<T>(token as ServiceIdentifier<T>)
    },
    getAll<T>(token: ResolvableToken<T>): T[] {
      return container.getAll<T>(token as ServiceIdentifier<T>, { optional: true })
    },
    dispose(): void {
      release()
      container.unbindAll()
      notifyResolverChange()
    }
  }
  return handle
}
