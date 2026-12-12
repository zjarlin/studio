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

import { Single } from '@zjarlin/cordis-ext/backend'
import type { ModelDescriptor } from '@zjarlin/tgm-ext/backend'
import type { ContractOperationSpec } from '@zjarlin/system-api/backend'
import type { ContractCrudCatalog, ContractFormCatalog } from './service/contract-catalog.ts'

/**
 * 目录快照在 DI 容器里的 token。
 *
 * `Symbol.for` 而不是 `Symbol()`：同一个进程里「谁先加载」不影响身份，而两次动态
 * `import` 会得到两个不同的 `Symbol()` —— 症状是「宿主绑了、Controller 解析不到」。
 */
export const CONTRACT_CATALOG: unique symbol = Symbol.for('zjarlin.system-contract-crud.catalog')

/** 一次加载的完整结果（目录 + 描述符 + 被跳过的模型 + 自定义操作）。 */
export interface ContractCatalogSnapshot {
  readonly catalog: ContractCrudCatalog
  /** 全部 `MODEL:*` 契约的表单半边；与 CRUD 目录分开消费。 */
  readonly formCatalog: ContractFormCatalog
  readonly descriptors: readonly ModelDescriptor[]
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
 * 唯一的构造点是本包的 `ContractCatalogCompiletimePlugin` —— 它 `await`
 * `loadContractCrudCatalog(grmDb)` 之后 `bindInstance(CONTRACT_CATALOG, snapshot)`，
 * 再由本类的 `@Single(CONTRACT_CATALOG)` 把同一个对象交出去。
 *
 * `@Single(TOKEN)` 的语义是「这个类就是那个 token 的实现」，于是
 * `@inject(CONTRACT_CATALOG)` 与 `@inject(ContractCatalogHolder)` 拿到的是**同一个实例**
 * （`cordis-ext` 的 `decoratedProviderModule()` 把实现绑到 token 上）。
 */
@Single(CONTRACT_CATALOG)
export class ContractCatalogHolder implements ContractCatalogSnapshot {
  constructor() {
    // 构造期不做事：真正的值由宿主 `bindInstance` 装进来。这一行是为了让
    // 「忘了绑定」的错误发生在**读**的时候（`catalog.size` 抛），
    // 而不是构造期 —— 构造期抛会让整个 `getAll()` 打死，其余 Controller 一起消失。
  }

  get catalog(): ContractCrudCatalog {
    return required().catalog
  }

  get formCatalog(): ContractFormCatalog {
    return required().formCatalog
  }

  get descriptors(): readonly ModelDescriptor[] {
    return required().descriptors
  }

  get skipped(): readonly { readonly modelCode: string; readonly reason: string }[] {
    return required().skipped
  }

  get operations(): readonly ContractOperationSpec[] {
    return required().operations
  }
}

/**
 * 「快照没被绑定」的显式失败。
 *
 * 惰性读（getter）而不是构造期校验：`cordis-ext` 会在**端口绑上之前** eager
 * 实例化 `@Single` 的类，构造期读 `CONTRACT_CATALOG` 会拿到 `undefined` 并永久
 * 固化成空目录 —— 症状是「所有端点 404、日志干净」，而这个形态在本仓
 * `DatabaseSettingsController` 上已经踩过一次（见 `ApiController.routeApp` 的注释）。
 */
function required(): ContractCatalogSnapshot {
  const holder = current
  if (holder === undefined) {
    throw new Error(
      'system-contract-crud: 契约目录快照没有被绑定。'
      + '宿主必须在装配期先跑 loadContractCrudCatalog() 并 di.bindInstance(CONTRACT_CATALOG, …) —— '
      + '见 system-contract-crud/backend/host-plugin.ts 的 ContractCatalogCompiletimePlugin。',
    )
  }
  return holder
}

/**
 * 容器绑定的那个对象。
 *
 * ## 为什么用模块级变量而不是「注入自己」
 *
 * 应该是「注入自己」—— 但 `@Single(TOKEN)` 的类在 `cordis-ext` 里会被**两个**
 * token 解析（类本身与 `CONTRACT_CATALOG`），而 `bindInstance(CONTRACT_CATALOG, x)`
 * 是**替换**语义（它先解绑同名 token）。两者叠在一起时，「类」那个 token 会指向
 * 一个新构造的实例、而 `CONTRACT_CATALOG` 指向绑进来的快照 —— 两个不同对象。
 *
 * 让 getter 直接读 `bound` 就绕开了这个歧义：无论容器怎么解析，读到的都是宿主
 * 装进来的那份。`bindContractCatalog()` 是唯一的写入口，它同时完成
 * 「容器绑定」与「模块级缓存」两件事，所以两者不可能分叉。
 */
let current: ContractCatalogSnapshot | undefined

/**
 * 绑定快照（宿主插件调用；用例也可以直接调它来省一次真库内省）。
 *
 * 返回一个「解绑」函数：卸载插件时把模块级缓存也清掉 —— 否则重新加载契约之后
 * 旧的一批规格还活着，而症状是「端点还是老的表名」。
 */
export function bindContractCatalog(snapshot: ContractCatalogSnapshot): () => void {
  current = snapshot
  return () => {
    if (current === snapshot) current = undefined
  }
}
