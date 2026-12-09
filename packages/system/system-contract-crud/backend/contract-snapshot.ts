/**
 * 契约**目录快照**：把 `loadContractCrudCatalog()` 的一次结果装进 DI 容器。
 *
 * ## 为什么是一个 Symbol token 加一个持有类
 *
 * `ApiController.routeApp` / `routeApps` 是**同步**求值的东西（`routeAppsOf()`
 * 在装配期一次取齐），而读契约 + 内省表结构是异步的。两头要接上，只能让
 * 「异步那一段」发生在一个**先于** Controller 构造的编译期插件里，把结果绑成一个
 * 现成的值 —— 那个值就是本文件的东西。
 *
 * 另一种做法（让 Controller 自己 `await`）要求 `routeApp` 变成 Promise，
 * 等于推翻「路由表在装配期就是确定的」这条前提：适配器的 404/405 判定、
 * OpenAPI 文档、匿名矩阵全部建立在它上面。
 *
 * ## 为什么要一个 `@Single` 持有类，而不是直接把 Map 绑进容器
 *
 * 两个原因，都在宿主侧踩过：
 *
 * 1. **`@inject(TOKEN)` 需要 token 有运行时值**，Symbol 满足；但直接绑一个
 *    `Map` 会让「谁改了它」无从追查 —— 持有类把它封成 `readonly` 字段。
 * 2. **`getAll()` 需要一个可枚举的类**。宿主装配时用
 *    `root.di.getAll(ContractCatalogHolder)` 判断「这个插件装了没有」，
 *    Map 不是类，做不了这件事。
 *
 * `catalog` 与 `descriptors` / `skipped` 一起装：后两者是**诊断**用的
 * （「为什么这个模块的端点 404」的答案就在 `skipped` 里），装进容器比只打日志好 ——
 * 运维能在运行期读到它，而日志会被轮转掉。
 */

import { optionalInject, Single, type Token } from '@zjarlin/cordis-ext/backend'
import type { ModelDescriptor } from '@zjarlin/grm-db/backend'
import type { ContractOperationSpec } from '@zjarlin/system-api/backend'
import type { ContractCrudCatalog, ContractFormCatalog } from './service/contract-catalog.ts'

/**
 * 目录快照在 DI 容器里的 token。
 *
 * `Symbol.for` 而不是 `Symbol()`：同一个进程里「谁先加载」不影响身份，而两次动态
 * `import` 会得到两个不同的 `Symbol()` —— 症状是「宿主绑了、Controller 解析不到」。
 */
export const CONTRACT_CATALOG = Symbol.for('zjarlin.system-contract-crud.catalog') as Token<ContractCatalogSnapshot>

/** 一次加载的完整结果（目录 + 描述符 + 被跳过的模型 + 自定义操作）。 */
export interface ContractCatalogSnapshot {
  readonly catalog: ContractCrudCatalog
  /** 全部 `MODEL:*` 契约的表单半边；与 CRUD 目录分开消费。 */
  readonly formCatalog: ContractFormCatalog
  readonly descriptors: readonly ModelDescriptor[]
  /** 加载结果附带的描述符清理器；手工构造的最小快照可以没有。 */
  readonly releaseDescriptors?: (() => void) | undefined
  readonly skipped: readonly { readonly modelCode: string; readonly reason: string }[]
  /**
   * 契约里声明的**自定义操作**（`CONTRACT:*` 的 `operations` +
   * `MODEL:*` 的 `customOperations`，只留 `transport === 'HTTP'` 的那些）。
   *
   * 与 `catalog` 分开而不是塞进 `ContractCrudSpec`：自定义操作不属于某张表的
   * 九条 CRUD，它们的基址是**每条操作自己的绝对路径**，与 18 个基址没有共同前缀。
   * 合成一个字段会让「这张表有哪些 CRUD」与「这条操作用哪个路径」两件事混在一起。
   *
   * 空表是正常状态：空库首启、或契约里一条自定义操作都没有。`ContractOperationController`
   * 据此一条路由都不注册（与 JVM 上端点不存在时同形）。
   */
  readonly operations: readonly ContractOperationSpec[]
}

