/**
 * 切面注册表：进程级的「有哪些切面、按什么顺序」。
 *
 * ## 为什么是进程级单例（与 `@Single` 注解注册表同构）
 *
 * 本仓的 `cordis-ext` 把 `@Single` 的登记做成**模块求值期写进进程级数组**，
 * 再由桥接层一次性装进容器。切面走同一条路：`defineAspect()` 的产物登记到
 * 这里，织入点（`weaveClass` / `weaveObject`）在**织入那一刻**读它。
 *
 * 两个后果必须写在明面上：
 *
 * 1. **织入是快照**。织入之后再登记的切面不会应用到已织入的类 —— 这是有意的：
 *    「热加一条切面」在运行期改已经跑起来的调用链，等于让同一个进程里两段
 *    时间的行为不同。要改就重新织（`unweave()` 再 `weave()`）。
 * 2. **用例之间会互相看见**。同一个 `bun test` 进程里跑多组夹具时，前一组登记的
 *    切面会出现在后一组的织入结果里。所以 {@@link createAspectRegistry} 也提供
 *    一份独立的、不进全局的注册表，夹具与「按请求装配」的宿主用它。
 */

import type { CompiledAspect } from './aspect.ts'

/** 一个可查的切面集合。 */
export interface AspectRegistry {
  /** 登记一条切面；同一 id 重复登记**立刻抛错**（静默覆盖 = 两条里有一条永远不生效）。 */
  register(aspect: CompiledAspect): () => void
  /** 当前全部切面，已按 `order` 升序（稳定排序：同 `order` 按登记顺序）。 */
  all(): readonly CompiledAspect[]
  /** 按 id 取；没有就 `undefined`。 */
  get(id: string): CompiledAspect | undefined
  /**
   * 版本号：登记 / 注销都会 +1。
   *
   * 织入点用它做缓存键。没有这一位，两种做法都错：每次调用重新 `all().sort()`
   * 会把「按切面匹配」的成本摊到每个请求上；而织入期取快照又会让「宿主启动得晚一点」
   * 变成「切面永远不生效」—— 后者是本仓反复踩过的形态（`@optionalInject` 在绑定顺序
   * 上静默失效）。
   */
  version(): number
  /** 清空（用例与「重新装配」用）。 */
  clear(): void
}

/** 造一个空注册表。 */
export function createAspectRegistry(): AspectRegistry {
  const entries = new Map<string, CompiledAspect>()
  let revision = 0
  return {
    register(aspect) {
      if (entries.has(aspect.id)) {
        throw new Error(`切面 id 重复登记：\`${aspect.id}\`（重复的 id 会让其中一条永远不生效）`)
      }
      entries.set(aspect.id, aspect)
      revision += 1
      let released = false
      return () => {
        if (released) return
        released = true
        entries.delete(aspect.id)
        revision += 1
      }
    },
    all() {
      // `Map` 的迭代顺序是插入顺序，`Array.prototype.sort` 在 ES2019 起是稳定的，
      // 所以「同 order 按登记顺序」不需要额外记录序号。
      return [...entries.values()].sort((left, right) => left.order - right.order)
    },
    get(id) {
      return entries.get(id)
    },
    version() {
      return revision
    },
    clear() {
      entries.clear()
      revision += 1
    },
  }
}

/**
 * 进程级注册表。
 *
 * 与 `@zjarlin/cordis-ext` 的注解注册表同一形态：模块求值期写入，织入期读取。
 */
export const processAspectRegistry: AspectRegistry = createAspectRegistry()
