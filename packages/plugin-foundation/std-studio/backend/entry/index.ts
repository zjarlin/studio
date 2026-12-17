/**
 * outer / inner 双 Fiber 的**插件条目**。
 *
 * ## 借的是什么
 *
 * Cordis loader 的 `config/entry.ts` 把「一条条目」拆成两层 Fiber：
 *
 * - **outer** 只持有 `inject`（依赖声明）与「装载动作」；它自己不做业务；
 * - **inner** 是真正的插件，由 outer 在装载动作里 `ctx.plugin(...)` 出来。
 *
 * 好处不是省代码，而是一条**实测出来的生命周期事实**：outer 里 `yield` 出来的
 * disposer 一定在下一轮装载**之前**跑完。于是「同一时刻只有一个 inner」是结构保证的，
 * 不需要在业务里记「上一代是否还在跑」。
 *
 * ## 实测口径（bun 1.4.2 + cordis 4.1.0，探针 `/tmp/probe-fiber/p5.ts`…`p12.ts`）
 *
 * | 情形 | 结果 |
 * | --- | --- |
 * | outer 依赖未满足 | outer `PENDING`，装载动作一次都没跑 |
 * | 依赖出现 | 装载动作跑一次，inner 起来 |
 * | 依赖消失 | outer 先 `UNLOADING`，yield 的 disposer 跑完，再卸载 inner |
 * | 依赖回来 | 装载动作再跑一次，inner 重建 |
 * | inner 的 `apply` 抛错且 outer **await** 它 | outer `FAILED` 并**永久**钉死：此后依赖怎么变都不再重建 |
 * | inner 的 `apply` 抛错但 outer **不 await** | outer 保持 `ACTIVE`，inner `FAILED`；依赖消失再回来时 inner 重建 |
 * | 装载动作**执行期间**依赖消失 | outer 直接 `PENDING`，inner 一次都没创建 |
 *
 * 最后两行是这个文件**唯一**的设计约束：**永远不要 await inner**。
 * 「await 更严谨」的直觉在这里是错的 —— 它把一次可恢复的启动失败变成永久坏死，
 * 而症状是「插件市场里那条目一直红着，点重装没反应」，与依赖、网络都无关。
 *
 * ## 与 loader 的三处刻意不同
 *
 * 1. **不 await inner**（理由见上）。
 * 2. **不 await 装载动作的失败向外冒泡之后就结束**：这里会记下错误并允许
 *    {@link PluginEntry.retry}，因为运行期插件的第一大失败原因是「远端 chunk 没拉到」，
 *    而那种失败在 loader 的语义里等于「这条目坏了」。
 * 3. **不处理配置文件语义**（插值、`disabled` 表达式、拦截器补丁）：我们没有配置文件，
 *    这些只会变成没有调用方的死路径。
 */
import type { Context, Fiber, Plugin } from "@deepseek-ai/cordis"

// 从模块文件直接取，**不**经过 `shared/index.ts` 那个 barrel：barrel 会反过来重导出
// 本文件，形成一个初始化期的环（`createPluginEntry` 在环里读到 `undefined`）。
import {
  applyVolatile,
  configDiff,
  type ConfigDiff,
  type VolatilePaths,
} from "../reload/diff.ts"

/**
 * 条目对外状态。
 *
 * 与 `FiberState` 是两套词：`FiberState` 描述**一个** fiber，这里描述「这条插件
 * 现在对用户是什么样」—— 依赖没满足、装载动作在跑、inner 已挂上，都要能分开说。
 */
export type PluginEntryPhase =
  | "pending"
  | "loading"
  | "active"
  | "failed"
  | "unloading"
  | "disposed"