/**
 * 目录的持有者。
 *
 * 唯一的生产构造点是宿主的 `HostContractCatalogCompiletimePlugin` —— 它 `await`
 * `loadContractCrudCatalog(grmDb)` 之后 `bindInstance(CONTRACT_CATALOG, snapshot)`。
 * 本类作为自身单例，可选注入**本容器**的该 token；桥接会等 token 绑定后再实例化，
 * 因此同一进程里的两个宿主各拿到自己的快照。
 *
 * 不用 `@Single(CONTRACT_CATALOG)`：那会把类本身也绑成 token 的实现，宿主随后
 * 替换 token 时会得到「类 token 一个实例、目录 token 另一个对象」。这里让类只做
 * 容器内单例。手工构造（用例、无容器路径）仍可省略参数，固定为构造时的当前值。
 */
@Single()
export class ContractCatalogHolder implements ContractCatalogSnapshot {
  private readonly bound: ContractCatalogSnapshot | undefined

  /**
   * 容器路径注入本宿主绑定的快照；手工构造省略参数时固定为当时的当前绑定。
   * 两者都只读一次，不会因为另一个宿主随后绑定而串目录。
   */
  constructor(
    @optionalInject(CONTRACT_CATALOG) bound?: ContractCatalogSnapshot,
  ) {
    // 手工构造发生在一次绑定之后时，把当前快照固定到实例；否则 A、B 两个 Holder
    // 都晚读模块级 `current`，B 启动后 A 仍会看到 B。
    this.bound = bound ?? current
  }

  get catalog(): ContractCrudCatalog {
    return required(this.bound).catalog
  }

  get formCatalog(): ContractFormCatalog {
    return required(this.bound).formCatalog
  }

  get descriptors(): readonly ModelDescriptor[] {
    return required(this.bound).descriptors
  }

  get skipped(): readonly { readonly modelCode: string; readonly reason: string }[] {
    return required(this.bound).skipped
  }

  get operations(): readonly ContractOperationSpec[] {
    return required(this.bound).operations
  }
}

/**
 * 「快照没被绑定」的显式失败。
 *
 * getter 是最后一层保护：构造期拿不到快照时仍保留带装配入口的错误；未绑定的
 * 容器会在桥接实例化前等 token 到位，不会把 `undefined` 永久冻进去。
 */
function required(bound?: ContractCatalogSnapshot): ContractCatalogSnapshot {
  const holder = bound ?? current
  if (holder === undefined) {
    throw new Error(
      'system-contract-crud: 契约目录快照没有被绑定。'
      + '宿主必须在装配期先跑 loadContractCrudCatalog() 并 di.bindInstance(CONTRACT_CATALOG, …) —— '
      + '见 backend-ts/src/app/host/plugins.ts 的 HostContractCatalogCompiletimePlugin。',
    )
  }
  return holder
}

/**
 * 容器绑定的那个对象。
 *
 * 容器路径由构造函数注入 {@link CONTRACT_CATALOG}，不经过这里。这个模块级栈只
 * 服务手工构造的 Holder 与不走容器的用例；每个 Holder 在构造时固定当时的值。
 */
let current: ContractCatalogSnapshot | undefined

/**
 * 绑定快照（宿主插件调用；用例也可以直接调它来省一次真库内省）。
 *
 * 返回一个「解绑」函数：卸载插件时把模块级缓存也清掉 —— 否则重新加载契约之后
 * 旧的一批规格还活着，而症状是「端点还是老的表名」。
 */
export function bindContractCatalog(snapshot: ContractCatalogSnapshot): () => void {
  const binding = { snapshot }
  bindings.push(binding)
  current = snapshot
  let released = false
  return () => {
    if (released) return
    released = true
    const index = bindings.lastIndexOf(binding)
    if (index >= 0) bindings.splice(index, 1)
    current = bindings.at(-1)?.snapshot
    snapshot.releaseDescriptors?.()
  }
}

/**
 * 同进程内所有仍然存活的目录绑定。
 *
 * 不能只留一个 `current`：宿主 A 绑定后宿主 B 再绑定，A 的 disposer 一运行就会把
 * B 也清掉；反过来按 `current === snapshot` 守卫又会让 A 永远恢复不回来。绑定栈用
 * 身份删除，最后一项是读取入口，因此任意卸载顺序都只会移除自己那一份。
 */
const bindings: Array<{ readonly snapshot: ContractCatalogSnapshot }> = []
