/**
 * 周期复判调度器：JVM `RuleScheduledJob` 的 TS 对应。
 *
 * 每 30 秒扫一次「已发布且未删除」的规则版本，只执行 DSL 里勾了 SCHEDULE
 * 的规则。多实例部署靠 `Db.tryLock` 做跨进程互斥（PG 是 advisory lock，
 * sql.js 是进程内锁），避免两个后端同时把同一条规则跑两遍、重复建告警。
 *
 * 生命周期由调用方管理：主进程的 `HostRuleSchedulerCompiletimePlugin`，以及独立采集
 * 进程的 `createRuleRuntime()`。这里只暴露 `start()` / `dispose()`，不自己读环境变量；
 * 跨进程互斥始终交给 `Db.tryLock`，同一条规则不会被两个进程同时执行。
 *
 * 同一把锁内还会扫描 ACTIVE 告警，按租户触发已到期的重复通知，避免规则复判与通知
 * 重复提醒各自持锁、互相穿插。
 */
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import type { RuleDsl } from '../../shared/index.ts'
import { AlarmRepository } from './alarm-repository.ts'
import { NotificationDispatcher } from './notification-dispatcher.ts'
import { RULE_SCAN_LIMIT, RuleEngineService } from './rule-engine-service.ts'
import { RuleStore } from './rule-store.ts'

export const RULE_SCHEDULER_LOCK_KEY = 'iot.rule.schedule'
export const RULE_SCHEDULE_INTERVAL_MILLIS = 30_000
/** 周期复判未配置聚合窗口时的回看长度（Kotlin `Duration.ofMinutes(5)`）。 */
const SCHEDULE_LOOKBACK_MILLIS = 5 * 60 * 1000

export interface RuleSchedulerTickResult {
  readonly scanned: number
  readonly executed: number
  readonly failed: number
  /** 没拿到跨进程锁或上一轮还没跑完：本实例本轮跳过。 */
  readonly skipped: boolean
}

/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const RULE_SCHEDULER_SERVICE: ServiceToken<RuleScheduler> =
  Symbol.for('zjarlin.iot-alert.rule-scheduler') as ServiceToken<RuleScheduler>

@Single(RULE_SCHEDULER_SERVICE)
export class RuleScheduler {
  private timer: ReturnType<typeof setInterval> | undefined
  private running = false
  /** 当前在途的一轮；`dispose()` 要等它把已经开始的执行收尾。 */
  private current: Promise<RuleSchedulerTickResult> | undefined
  private onError: ((error: unknown, versionId: string) => void) | undefined

  constructor(
    @inject(GRM_DB) private readonly db: Db,
    @inject(RuleStore) private readonly store: RuleStore,
    @inject(RuleEngineService) private readonly engine: RuleEngineService,
    @inject(NotificationDispatcher) private readonly notifications?: NotificationDispatcher,
    @inject(AlarmRepository) private readonly alarms?: AlarmRepository,
  ) {}

  start(
    intervalMillis: number = RULE_SCHEDULE_INTERVAL_MILLIS,
    onError?: (error: unknown, versionId: string) => void,
  ): void {
    if (this.timer !== undefined) return
    this.onError = onError
    this.timer = setInterval(() => {
      void this.runScheduledTick()
    }, intervalMillis)
  }

  /**
   * 停止定时器并等待在途一轮收尾。
   *
   * 只 `clearInterval()` 不够：回调里已经开始的 `tick()` 可能正在执行规则、写告警，
   * 而调用方紧接着会关闭连接。等这一轮结束再释放，关停顺序才没有「写库写到一半
   * 连接没了」的窗口。重复调用共享同一个结论。
   */
  dispose(): Promise<void> {
    if (this.timer !== undefined) {
      clearInterval(this.timer)
      this.timer = undefined
    }
    const current = this.current
    if (current === undefined) {
      this.onError = undefined
      return Promise.resolve()
    }
    // 当前 Promise 只表示在途轮次是否结束。无论该轮成功还是失败，清理都必须
    // 继续；失败结果仍由直接调用 tick() 的 caller 或后台 onError 负责观察。
    return current.then(
      () => undefined,
      () => undefined,
    ).finally(() => {
      // 定时器已停止后，只让本轮收尾继续使用错误回调；本轮内的规则失败不应
      // 因为 dispose 先到而被静默丢弃。
      if (this.current === undefined) this.onError = undefined
    })
  }

  /**
   * 定时器回调专用：保留在途 Promise，且把失败留在调度器自己的错误口。
   *
   * `tick()` 内部已隔离每条规则的执行错误，这里兜住的是「整轮失败」
   * （租户枚举、锁驱动缺失等）。没有这层 `catch`，`setInterval` 里的 `void`
   * 会变成未处理的 rejection，进程按运行时策略退出。
   */
  private async runScheduledTick(): Promise<void> {
    try {
      await this.tick()
    } catch (error) {
      this.onError?.(error, '')
    }
  }

  async tick(): Promise<RuleSchedulerTickResult> {
    if (this.running) return { scanned: 0, executed: 0, failed: 0, skipped: true }
    this.running = true
    const current = this.runTickBody()
    this.current = current
    try {
      return await current
    } finally {
      this.running = false
      if (this.current === current) this.current = undefined
    }
  }