export interface PluginEntryOptions {
  readonly scope?: (ctx:Context) => Context
  /** 稳定标识，只用于日志与错误消息。 */
  readonly id: string
  /**
   * 依赖门。声明在这里而不是 inner 上：依赖不满足时**连装载动作都不跑**，
   * 于是「拉远端 chunk」这种有代价的动作不会为了一条注定要等的条目先做一遍。
   *
   * 写 Cordis 的 `inject` 形状（服务名数组）。**不要**把 inner 自己的依赖也挪上来：
   * inner 有独立依赖时它自己就是 `PENDING`，条目会如实显示 `pending`。
   */
  readonly inject?: readonly string[]
  /**
   * 装载动作：返回真正要挂的插件。
   *
   * 允许 async（远端 chunk、授权校验都在这一步）。抛错视为**本代装载失败**，
   * 可通过 {@link PluginEntry.retry} 重来；条目不会被钉死。
   */
  readonly load: () => Plugin | Promise<Plugin>
  /** 传给 inner 的配置；`updateConfig` 之后是**最新**的那份。 */
  readonly config?: unknown
  /** 只有这些路径上的改动允许就地生效（见 `shared/reload/diff.ts`）。 */
  readonly volatilePaths?: VolatilePaths
  /** 状态、错误或配置发生变化时通知；回调抛错不会打断生命周期。 */
  readonly onChange?: (entry: PluginEntry) => void
}

export interface PluginEntryUpdateResult {
  /**
   * - `noop`：没有实质变化；
   * - `volatile`：只在 volatile 路径上变了，已就地写入，插件**没有**重挂；
   * - `remount`：普通字段变了，inner 已按新配置重建。
   */
  readonly mode: "noop" | "volatile" | "remount"
  readonly diff: ConfigDiff
}

export interface PluginEntry {
  readonly id: string
  /** 当前状态。读取无副作用，可以在渲染期调用。 */
  readonly phase: PluginEntryPhase
  /** 最近一次失败的原因；成功装载后清空。 */
  readonly error: unknown
  /** 本条目的 outer Fiber（依赖门 + 装载动作）。 */
  readonly outerFiber: Fiber | undefined
  /** 当前这一代的 inner Fiber（真正的插件）。未装载 / 已卸载时为 `undefined`。 */
  readonly innerFiber: Fiber | undefined
  /** 当前生效的原始配置（可能是被 volatile 就地改过的那一份）。 */
  readonly config: unknown
  /**
   * 等「本代装载有结论」：`active` / `failed` / `pending` / `disposed` 之一。
   *
   * **不会**因为 `loading` / `unloading` 这种过渡态返回。这是市场 `install()` 需要的语义：
   * 双击安装按钮时第二次调用要能等到第一次的结论，而不是立刻拿到一个「加载中」。
   *
   * 三条边界，都由实测与设计决定：
   * - 依赖未满足的条目**立刻**得到 `pending`（等一个永远不会来的依赖等于让 UI 转圈）；
   * - 装载失败得到 `failed` 而**不** reject —— 失败原因在 {@link PluginEntry.error}，
   *   调用方要展示它；用 reject 会逼调用方把「失败」和「我们自己的 bug」写进同一个 catch；
   * - 正在 `retry()` / `updateConfig()` 重挂的那一代会先看到 `pending`（`outer` 已置空），
   *   于是这一代不会等到任何东西。重挂是调用方发起的，它自己有 Promise 可等。
   */
  whenReady(): Promise<PluginEntryPhase>
  /** 卸载整条：先落 outer 的 disposer，再卸 inner。幂等。 */
  dispose(): Promise<void>
  /** 丢弃当前这一代并重新装载（用于「上次装载失败」与「手动重试」）。 */
  retry(): Promise<void>
  /** 按新配置更新；返回这次是就地生效还是重挂。 */
  updateConfig(next: unknown): Promise<PluginEntryUpdateResult>
}

/**
 * Cordis 4.1 `FiberState` 的**数值**映射。
 *
 * 不用 `import { FiberState }`：它是 `declare const enum`，而本包的 `verbatimModuleSyntax`
 * 打开时不可访问（TS2748）。Cordis 把这六个数值当作稳定的 wire 契约
 * （`plugin-market` 的 `CORDIS_FIBER_STATE` 也按同一份数字写），
 * 4.1 与 4.2-alpha 实测数值一致；真变的那天这里会在 `PluginEntryPhase`
 * 上表现为「状态名对不上」，用例能直接抓到。
 */
