/**
 * 历史数据压缩的**在线**缓冲（白皮书 §5.2.5），对应 Kotlin
 * `HistoryCompressionBuffer`。
 *
 * ## 为什么不能采到一个写一个
 *
 * 线性拟合压缩必须看到「后续」的点才能判断中间点可否丢弃 —— {@link compressHistory}
 * 是批量的（拿到一整条再压），而采集是一轮一轮来的。所以每个变量保留自上一个
 * 已提交锚点以来的待定点，等到能判定时才落盘。
 *
 * ## 提交规则（与批量算法同一判定）
 *
 * - 若「锚点 → 最新待定点」这条直线仍在容差内覆盖全部待定点，则继续等待更多点；
 * - 一旦直线不再覆盖（某点超差），则直线的**上一个合格端点**即为本段保留点，提交它，
 *   并以它为新锚点重新拟合余下的点；
 * - 待定点数达到 `maxPending` 或距锚点超过 `maxSilenceMillis` 时**强制提交**，
 *   避免缓变或恒定信号长时间没有历史记录。
 *
 * 只提交段端点：段内中间点已由拟合证明落在容差内，可以丢弃 —— 这正是压缩率的来源。
 * 本类只做纯计算与状态维护，**不接触数据库**；调用方负责把提交的点写盘。
 *
 * ## 与 Kotlin 的两处刻意不同
 *
 * ### 1. 每轮从 map 重读锚点（Kotlin 用循环外的局部 `val`）
 *
 * Kotlin 的 `accept()` 在循环外取了 `val anchor = anchors[key]`，换锚点时只更新 map、
 * 没更新那个局部变量。**这段差异的真实影响需要说准，否则后来的人会去修一个不存在的问题**：
 *
 * - 走「超差回退」那条路（`best < lastIndex`）时，`queue` 被切到只剩 `best` 之后的点。
 *   实测（约 287 万次随机采样、含 `null` 与各种队列上限）**第二轮及以后的队列长度恒为 1**。
 *   长度为 1 时 `lastFittingIndex` 的循环体一次都不执行，`best` 恒为 `0`，与锚点取值无关。
 *   所以**换锚点在拟合判定上不可观测** —— 不是「会多丢或少留点」。
 * - 唯一可观测的差异是**静默判定**：`timestamp(last) - anchor.timestampMillis` 依赖锚点
 *   时间戳，换锚点后这个差会变小。用旧锚点算会「更早」触发强制提交，于是同一段缓变
 *   信号在 Kotlin 下会多出几个端点。实测 50% 精度、2 秒静默下差别是
 *   `[0,1,3,4,6,7,8,10,12,13]` 与 `[0,1,2,4,6,7,8,10,12,13]` 这样的量级。
 *
 * 这里按「每轮从 map 重读」实现：语义更直观，且与批量算法 `compressHistory` 一致
 * （一致性由用例守住）。端点保留规则（首点、末点、超差点）两边相同。
 *
 * ### 2. `flushView()` 的名字
 *
 * Kotlin 是 `flush(viewId)` 与 `flush()` 的重载；TS 没有重载，同名函数只能靠参数个数猜，
 * 所以拆成 `flush()` 与 `flushView(viewId)` 两个名字。
 */
import { HISTORY_MAX_PENDING, HISTORY_MAX_SILENCE_MILLIS } from './whitepaper-defaults.ts'
import { isCompressionEnabled } from './history-compression.ts'

/** 一个已提交的锚点：拟合的起点。 */
interface Anchor {
  readonly timestampMillis: number
  readonly value: number | null
}

export interface HistoryCompressionBufferOptions<T> {
  /** 取时间戳；缺省「现在」（宿主采样都自带 `sourceTimeMillis`，见调用方）。 */
  readonly timestamp?: (sample: T) => number
  /** 取数值；返回 `null` 表示非数值点。 */
  readonly value: (sample: T) => number | null
  /** 待定点上限，超过即强制提交。 */
  readonly maxPending?: number
  /** 距锚点的最长静默时长，超过即强制提交。 */
  readonly maxSilenceMillis?: number
  /** 「现在」的注入点：静默判定用它，用例需要确定的时钟。 */
  readonly now?: () => number
}

export class HistoryCompressionBuffer<T> {
  private readonly anchors = new Map<string, Anchor>()
  private readonly pending = new Map<string, T[]>()
  private readonly timestamp: (sample: T) => number
  private readonly value: (sample: T) => number | null
  private readonly maxPending: number
  private readonly maxSilenceMillis: number
  private readonly now: () => number

  constructor(options: HistoryCompressionBufferOptions<T>) {
    this.value = options.value
    this.timestamp = options.timestamp ?? (() => Date.now())
    this.maxPending = options.maxPending ?? HISTORY_MAX_PENDING
    this.maxSilenceMillis = options.maxSilenceMillis ?? HISTORY_MAX_SILENCE_MILLIS
    this.now = options.now ?? Date.now
  }

