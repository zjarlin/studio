import { Context, Service } from "@deepseek-ai/cordis"
import { z } from "zod"

export const Config = z.object({
  /**
   * 单个 topic 允许的最大监听器数。
   *
   * 这是**唯一的闸门**：超限必须抛错，不能静默丢弃。静默丢弃的症状是
   * 「某个 topic 的某个订阅者永远收不到事件」，而日志、返回值、订阅表都看不出异常。
   */
  maxListenersPerTopic: z.number().int().positive().default(64),
})

export type BusConfig = z.output<typeof Config>

/** 监听器返回值：同步或异步都允许；同步派发只等「调用本身」，不等 Promise。 */
export type BusListener<T = unknown> = (payload: T) => void | Promise<void>

interface BusFailure {
  readonly topic: string
  readonly message: string
  readonly at: number
}

/**
 * 进程内业务事件总线（Cordis 服务）。
 *
 * 为什么不用 `ctx.emit`：Cordis 的事件是**服务生命周期**事件（`ready` / `dispose` …），
 * 业务事件混进去以后，`ctx.on` 的语义（「依赖服务是否就绪」）会和业务语义纠缠，
 * 排查时无法区分「插件没起来」和「没人订阅」。
 *
 * 生命周期纪律：
 * - 订阅一律 `ctx.effect(() => ctx.bus.on(...))`，不要裸调 `bus.on()` ——
 *   裸调会在插件卸载后继续收事件（日志/写库还在跑，静默）；
 * - 总线自己也在 `ctx.effect` 里清空订阅表，保证 `dispose()` 之后 `inspect()` 归零，
 *   而不是留一张「指向已卸载插件」的表。
 */
export class Bus extends Service {
  static provide = "bus"
  static Config = Config

  readonly config: BusConfig
  private readonly topics = new Map<string, Set<BusListener>>()
  /** 最近一次派发里被吞掉的错误，供诊断读出（同步派发不抛，但必须可观测）。 */
  private lastFailure: BusFailure | undefined

  constructor(ctx: Context, config: BusConfig) {
    super(ctx, "bus")
    this.config = config
    // 订阅表不归 fiber 管（Service 实例字段在卸载后仍存活），必须自己挂 disposer，
    // 否则重新装载插件时旧监听器还在，`emit` 会把事件送给已卸载的插件。
    ctx.effect(() => () => {
      this.topics.clear()
      this.lastFailure = undefined
    })
  }

  /**
   * 订阅一个 topic，返回退订函数。
   *
   * 退订函数**只摘自己**且幂等：重复调用不会摘掉后注册的同 topic 监听器。
   * 空 topic 的集合会被回收，`inspect()` 里不留下 `count: 0` 的残项。
   */
  on<T = unknown>(topic: string, listener: BusListener<T>): () => void {
    if (topic.length === 0) throw new Error("bus: topic 不能为空")
    const existing = this.topics.get(topic)
    if (existing !== undefined && existing.size >= this.config.maxListenersPerTopic) {
      throw new Error(
        `bus: topic "${topic}" 的监听器超过上限 ${this.config.maxListenersPerTopic}，` +
          `请检查是否有插件忘了把退订函数交给 ctx.effect`,
      )
    }
    // 先查上限再建集合：订阅失败时不能留下一条空 topic 的残项。
    const set = existing ?? new Set<BusListener>()
    if (existing === undefined) this.topics.set(topic, set)
    const entry = listener as BusListener
    set.add(entry)
    let released = false
    return () => {
      if (released) return
      released = true
      const current = this.topics.get(topic)
      if (current === undefined) return
      current.delete(entry)
      if (current.size === 0) this.topics.delete(topic)
    }
  }

  /**
   * 同步派发，返回被通知的监听器数量。
   *
   * **不 await 异步监听器**：返回值只说明「有几个监听器被调用了」，不代表异步部分已完成。
   * 监听器抛错或返回拒绝的 Promise 都记进 `lastFailure`，不打扰其它监听器 ——
   * 一个订阅者的缺陷不应该让同一事件的其它订阅者失联。
   */
  emit(topic: string, payload: unknown): number {
    const set = this.topics.get(topic)
    if (set === undefined) return 0
    for (const listener of [...set]) {
      try {
        const result = listener(payload)
        if (result instanceof Promise) {
          result.catch((error: unknown) => this.record(topic, error))
        }
      } catch (error) {
        this.record(topic, error)
      }
    }
    return set.size
  }

  /**
   * 顺序 await 全部监听器，返回成功执行的数量。
   *
   * 与 `emit` 的取舍：需要「前一个监听器写完库，后一个才读」时用这个；
   * 任何监听器抛错都会**中断后续监听器并冒泡**（调用方拿到原始错误，便于定位）。
   */
  async emitAsync(topic: string, payload: unknown): Promise<number> {
    const set = this.topics.get(topic)
    if (set === undefined) return 0
    let count = 0
    for (const listener of [...set]) {
      await listener(payload)
      count += 1
    }
    return count
  }

  /** 当前订阅表（诊断用）：`{ topic: 监听器个数 }`，没有订阅时是空对象。 */
  inspect(): Record<string, number> {
    return Object.fromEntries([...this.topics].map(([topic, set]) => [topic, set.size]))
  }

  /** 最近一次被吞掉的错误；读取即清空（避免诊断端点拿到几小时前的旧错误）。 */
  takeFailure(): BusFailure | undefined {
    const failure = this.lastFailure
    this.lastFailure = undefined
    return failure
  }

  private record(topic: string, error: unknown): void {
    this.lastFailure = {
      topic,
      message: error instanceof Error ? error.message : String(error),
      at: Date.now(),
    }
  }
}

declare module "@deepseek-ai/cordis/lib/types/context" {
  interface Context {
    bus: Bus
  }
}

export const name = "zjarlin/bus"
export const provide = "bus"

/**
 * 插件入口。
 *
 * 注意 `apply` 只做 `ctx.plugin(Bus, config)`：**不要**在 apply 里预先订阅任何 topic。
 * 订阅是宿主/业务插件的事，总线自己的挂载阶段不该产生业务副作用。
 */
export function apply(ctx: Context, config: BusConfig): void {
  ctx.plugin(Bus, config)
}

export default { name, provide, Config, apply }
