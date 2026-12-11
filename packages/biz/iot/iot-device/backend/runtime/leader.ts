/**
 * 「同一时刻只有一个执行者」的常驻循环：把 `Db.tryLock` 的**持锁跑完 block**
 * 语义翻译成「长期当选」。
 *
 * ## 为什么是「长期持锁」而不是「每轮抢一次」
 *
 * 采集不是一批任务，而是一段**状态**：每台设备一条长活任务、每条现场连接一条会话。
 * 每轮抢一次的话两个实例会交替当选，各自重建会话、各自续 checkpoint，
 * 症状是「采集时断时续、历史里一段一段的空洞」。
 *
 * Kotlin 侧的写法是 `lock.tryExecute("iot.assembly.runtime") { while (isActive) … }`：
 * 锁在整段运行时里一直握着；进程死了连接断、advisory lock 随之释放，另一个实例
 * 下一次尝试就当选。这里同形。
 *
 * ## 为什么没当选也要**重试**
 *
 * 「拿不到就退出」在单实例部署里看不出区别，多实例下是**功能性缺陷**：
 * A 拿到锁、B 启动时没拿到就永久空转，A 挂掉之后 B 不接班，采集要等有人重启 B。
 * Kotlin 的 `CollectionStarter` 是 `while (isActive) { run(); delay(retry) }`，
 * 这里保留同一套顺序：`run` 正常返回、`run` 抛错、没拿到锁，三条路径都回到
 * 「等一个间隔再试」。
 *
 * ## 为什么 `setup` 与 `run` 分成两段
 *
 * 每个任期开头都有一件「只有当选者能做」的事：把上个进程遗留的 `RUNNING` 指令
 * 排回 `PENDING`。从实例也做的话，会把**在位实例正在下发**的指令抢回队列，
 * 同一条写指令被下发两次 —— 这是「多开」唯一会造成不可逆后果的那一步。
 * 它必须落在锁里面；而调用方要等这个结果（`requeued` 条数）才能打日志，
 * 所以要能传出去 —— 这就是 `first` 携带 `setup` 结果而不是 `boolean` 的原因。
 *
 * ## 退位与关停是两件事
 *
 * `run` 返回 = 退位（锁释放，下一个实例可以当选，本循环继续重试）；
 * `stop()` = 关停（打断等待，`run` 下一次查 `tenure.stopped` 就退出）。
 * 把两者混成一个 `stopped` 标志的话，「退位」会被写成永久关停 ——
 * 于是从实例接班一次之后就再也不重试了。
 */

/** 本模块需要的 `Db` 能力面：只有锁一位。 */
export interface LeaderDbPort {
  tryLock<T>(key: string, block: () => Promise<T>): Promise<T | null>
}

/** 交给 `run` 的任期句柄：主循环靠它知道自己该退了。 */
export interface LeaderTenure {
  /** 已请求关停。循环体每轮开头查一次。 */
  readonly stopped: boolean
  /** 可被 `stop()` 打断的等待（`setTimeout` 会在关停时立刻放行）。 */
  sleep(millis: number): Promise<void>
}

export interface LeaderLoopOptions<S> {
  /** 当选后、进 `run` 之前的一步（每个任期都跑一次），结果交给 `first`。 */
  readonly setup: () => Promise<S>
  /** 持锁期间的主循环；返回即退位（锁随之释放，本循环等一个间隔再试）。 */
  readonly run: (state: S, tenure: LeaderTenure) => Promise<void>
  /** 未当选（或退位）后的重试间隔，缺省 1000ms（对齐 Kotlin `IOT_COLLECTION_RETRY_DELAY_MILLIS`）。 */
  readonly retryIntervalMillis?: number
  /**
   * 当选之后才发生的错误（主循环抛错、或某个任期的 `setup` 抛错）。
   *
   * 首次结论**之前**的错误不走这里：那时 `first` 会 reject，让配置问题（例如驱动
   * 没实现 `tryLock`）在启动路径上直接现形，而不是变成日志里的一行。
   */
  readonly onError?: (error: unknown) => void
}

export const DEFAULT_LEADER_RETRY_MILLIS = 1_000

export class LeaderLoop<S> {
  private readonly db: LeaderDbPort
  private readonly key: string
  private readonly options: LeaderLoopOptions<S>