  private async runTickBody(): Promise<RuleSchedulerTickResult> {
    const result = await this.db.tryLock(RULE_SCHEDULER_LOCK_KEY, async () => {
      // 后台任务没有请求上下文，必须按租户分别扫描：全局版本在每个设备租户下
      // 各执行一次，租户专属版本只在本租户执行。只扫 NULL 会让租户规则与租户
      // 设备永远不参与复判。
      const tenants = await this.store.scheduledTenants()
      const executedGlobal = new Set<string>()
      const executedTenant = new Set<string>()
      let scanned = 0
      let executed = 0
      let failed = 0
      for (const tenantId of tenants) {
        const versions = await this.store.activeVersions(tenantId)
        scanned += versions.length
        for (const version of versions) {
          const versionId = String(version.id)
          const dsl = version.dsl as RuleDsl | null
          if (!Array.isArray(dsl?.triggerModes) || !dsl.triggerModes.includes('SCHEDULE')) continue
          // 全局版本会出现在每个非空租户的可见集里，必须按租户各跑一次；
          // 去重键带执行租户，否则会吞掉其他租户的全局规则分支。
          const isGlobal = version.tenantId === null || version.tenantId === undefined
          const dedupeKey = `${tenantId ?? ''}:${versionId}`
          const dedupe = isGlobal ? executedGlobal : executedTenant
          if (dedupe.has(dedupeKey)) continue
          dedupe.add(dedupeKey)
          try {
            // 冻结 Kotlin `runPublished()` 按 `queryPlan.window` 回看历史采样
            // （缺省 5 分钟），不是读 latest 快照。旧 TS 传空 from/to，设备离线后
            // 仍按最后一次旧值复判，会一直判为越阈值。
            const evaluatedAt = Date.now()
            const lookback = scheduledLookbackMillis(version)
            await this.engine.run({
              versionId,
              from: new Date(evaluatedAt - lookback).toISOString(),
              to: new Date(evaluatedAt).toISOString(),
              mode: 'SCHEDULE',
              // 与冻结 Kotlin `runPublished()` 的 `10_000` 对齐：旧值 50 会让第 51
              // 台之后的设备永远不参与周期复判，而调度器本身还在报执行成功。
              limit: RULE_SCAN_LIMIT,
              tenantId,
            })
            executed += 1
          } catch (error) {
            failed += 1
            this.onError?.(error, versionId)
          }
        }
      }
      if (this.notifications !== undefined && this.alarms !== undefined) {
        try {
          const repeatTenants = await this.alarms.repeatTenants()
          for (const tenantId of repeatTenants) {
            try {
              await this.notifications.dispatchDueRepeats(
                tenantId,
                100,
                (error, eventId) => this.onError?.(error, `notification-repeat:${eventId}`),
              )
            } catch (error) {
              // 单租户失败不能回滚已经完成的规则复判，但必须留下诊断，下一轮继续。
              this.onError?.(error, 'notification-repeat')
            }
          }
        } catch (error) {
          // 关闭竞态时租户枚举可能撞到已释放连接；旁路任务失败不能覆盖本轮复判结论。
          this.onError?.(error, 'notification-repeat')
        }
      }
      return { scanned, executed, failed }
    })
    return result === null
      ? { scanned: 0, executed: 0, failed: 0, skipped: true }
      : { ...result, skipped: false }
  }
}

/**
 * 周期复判的回看长度。
 *
 * 版本行可能存当前完整编译产物，也可能只存旧版 `{ dsl, fields, actionIds }`。
 * 先读编译产物里的窗口，再读顶层 DSL 的 `when.window`，最后才回落到 Kotlin 的
 * 5 分钟。窗口缺失、非法或非正时同样回落，不把“没有聚合窗口”解释成“从来不回看”。
 */
function scheduledLookbackMillis(version: {
  readonly queryPlan: unknown
  readonly dsl?: unknown
}): number {
  const fromCompiled = windowDurationOf(version.queryPlan)
  if (fromCompiled !== null) {
    const millis = isoDurationMillis(fromCompiled)
    if (Number.isFinite(millis) && millis > 0) return millis
  }
  const compiled = asRecord(version.queryPlan)
  const compiledDsl = compiled?.dsl
  const fromCompiledDsl = windowDurationOf(compiledDsl)
  if (fromCompiledDsl !== null) {
    const millis = isoDurationMillis(fromCompiledDsl)
    if (Number.isFinite(millis) && millis > 0) return millis
  }
  const fromDsl = windowDurationOf(version.dsl)
  if (fromDsl !== null) {
    const millis = isoDurationMillis(fromDsl)
    if (Number.isFinite(millis) && millis > 0) return millis
  }
  return SCHEDULE_LOOKBACK_MILLIS
}

/** 取 `queryPlan.window.duration` 或规则 DSL `when.window.duration` 的文本。 */
function windowDurationOf(value: unknown): string | null {
  const record = asRecord(value)
  if (record === null) return null
  const nestedQueryPlan = asRecord(record.queryPlan)
  const queryPlan = nestedQueryPlan ?? record
  const window = asRecord(queryPlan.window)
  if (window !== null && typeof window.duration === 'string') return window.duration
  const when = asRecord(record.when)
  const dslWindow = asRecord(when?.window)
  if (dslWindow !== null && typeof dslWindow.duration === 'string') return dslWindow.duration
  return null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

/** ISO-8601 Duration → 毫秒；与 compiler 的预算解析同口径，只用到天/时/分/秒。 */
function isoDurationMillis(text: string): number {
  const match = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(text)
  if (match === null) return Number.NaN
  const [days = 0, hours = 0, minutes = 0, seconds = 0] = match.slice(1).map((v) => v === undefined ? 0 : Number(v))
  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000
}