const FIBER_PHASE: readonly PluginEntryPhase[] = [
  "pending", // 0 PENDING
  "loading", // 1 LOADING
  "active", // 2 ACTIVE
  "failed", // 3 FAILED
  "disposed", // 4 DISPOSED
  "unloading", // 5 UNLOADING
]

function fiberPhase(state: number): PluginEntryPhase {
  return FIBER_PHASE[state] ?? "pending"
}

function isLive(fiber: Fiber | undefined): fiber is Fiber {
  return fiber !== undefined && fiber.uid !== null
}

/**
 * 事件里的 fiber 是不是我们持有的那条。
 *
 * **不能**写 `fiber === outer`：`ctx.plugin()` 返回的不是 Fiber 本身，而是
 * `Object.create(fiber)` 造出来的包装对象（只有 `then` 是自有属性，其余全部走原型链；
 * 见 cordis 4.1 `registry.ts` 的 `plugin()`）。而 `internal/status` 发出的是原型上的
 * **真 fiber**。身份比较于是恒为 `false` —— 症状不是报错，而是**状态迁移一次都不通知**：
 * 依赖消失后条目停在 `active`、插件已经卸载但卡片还写着「运行中」，只有手动调用某个
 * 动作才会刷新。这一条是实测出来的（`bun -e` 打印 `fiber === outer` 得 false，
 * `Object.getPrototypeOf(outer) === fiber` 得 true）。
 *
 * 两种形状都认：真 fiber（Cordis 将来若改成直接返回）走 `===`，包装对象走原型链。
 */
function sameFiber(reference: Fiber | undefined, fiber: Fiber): boolean {
  if (reference === undefined) return false
  if (reference === fiber) return true
  return Object.getPrototypeOf(reference) === fiber
}

/**
 * 在 `ctx` 下创建一条插件条目。
 *
 * 同步返回：`ctx.plugin(outer)` 本身是同步的，装载动作按依赖是否满足自行开始。
 * 想等它装上就观察 `phase` / `onChange`，**不要** await 本函数的返回值 ——
 * 它没有 thenable，也不会替你等（等一个「依赖还没出现的条目」等于死等）。
 */
