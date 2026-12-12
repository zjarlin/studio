/**
 * 进程级的 DI 视图：`di.get(token)` / `di.get(token, { optional: true })` / `di.getAll(token)`。
 *
 * ## 为什么叫 `di`
 *
 * 因为这就是 Cordis 上的 `ctx.di`，只是换了个「拿到它的方式」。方法名、签名、判据全部逐字相同：
 *
 * ```ts
 * ctx.di.get(T)                        di.get(T)
 * ctx.di.get(T, { optional: true })    di.get(T, { optional: true })
 * ctx.di.getAll(T)                     di.getAll(T)
 * ```
 *
 * 三个读方法的签名不是手抄的，是 `Pick<DiContainerHandle, 'get' | 'getAll'>` —— 容器句柄改签名，
 * 这边编译不过。所以调用点可以在 `ctx.di` / 一个 `createHostContainer()` 句柄 / 这个视图之间
 * **机械搬运**，不需要换一套方法名。
 *
 * 全仓的规矩是「同一个读动作只有一个名字」（`get` / `getAll`，可选读用 `{ optional: true }`，
 * `use*` 只留给 Vue 组合式函数）。它曾经叫 `koin`、可选读叫 `getOrNull` —— 那是给同一件事起了
 * 第二个名字，还带进来一套 Koin 的心智模型。现在名字与 `ctx.di` 重合，学习成本为零。
 *
 * ## 什么时候用它，什么时候用 `ctx.di`
 *
 * | 场景 | 用什么 |
 * | --- | --- |
 * | 插件 `apply()` 里、要写绑定 | `ctx.di`（`bindInstance` / `contribute` / `bindClass`） |
 * | Vue 组件（有 `useResolverScope` / `bindScopedService` 作用域） | `useService` / `useAll` |
 * | 模块顶层 / 独立 worker / 端口模块 / 预览夹具，只要读 | **`di`** |
 *
 * `ctx.di` 的读取许可来自 Fiber（静态 `inject: ['di']`），而端口模块、`shared/` 里的模型函数、
 * 独立 worker 根本没有 Fiber —— 它们读的是**进程级**解析器（`activeResolver`：最后安装的那个宿主）。
 * 单宿主进程里两者指向同一个容器、拿到同一个实例（有用例守着）；同一进程并存两个宿主时
 * （测试夹具、截图预览），`di` 跟最后安装的那个，与端口模块 live binding 同一条判据。
 *
 * ## 它不是什么
 *
 * - **不是写入口**：`bindInstance` / `contribute` / `bindClass` 只住在 `ctx.di` 与
 *   `DiContainerHandle` 上。写绑定必须挂在某条 Fiber（或某个可 `dispose()` 的句柄）上，
 *   否则卸载不会摘、热插拔会留下悬空绑定 —— 门面一旦能写，就是生命周期之外的第二张注册表。
 * - **不是 `new Container()`**：不持有容器，也不建 Cordis 树。
 * - **不是快照**：常量对象，但每次调用现解析；宿主换代或卸载后立刻指向新解析器（或空态）。
 *   比「模块顶层取一次服务存起来」正确 —— 后者在插件卸载后指向旧对象。
 */
import { activeResolver, getServiceOptional, hasActiveResolver, resolveRequiredService, type ResolvableToken } from '../backend/resolver.ts'
import type { DiContainerHandle } from '../backend/container.ts'

/**
 * `ctx.di` 的只读半边，外加一个 `installed`。
 *
 * `get` / `getAll` 用 `Pick` 从 `DiContainerHandle` 派生而不是手写：容器句柄上那三个重载
 * （必选 / `{ optional: true }`）就是契约原文，复制一份迟早漂移。
 */
export type DiView = Pick<DiContainerHandle, 'get' | 'getAll'> & {
  /**
   * 是否有宿主安装过解析器。
   *
   * `ctx.di` 用「能不能 inject 到 `'di'`」表达同一件事；这里是常量对象，没有「拿不到」这个状态，
   * 于是用一个布尔回答「现在有没有人在答话」。没有时 `get` 抛错、
   * `get(token, { optional: true })` 返回 `undefined`、`getAll` 返回空数组。
   */
  readonly installed: boolean
}

function getService<T>(token: ResolvableToken<T>): T
function getService<T>(token: ResolvableToken<T>, options: { optional: true }): T | undefined
function getService<T>(token: ResolvableToken<T>, options?: { optional: true }): T | undefined {
  return options?.optional ? getServiceOptional<T>(token) : resolveRequiredService<T>(token)
}

export const di: DiView = {
  get: getService,
  getAll: <T>(token: ResolvableToken<T>): T[] => activeResolver().getAll<T>(token),
  get installed() {
    return hasActiveResolver()
  }
}
