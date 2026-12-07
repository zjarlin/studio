import type { Logger } from "@zjarlin/platform-logger/shared"

/**
 * worker 的调节项。省略时由各采集组件使用自身的缺省值。
 *
 * `logger` 的长度是**有意的**收窄：采集链路只打 info / warn / error，`debug`
 * 留给宿主自己的排障口。类型取自 `@zjarlin/platform-logger/shared`，所以宿主的
 * `Logger` 与浏览器 `console` 都能直接传入 —— 不必再为「什么形状算日志器」
 * 在每个包各写一份 `Pick<Console, …>`（那是同一形状的第三、第四份定义）。
 */
export interface WorkerOptions {
  /**
   * 已启用的源码驱动首次快照；由宿主从持久化层读出后传入。
   *
   * 给了 `runtimeDriverLoader` 时，它只在启动第一次装载时使用，之后由 loader
   * 定时同步；没给 loader 时这份快照就是整个任期内的固定集合。
   */
  readonly runtimeDrivers?: readonly import('./runtime-driver.ts').RuntimeDriverSource[]
  /**
   * 运行期驱动刷新端口：返回**当前启用**的全部源码驱动。
   *
   * worker 定时调用它并同步注册表，因此「启用 / 禁用 / 换版」不需要重启采集进程。
   * loader 失败只记日志、保留上一份可用注册表，不能让数据库抖动停掉现场采集。
   */
  readonly runtimeDriverLoader?: (() => Promise<readonly import('./runtime-driver.ts').RuntimeDriverSource[]>) | undefined
  /** 运行期驱动刷新周期；缺省 10 秒，设 0 关闭定时刷新（仍可在启动时装一次）。 */
  readonly runtimeDriverRefreshMillis?: number | undefined
  readonly plcTimeoutMs?: number | undefined
  readonly collectionTickMs?: number | undefined
  readonly operationBatch?: number | undefined
  readonly operationPollMs?: number | undefined
  readonly collectionRetryDelayMillis?: number | undefined
  readonly retentionDays?: number
  /** 排障时可传 null，仅关闭历史清理。 */
  readonly retentionSweepIntervalMillis?: number | null
  /** 关闭 MQTT 原始帧推送接入（`IOT_PUSH_INGESTION_ENABLED`）；缺省开启。 */
  readonly pushIngestionEnabled?: boolean
  readonly logger?: Pick<Logger, 'info' | 'warn' | 'error'>
}