export function createPluginEntry(ctx: Context, options: PluginEntryOptions): PluginEntry {
  let config = options.config
  let outer: Fiber | undefined
  let inner: Fiber | undefined
  let loadError: unknown
  let innerError: unknown
  let disposed = false
  /** 本代的作废标记：装载动作执行期间依赖消失时置位，避免在卸载中的 ctx 上建 inner。 */
  let generation = 0
  /** `whenReady()` 的等待者；拿到结论时在 {@link notify} 里一次性清空。 */
  const waiters = new Set<() => void>()

  const entry: PluginEntry = {
    id: options.id,
    get phase() {
      return phaseOf()
    },
    get error() {
      return loadError ?? innerError
    },
    get outerFiber() {
      return outer
    },
    get innerFiber() {
      return inner
    },
    get config() {
      return config
    },
    whenReady,
    dispose,
    retry,
    updateConfig,
  }

  /**
   * 「本代已经有结论」的三种状态。
   *
   * `pending` **不**在这里：条目刚建出来的那一瞬间 outer 也是 `PENDING`，而那一刻
   * 「依赖不满足」与「马上就要启动」看起来一模一样。把 `pending` 当结论，会让依赖
   * 全都满足的条目 `whenReady()` 立刻返回 `pending`（实测症状）；把它当过渡态，
   * 又会让等一个永远不会来的依赖的调用方永远挂着。所以它由定时器**单独**判定，
   * 见 {@link whenReady}。
   */
  function isSettled(phase: PluginEntryPhase): boolean {
    return phase === "active" || phase === "failed" || phase === "disposed"
  }

  function notify(): void {
    try {
      options.onChange?.(entry)
    } catch {
      // 观察者的 bug 不该让插件停在半路。
    }
    if (waiters.size === 0) return
    if (!isSettled(phaseOf())) return
    for (const waiter of [...waiters]) waiter()
  }

  function whenReady(): Promise<PluginEntryPhase> {
    if (isSettled(phaseOf())) return Promise.resolve(phaseOf())
    return new Promise<PluginEntryPhase>((resolve) => {
      let resolved = false
      /** 已经连续看到几次 `pending`（见下面「两次」的判据）。 */
      let pendingTicks = 0
      let timer: ReturnType<typeof setTimeout> | undefined

      const settle = (): void => {
        if (resolved) return
        const phase = phaseOf()
        if (isSettled(phase)) {
          resolved = true
          if (timer !== undefined) clearTimeout(timer)
          waiters.delete(settle)
          resolve(phase)
          return
        }
        if (phase === "pending") {
          // 第一次 `pending` 不判：那可能只是「刚用 `ctx.plugin()` 建出来，启动还没轮到」
          // （依赖全满足的条目在这一刻和「依赖没满足」长得一模一样，实测症状是
          // `whenReady()` 对着一个马上要 active 的条目返回 `pending`）。
          // 第二次仍是 `pending` 才是真的在等依赖 —— 那时继续等只是在让 UI 转圈。
          pendingTicks += 1
          if (pendingTicks >= 2) {
            resolved = true
            waiters.delete(settle)
            resolve("pending")
            return
          }
        }
        // `loading` / `unloading` 是过渡态，不设上限：远端 chunk 可能真的很慢，
        // 而这个 Promise 的调用方（市场的 `install()`）本来就应该等它。
        timer = setTimeout(settle, 0)
      }

      waiters.add(settle)
      // 先让微任务跑完（`ctx.plugin()` 的启动排在这里），再判。
      timer = setTimeout(settle, 0)
    })
  }

  function phaseOf(): PluginEntryPhase {
    if (disposed) return "disposed"
    if (outer === undefined) return "pending"
    const outerPhase = fiberPhase(outer.state)
    // outer 自己失败 = 装载动作失败（依赖门不会 FAILED）。
    if (outerPhase === "failed") return "failed"
    if (outerPhase === "disposed") return "disposed"
    if (outerPhase === "unloading") return "unloading"
    if (outerPhase === "pending") return "pending"
    // outer 已 ACTIVE/LOADING：用户关心的是 inner。
    if (loadError !== undefined) return "failed"
    if (!isLive(inner)) return "loading"
    const innerPhase = fiberPhase(inner.state)
    if (innerPhase === "loading") return "loading"
    if (innerPhase === "failed") return "failed"
    if (innerPhase === "active") return "active"
    if (innerPhase === "unloading") return "unloading"
    if (innerPhase === "disposed") return "failed"
    return "pending"
  }

  /**
   * `internal/status` 会把本条目的 outer / inner 的每次状态迁移都送过来。
   * 订阅它而不是轮询：Cordis 的 fiber 状态只在事件里有准确时机，
   * 「装完读一次」在读的那一刻可能还停在 LOADING。
   */
  const offStatus = ctx.on("internal/status", (fiber: Fiber) => {
    if (!sameFiber(outer, fiber) && !sameFiber(inner, fiber)) return
    notify()
  })

  const outerPlugin: Plugin = {
    name: `plugin-entry/${options.id}`,
    ...(options.inject === undefined || options.inject.length === 0
      ? {}
      : { inject: [...options.inject] }),
    async *apply(outerCtx: Context) {
      const myGeneration = ++generation
      // 新一代开始 = 上一代的错误结论作废。不清这两行，`phaseOf()` 里
      // `loadError !== undefined` 会一直命中，条目永远显示 `failed` ——
      // 用例「依赖重来后 inner 重建」就是这么挂的：插件其实已经起来了，状态还红着。
      loadError = undefined
      innerError = undefined
      // 先登记 disposer 再装载：依赖在装载动作**执行期间**消失时，Cordis 走
      // UNLOADING 并执行它 —— inner 归属本代，下一代会重建。
      yield () => {
        if (myGeneration === generation) inner = undefined
      }
      let plugin: Plugin
      try {
        plugin = await options.load()
      } catch (error) {
        loadError = error
        notify()
        // **不要往外抛**。抛出去 outer 会进入 FAILED，而 FAILED 的 fiber 在依赖变化时
        // **不会**重新激活（实测：此后依赖怎么变都停在 3）。
        // 这里正常返回，让 outer 保持 ACTIVE 而 inner 缺席 —— 对外由 `phase` 呈现
        // `failed`（见 `phaseOf`），依赖回来或调用 `retry()` 都能重新装载。
        return
      }
      // 装载期间依赖消失 / 已被卸载：不要在这个 ctx 上建 inner（那样它永远停在 LOADING）。
      if (myGeneration !== generation || outerCtx.fiber.uid === null) return
      const scoped = options.scope?.(outerCtx) ?? outerCtx
      const fiber = scoped.plugin(plugin, config)
      inner = fiber
      // **不 await**（文件头的实测表最后两行）。
      void Promise.resolve(fiber).then(
        () => {
          if (myGeneration !== generation) return
          loadError = undefined
          innerError = undefined
          notify()
        },
        (error: unknown) => {
          if (myGeneration !== generation) return
          innerError = error
          notify()
        },
      )
      notify()
    },
  }

  async function dispose(): Promise<void> {
    if (disposed) return
    disposed = true
    generation += 1
    const fiber = outer
    outer = undefined
    inner = undefined
    notify()
    offStatus()
    if (fiber !== undefined) await fiber.dispose()
    notify()
  }

  async function retry(): Promise<void> {
    if (disposed) throw new Error(`插件条目已卸载，不能重试：${options.id}`)
    const previous = outer
    generation += 1
    outer = undefined
    inner = undefined
    loadError = undefined
    innerError = undefined
    notify()
    if (previous !== undefined) await previous.dispose()
    if (disposed) return
    outer = ctx.plugin(outerPlugin, config)
    notify()
    // 让「同一 tick 里立刻读 phase」的调用方至少看到终态：
    // 外层 await 对 PENDING 是立即返回（实测 0ms），不会卡住。
    await Promise.resolve(outer).catch(() => undefined)
    notify()
  }

  async function updateConfig(next: unknown): Promise<PluginEntryUpdateResult> {
    const diff = configDiff(config, next, options.volatilePaths)
    if (diff.ordinary.length === 0) {
      if (diff.volatile.length === 0) return { mode: "noop", diff }
      // 就地写入。注意顺序：先写我们持有的那份，再写进 inner 的
      // `effectiveConfig`（插件启动时拿到的**就是**这个对象，字段读取才看得到新值）。
      const previous = config
      config = next
      applyVolatile(previous, next, options.volatilePaths)
      if (isLive(inner)) {
        applyVolatile(inner.effectiveConfig, next, options.volatilePaths)
        // `rawConfig` 只改「下一次激活读什么」，不触发重启（实测：setter 只递增版本号）。
        inner.rawConfig = next
      }
      notify()
      return { mode: "volatile", diff }
    }
    config = next
    return { mode: "remount", diff: await remount(diff) }
  }

  async function remount(diff: ConfigDiff): Promise<ConfigDiff> {
    const previous = outer
    generation += 1
    outer = undefined
    inner = undefined
    loadError = undefined
    innerError = undefined
    notify()
    if (previous !== undefined) await previous.dispose()
    if (!disposed) {
      outer = ctx.plugin(outerPlugin, config)
      notify()
      await Promise.resolve(outer).catch(() => undefined)
      notify()
    }
    return diff
  }

  outer = ctx.plugin(outerPlugin, config)
  notify()
  // outer 的启动失败（装载动作抛错）也要落到 `error` 上，而不是交给
  // 「没人 await 的 Promise」变成未处理拒绝。
  void Promise.resolve(outer).then(
    () => {
      if (outer !== undefined) notify()
    },
    (error: unknown) => {
      loadError = error
      notify()
    },
  )
  return entry
}
