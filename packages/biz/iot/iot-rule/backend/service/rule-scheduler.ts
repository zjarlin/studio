/**
 * 周期复判调度器：JVM `RuleScheduledJob` 的 TS 对应。
 *
 * 每 30 秒扫一次「已发布且未删除」的规则版本，只执行 DSL 里勾了 SCHEDULE
 * 的规则。多实例部署靠 `Db.tryLock` 做跨进程互斥（PG 是 advisory lock，
 * sql.js 是进程内锁），避免两个后端同时把同一条规则跑两遍、重复建告警。
 *
 * 生命周期放在宿主编译期插件里（`HostRuleSchedulerCompiletimePlugin`）：
 * 这里只暴露 `start()` / `dispose()`，不自己读环境变量，也不自己抢选主。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import type { RuleDsl } from '../../shared/index.ts'
import { RuleEngineService } from './rule-engine-service.ts'
import { RuleStore } from './rule-store.ts'

export const RULE_SCHEDULER_LOCK_KEY = 'iot.rule.schedule'
export const RULE_SCHEDULE_INTERVAL_MILLIS = 30_000

export interface RuleSchedulerTickResult {
  readonly scanned: number
  readonly executed: number
  readonly failed: number
  /** 没拿到跨进程锁或上一轮还没跑完：本实例本轮跳过。 */
  readonly skipped: boolean
}

@Single()
export class RuleScheduler {
  private timer: ReturnType<typeof setInterval> | undefined
  private running = false
  private onError: ((error: unknown, versionId: string) => void) | undefined

  constructor(
    @inject(GRM_DB) private readonly db: Db,
    @inject(RuleStore) private readonly store: RuleStore,
    @inject(RuleEngineService) private readonly engine: RuleEngineService,
  ) {}

  start(
    intervalMillis: number = RULE_SCHEDULE_INTERVAL_MILLIS,
    onError?: (error: unknown, versionId: string) => void,
  ): void {
    if (this.timer !== undefined) return
    this.onError = onError
    this.timer = setInterval(() => {
      void this.tick()
    }, intervalMillis)
  }

  dispose(): void {
    if (this.timer === undefined) return
    clearInterval(this.timer)
    this.timer = undefined
    this.onError = undefined
  }

  async tick(): Promise<RuleSchedulerTickResult> {
    if (this.running) return { scanned: 0, executed: 0, failed: 0, skipped: true }
    this.running = true
    try {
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
              await this.engine.run({
                versionId,
                from: '',
                to: '',
                mode: 'SCHEDULE',
                limit: 50,
                tenantId,
              })
              executed += 1
            } catch (error) {
              failed += 1
              this.onError?.(error, versionId)
            }
          }
        }
        return { scanned, executed, failed }
      })
      return result === null
        ? { scanned: 0, executed: 0, failed: 0, skipped: true }
        : { ...result, skipped: false }
    } finally {
      this.running = false
    }
  }
}