  /**
   * 接收一个采样，返回本次应写入历史的点（可能为空）。
   *
   * @param precision 历史保存精度（百分数）；为空或非正数表示不压缩，立即返回该点。
   */
  accept(key: string, sample: T, precision: number | null | undefined): readonly T[] {
    if (!isCompressionEnabled(precision)) {
      // 不压缩时不需要缓冲；清掉残留状态，避免精度改回压缩后用到过期锚点。
      this.forget(key)
      return [sample]
    }
    if (!this.anchors.has(key)) {
      // 首个点直接落盘并作为锚点，否则重启后无从拟合。
      this.anchors.set(key, { timestampMillis: this.timestamp(sample), value: this.value(sample) })
      return [sample]
    }
    let queue = this.pending.get(key)
    if (queue === undefined) {
      queue = []
      this.pending.set(key, queue)
    }
    queue.push(sample)
    const committed: T[] = []
    // 每轮都从 map 取锚点：换锚点之后基线必须跟着换，静默判定也依赖它（见文件头差异 1）。
    while (queue.length > 0) {
      const anchor = this.anchors.get(key) as Anchor
      const best = this.lastFittingIndex(anchor, queue, precision)
      const last = queue[queue.length - 1] as T
      const forced = queue.length >= this.maxPending
        || this.timestamp(last) - anchor.timestampMillis >= this.maxSilenceMillis
      if (!forced && best === queue.length - 1) {
        // 直线仍在延伸且未触发上限：继续等待。
        break
      }
      const endpoint = queue[best] as T
      committed.push(endpoint)
      this.anchors.set(key, { timestampMillis: this.timestamp(endpoint), value: this.value(endpoint) })
      // `best` 之前的点已由拟合证明在容差内，丢弃；`best` 之后重新拟合。
      queue.splice(0, best + 1)
      // `forced` 分支里如果整条队列都被消化掉，就没什么可等的了。
      if (queue.length === 0) break
    }
    if (queue.length === 0) this.pending.delete(key)
    return committed
  }

  /** 强制提交所有变量的待定点；用于停止采集或版本切换，确保不丢数据。 */
  flush(): readonly (readonly [string, T])[] {
    return this.flushKeys(() => true)
  }

  /**
   * 只提交指定装配视图的待定点。
   *
   * 调用方用 `viewId` 作 key 前缀，避免多设备共用一个缓冲实例时把样本写错视图 ——
   * 与 Kotlin `flush(viewId)` 同义（名字不同是因为 TS 没有重载，见文件头）。
   */
  flushView(viewId: string): readonly (readonly [string, T])[] {
    return this.flushKeys((key) => key.startsWith(`${viewId}:`))
  }

  /**
   * 提交静默超过 `maxSilenceMillis` 的待定点。
   *
   * `accept()` 只在来新样本时检查静默上限；设备停发且没有新点时，需要采集循环
   * 主动调用本方法，否则尾部样本会一直留在内存里。两种「静默」都算：
   * 距**锚点**太久（缓变信号一直没触发超差），或距**最后一个待定点**太久
   * （设备干脆停发了）。
   */
  flushExpired(viewId: string, nowMillis: number = this.now()): readonly (readonly [string, T])[] {
    return this.flushKeys((key) => {
      if (!key.startsWith(`${viewId}:`)) return false
      const queue = this.pending.get(key)
      const anchor = this.anchors.get(key)
      if (queue === undefined || anchor === undefined || queue.length === 0) return false
      const last = queue[queue.length - 1] as T
      return this.timestamp(last) - anchor.timestampMillis >= this.maxSilenceMillis
        || nowMillis - this.timestamp(last) >= this.maxSilenceMillis
    })
  }

  /** 丢弃某个变量的缓冲（采集配置改版或精度变化时使用）。 */
  forget(key: string): void {
    this.anchors.delete(key)
    this.pending.delete(key)
  }

  /** 当前待定点数（用例与排障用；不是公开语义的一部分）。 */
  pendingCount(key: string): number {
    return this.pending.get(key)?.length ?? 0
  }

  private flushKeys(filter: (key: string) => boolean): readonly (readonly [string, T])[] {
    const result: (readonly [string, T])[] = []
    // 先快照键：循环里会 `delete`，边遍历边删在 Map 上是允许的但读起来容易看错。
    for (const key of [...this.pending.keys()]) {
      if (!filter(key)) continue
      const queue = this.pending.get(key)
      const endpoint = queue?.[queue.length - 1]
      if (endpoint === undefined) continue
      result.push([key, endpoint] as const)
      this.anchors.set(key, { timestampMillis: this.timestamp(endpoint), value: this.value(endpoint) })
      this.pending.delete(key)
    }
    return result
  }

  /** 返回还能覆盖全部待定点的最大下标：锚点→`queue[k]` 的直线对所有中间点都在容差内。 */
  private lastFittingIndex(anchor: Anchor, queue: readonly T[], precision: number): number {
    let best = 0
    for (let index = 1; index < queue.length; index += 1) {
      if (!this.fits(anchor, queue, index, precision)) break
      best = index
    }
    return best
  }

  /** 锚点→`queue[end]` 这条直线是否覆盖锚点与 `end` 之间的全部点。 */
  private fits(anchor: Anchor, queue: readonly T[], end: number, precision: number): boolean {
    // 非数值端点无法拟合：整段到此为止，由调用方在 `end` 处提交。
    if (anchor.value === null) return false
    const endValue = this.value(queue[end] as T)
    if (endValue === null) return false
    let lowest = anchor.value
    let highest = anchor.value
    for (let index = 0; index <= end; index += 1) {
      const current = this.value(queue[index] as T)
      if (current === null) return false
      if (current < lowest) lowest = current
      if (current > highest) highest = current
    }
    // 与批量算法同一个「第三项 1.0」：给量程远小于 1 的信号一个绝对容差下限
    // （零点附近的差压/流量纹波靠它才压得动，详见 history-compression.ts 文件头）。
    const span = Math.max(highest - lowest, Math.abs(anchor.value), 1)
    const tolerance = (precision / 100) * span
    // 待定点从「锚点的下一个」开始：`queue[0]` 的位置是 1/spanIndex。
    const spanIndex = end + 1
    for (let index = 0; index < end; index += 1) {
      const current = this.value(queue[index] as T)
      if (current === null) return false
      const expected = anchor.value + (endValue - anchor.value) * ((index + 1) / spanIndex)
      if (Math.abs(current - expected) > tolerance) return false
    }
    return true
  }
}