  private stopped = false
  private leading = false
  private wake: (() => void) | undefined
  private settled = false
  private settle!: (state: S | null) => void
  private fail!: (error: unknown) => void

  /**
   * 首次结论：当选时是 `setup` 的结果，未当选时是 `null`。
   *
   * **只反映第一次尝试**。之后的接班（从实例在 A 挂掉后当选）不会改它 ——
   * 那时启动早就结束了，改它只会让调用方误以为「启动结论还能变」。
   */
  readonly first: Promise<S | null>

  private loop: Promise<void> | undefined
  private disposal: Promise<void> | undefined

  constructor(db: LeaderDbPort, key: string, options: LeaderLoopOptions<S>) {
    this.db = db
    this.key = key
    this.options = options
    this.first = new Promise<S | null>((resolve, reject) => {
      this.settle = resolve
      this.fail = reject
    })
  }

  /** 当前是否在位。只在 `run` 之外被问时才有意义（`run` 里必然为真）。 */
  get leads(): boolean {
    return this.leading
  }

  /** 启动（不等待结论；结论从 `first` 取）。重复调用是幂等的。 */
  start(): void {
    this.loop ??= this.supervise()
  }

  /** 停止并等待在途的一轮收尾。 */
  async stop(): Promise<void> {
    this.disposal ??= (async () => {
      this.stopped = true
      // 打断等待：不打断的话关停要等满一个重试间隔（缺省 1s），
      // 而长等待可能是 6 小时级的清理间隔。
      this.wake?.()
      await this.loop
    })()
    return await this.disposal
  }

  private async supervise(): Promise<void> {
    while (!this.stopped) {
      let failure: { readonly error: unknown } | undefined
      try {
        // `block` 的返回值必须**非 nullish**：`tryLock` 用 `null` 表示「没拿到锁」，
        // 若这里返回 `undefined`，当选与落选就无法区分（`tgm-ext` 的用例同样钉了
        // 「`0` 不是 `null`」这一点）。所以它返回 `true`。
        const elected = await this.db.tryLock(this.key, async () => {
          await this.tenure()
          return true as const
        })
        if (elected === null) this.settleOnce(undefined, null)
      } catch (error) {
        failure = { error }
      }
      if (this.stopped) break
      if (failure !== undefined) {
        if (!this.settled) {
          // 首次结论前的错误：交给 `first` 的消费者，并结束循环 ——
          // 配置问题（驱动没实现 `tryLock`）重试一万次也不会变好。
          this.settleOnce(failure.error, null)
          break
        }
        this.options.onError?.(failure.error)
      }
      await this.pause(this.options.retryIntervalMillis ?? DEFAULT_LEADER_RETRY_MILLIS)
    }
    this.leading = false
  }

  private async tenure(): Promise<void> {
    this.leading = true
    // 任期句柄里的两个成员都**动态**读循环自己的状态：`stopped` 在关停时翻转，
    // `sleep` 要能被 `stop()` 打断。写死快照会让「关停」在循环体里看不见。
    const loop = this
    const tenure: LeaderTenure = {
      get stopped() {
        return loop.stopped
      },
      sleep: (millis: number) => loop.pause(millis),
    }
    try {
      // `setup` 必须在锁里、在 `run` 之前：见文件头「为什么 `setup` 与 `run` 分成两段」。
      const state = await this.options.setup()
      this.settleOnce(undefined, state)
      await this.options.run(state, tenure)
    } finally {
      this.leading = false
    }
  }

  /**
   * 首次结论只出一次。
   *
   * 三个调用点（当选并 `setup` 完、落选、首次失败）都可能先到，用一枚 `settled`
   * 钉住「先到者赢」—— 否则落选之后再当选会把 `first` 从 `null` 改成 state，
   * 而调用方已经按 `null` 做过判断了。
   */
  private settleOnce(error: unknown, state: S | null): void {
    if (this.settled) return
    this.settled = true
    if (error !== undefined) this.fail(error)
    else this.settle(state)
  }

  /** 唯一等待点：`stop()` 通过 `wake` 立刻放行，而不是干等一个间隔。 */
  private pause(millis: number): Promise<void> {
    if (this.stopped) return Promise.resolve()
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.wake = undefined
        resolve()
      }, millis)
      this.wake = () => {
        clearTimeout(timer)
        this.wake = undefined
        resolve()
      }
    })
  }
}
