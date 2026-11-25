/**
 * 浏览器侧的 `async_hooks` 替身：**只实现 `AsyncLocalStorage`**。
 *
 * ## 为什么需要它
 *
 * `@ts-grm/sql@0.0.13` 在模块顶层有两行
 *
 * ```js
 * import { AsyncLocalStorage } from "node:async_hooks";
 * import { AsyncLocalStorage as AsyncLocalStorage$1 } from "async_hooks";
 * ```
 *
 * （`dist/index.mjs:3-4`），并用实例承载**事务上下文**（`transactionStorage`，
 * 见 `dist/index.mjs:5014`）与**查询用途**（`explicitPurposeStorage`，`:2959`）。
 * 浏览器里没有这个模块，于是任何要在浏览器里跑的 sql.js 方言图都带不进它
 * （历史形态是「把后端打进页面」，现已在宿主侧拆除；这个 shim 仍被留在包内，
 * 因为它是 sql.js 方言与 `@ts-grm/sql` 之间唯一的方言无关替身，替换成本极低）。
 * 实测（`okm252`，`bun build --target=browser`）：
 *
 * ```
 * error: Browser build cannot import Node.js builtin: "async_hooks"
 *     at @ts-grm/sql/dist/index.mjs:4:58
 * ```
 *
 * ## 为什么是 shim 而不是「别用 sql.js」
 *
 * 事务上下文在**任一**方言上都是同一条需求：sql.js 的 `begin/commit/rollback`
 * 也必须知道「当前这条语句属于哪个事务」。上游把它做成进程级单例，本仓换不掉
 * （`newSqlClient` 只接受 driver 与 options），所以只能在模块解析层替换实现。
 *
 * ## 语义边界（实测，不是推断）
 *
 * 真正的 `AsyncLocalStorage` 依赖引擎的续体追踪：`run(store, fn)` 会为 `fn` 派生的
 * **每一个异步续体**保留 `store`。纯 JS 拿不到续体身份，所以这里的实现是
 * 「**最内层尚未结束的 run**」语义：栈里最后一个 `run` 的 store 即当前 store，
 * 该 `run` 结束时按**引用**摘掉自己那一帧。
 *
 * 单事务、顺序事务、以及 `await` 链内部的读写**全部正确**（这些是 sql.js 浏览器
 * 形态的真实用法：一次只跑一个事务）。**并发事务会串**：
 *
 * ```
 * // 探针：三个 run 交错 await，各自的 getStore() 取到的是最内层那一帧
 * A0=A B0=B C0=C A1=C B1=C A2=C C1=C B2=C C2=C    <- shim（A 中途变成 C）
 * A0=A B0=B C0=C A1=A B1=B A2=A C1=C B2=B C2=C    <- 原生（A 全程是 A）
 * ```
 *
 * 也就是说：**浏览器形态不要并发开事务**。本仓的写路径都在
 * `db.transaction(fn)` 里、由单个请求驱动，页面侧没有并发事务的调用点；
 * 服务端形态不受影响（那里解析到的是真的 `async_hooks`）。
 * 这条边界比「静默拿错事务」好得多的地方在于：`getStore()` **永远不为
 * `undefined`**（在某个 run 内），所以取到的是「另一条并发事务」而不是
 * 「没有事务」——后者会让写落到自动提交上，前者只是串行化。
 *
 * 另一条实测结论：单槽实现（`this.store = store` 再恢复）**连顺序 await 都保不住**，
 * 因为内层 run 结束后会把外层已经推进的 store 覆盖回去：
 *
 * ```
 * sA sB mA=<B> mB=undefined     <- 单槽：A 的中间步骤读到 B，B 的中间步骤读到 undefined
 * ```
 *
 * 所以这里必须是**栈 + 按引用摘帧**，不能退化成单槽恢复。
 */

/** `run` 的一帧。用对象身份而不是 store 值来摘除：同一个 store 可能被两层 run 复用。 */
interface Frame<T> {
  readonly store: T
}

/**
 * `AsyncLocalStorage` 的浏览器替身。
 *
 * 只暴露上游用到的四个成员（`getStore` / `run` / `enterWith` / `disable`）：
 * `bind` / `snapshot` / `exit` / `static bind` 一个都没用到，加了只会让「实现完整了吗」
 * 变成猜——漏一个真用到的成员时，症状是 `undefined is not a function`，而那正是
 * 上一版 `platform-db` 在浏览器里踩过的形状。
 */
export class AsyncLocalStorage<T = unknown> {
  /**
   * 帧栈。**不用 `#private`**：本文件要被 Vite / bun 两套编译器处理，
   * 而 `#private` 在降级目标上是 WeakMap 模拟，会让「帧对象身份」这条判据
   * 依赖一个额外实现细节。普通字段 + 约定「只用下面四个方法改它」更稳。
   */
  private frames: Frame<T>[] = []

  getStore(): T | undefined {
    const frame = this.frames[this.frames.length - 1]
    return frame === undefined ? undefined : frame.store
  }

  // 签名与 Node 原生一致（`run<R, TArgs extends unknown[]>(store, callback, ...args)`）：
  // 收紧成 `(...args: unknown[])` 会让「把 shim 与原生放进同一个变量」的用例报
  // TS2349（两个函数类型不兼容），而那正是验收 shim 的方式 —— 它必须能与原生互换。
  run<R, TArgs extends unknown[]>(store: T, fn: (...args: TArgs) => R, ...args: TArgs): R {
    const frame: Frame<T> = { store }
    this.frames.push(frame)
    // 摘帧按**引用**定位，不 pop：并发场景下内层 run 可能已经结束，
    // 栈顶早已不是自己（探针里 A 结束早于 C 就是这一形态）。pop 会摘错别人的帧。
    const pop = (): void => {
      const index = this.frames.indexOf(frame)
      if (index >= 0) this.frames.splice(index, 1)
    }
    let out: R
    try {
      out = fn(...args)
    } catch (error) {
      pop()
      throw error
    }
    // thenable 判定与上游一致：`fn` 返回 Promise 时必须等它落定再摘帧，
    // 否则 `await` 之后的语句会读到外层（或空）的 store。
    if (out !== null && typeof out === 'object' && typeof (out as { then?: unknown }).then === 'function') {
      return (out as unknown as Promise<unknown>).then(
        (value) => {
          pop()
          return value as R
        },
        (error: unknown) => {
          pop()
          throw error
        },
      ) as unknown as R
    }
    pop()
    return out
  }

  enterWith(store: T): void {
    this.frames.push({ store })
  }

  disable(): void {
    this.frames.length = 0
  }
}

/** `async_hooks` 的默认导出形状：上游只 `import { AsyncLocalStorage }`，但留着更接近原模块。 */
export default { AsyncLocalStorage }
