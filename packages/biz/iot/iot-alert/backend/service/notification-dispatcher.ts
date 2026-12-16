/**
 * 通知派发器：`NotificationDispatcher` 的 TS 对应。
 *
 * JVM 基线（javap 抽取，MAX_ATTEMPTS = 5）：
 * - `dispatch(event)`：resolve → 若 suppressed 直接回摘要 → 逐 plan insertDelivery(PENDING)
 *   → safeSend → ok 标 SENT，失败标 FAILED（error 不得为空）。
 * - `retryPending(tenantId, limit=100)`：pendingPlans(tenantId) → attempts >= 5 标 FAILED
 *   ('重试超过 5 次，已放弃') → 否则 safeSend → ok 标 SENT，失败保持 PENDING（attempts+1）。
 *
 * 摘要形状与 JVM `DispatchSummary(planned,sent,failed,suppressedReason)` /
 * `RetrySummary(retried,abandoned)` 一致，便于对拍。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { AlarmRepository } from './alarm-repository.ts'
import { DeliveryRepository, type DeliveryPlan } from './delivery-repository.ts'
import {
  DefaultNotifyChannelSender,
  type NotifyChannelSender,
  type SendResult,
} from './notify-channel-sender.ts'
import { NotifyResolveService, type NotifyEvent } from './notify-resolve-service.ts'

export const MAX_ATTEMPTS = 5

export interface DispatchSummary {
  readonly planned: number
  readonly sent: number
  readonly failed: number
  readonly suppressedReason: string | null
}

export interface RetrySummary {
  readonly retried: number
  readonly abandoned: number
}

export interface RepeatDispatchSummary {
  readonly scanned: number
  readonly planned: number
  readonly sent: number
  readonly failed: number
}

@Single()
export class NotificationDispatcher {
  /** 每租户重复提醒候选的 keyset 游标，避免固定前 100 条导致后续告警饥饿。 */
  private readonly repeatCursors = new Map<string, string>()

  constructor(
    @inject(NotifyResolveService) private readonly resolveService: NotifyResolveService,
    @inject(DeliveryRepository) private readonly store: DeliveryRepository,
    @inject(DefaultNotifyChannelSender) private readonly sender: NotifyChannelSender,
    @inject(AlarmRepository) private readonly alarms: AlarmRepository,
  ) {}

  /** 从事件解析策略并逐条投递；与 JVM `dispatch(NotifyEvent)` 同序。 */
  async dispatch(event: NotifyEvent): Promise<DispatchSummary> {
    const resolved = await this.resolveService.resolve(event)
    if (resolved.suppressed) {
      return { planned: 0, sent: 0, failed: 0, suppressedReason: resolved.reason ?? '被抑制' }
    }
    let sent = 0
    let failed = 0
    const notified = new Map<string, string | null>()
    for (const plan of resolved.plans) {
      if (plan.repeatIntervalSeconds !== null
        && plan.repeatIntervalSeconds !== undefined
        && !await this.alarms.dueForRepeat(
          plan.eventId,
          plan.repeatIntervalSeconds,
          event.tenantId ?? null,
        )) {
        continue
      }
      const id = await this.store.insertDelivery(plan, event.tenantId ?? null)
      if (!validDeliveryId(id)) continue
      const result = await this.safeSend(plan, event.tenantId ?? null)
      if (result.ok) {
        await this.store.markDeliverySent(id, result.externalId ?? '')
        notified.set(plan.eventId, event.tenantId ?? null)
        sent += 1
      } else {
        await this.store.markDeliveryFailed(id, result.error ?? '发送失败')
        failed += 1
      }
    }
    await this.markNotified(notified)
    return {
      planned: resolved.plans.length,
      sent,
      failed,
      suppressedReason: null,
    }
  }

  /**
   * 对已解析的投递计划直接派发。
   *
   * 只供包内测试与受信调用方使用；HTTP `/dispatch` 不再接受外部提交的
   * `plans`，否则任意收件人与正文都能绕过策略解析被发送。
   */
  async dispatchPlans(
    plans: readonly DeliveryPlan[],
    tenantId: string | null,
  ): Promise<DispatchSummary> {
    let sent = 0
    let failed = 0
    const notified = new Map<string, string | null>()
    for (const plan of plans) {
      const id = await this.store.insertDelivery(plan, tenantId)
      if (!validDeliveryId(id)) continue
      const result = await this.safeSend(plan, tenantId)
      if (result.ok) {
        await this.store.markDeliverySent(id, result.externalId ?? '')
        notified.set(plan.eventId, tenantId)
        sent += 1
      } else {
        await this.store.markDeliveryFailed(id, result.error ?? '发送失败')
        failed += 1
      }
    }
    await this.markNotified(notified)
    return { planned: plans.length, sent, failed, suppressedReason: null }
  }

  async retryPending(tenantId: string | null, limit = 100): Promise<RetrySummary> {
    const pending = await this.store.pendingPlans(tenantId, limit)
    let retried = 0
    let abandoned = 0
    const notified = new Map<string, string | null>()
    for (const { id, tenantId, plan, attempts } of pending) {
      if (attempts >= MAX_ATTEMPTS) {
        await this.store.markDeliveryFailed(id, `重试超过 ${MAX_ATTEMPTS} 次，已放弃`)
        abandoned += 1
        continue
      }
      const result = await this.safeSend(plan, tenantId)
      if (result.ok) {
        await this.store.markDeliverySent(id, result.externalId ?? '')
        notified.set(plan.eventId, tenantId)
      } else {
        await this.store.markDeliveryRetrying(id, result.error ?? '重试发送失败')
      }
      // 冻结 JVM `RetrySummary.retried` 统计所有未超过上限的尝试，不论成功失败；
      // 成功只影响回执状态与告警 last_notified_at，不能从重试计数里消失。
      retried += 1
    }
    await this.markNotified(notified)
    return { retried, abandoned }
  }

  /**
   * 扫描一个租户的 ACTIVE 告警，只发送策略明确配置了 repeatIntervalSeconds 且已到期的计划。
   *
   * 候选事件从告警行重建，用于通知模板的字段在创建时已落入告警表；没有重复间隔的策略
   * 会在过滤阶段排除，避免周期任务把首次告警重新发送一遍。
   */
  async dispatchDueRepeats(
    tenantId: string | null,
    limit = 100,
    onError?: (error: unknown, eventId: string) => void,
  ): Promise<RepeatDispatchSummary> {
    const cursorKey = tenantId ?? ''
    const events = await this.alarms.repeatNotificationEvents(
      tenantId,
      limit,
      this.repeatCursors.get(cursorKey) ?? null,
    )
    if (events.length === 0) this.repeatCursors.delete(cursorKey)
    else this.repeatCursors.set(cursorKey, events[events.length - 1]!.eventId)
    let planned = 0
    let sent = 0
    let failed = 0
    for (const event of events) {
      try {
        const resolved = await this.resolveService.resolve(event)
        if (resolved.suppressed) continue
        const duePlans: DeliveryPlan[] = []
        for (const plan of resolved.plans) {
          if (plan.repeatIntervalSeconds === null || plan.repeatIntervalSeconds === undefined) continue
          if (!await this.alarms.dueForRepeat(
            event.eventId,
            plan.repeatIntervalSeconds,
            tenantId,
          )) continue
          duePlans.push(plan)
        }
        if (duePlans.length === 0) continue
        const summary = await this.dispatchPlans(duePlans, tenantId)
        planned += summary.planned
        sent += summary.sent
        failed += summary.failed
      } catch (error) {
        // 单条候选失败不能阻断同一租户后续 ACTIVE 告警的重复提醒。
        failed += 1
        onError?.(error, event.eventId)
      }
    }
    return { scanned: events.length, planned, sent, failed }
  }

  /** 派发成功后回写告警 `last_notified_at`，按 eventId 去重（同一告警多渠道只写一次）。 */
  private async markNotified(eventTenants: ReadonlyMap<string, string | null>): Promise<void> {
    for (const [eventId, tenantId] of eventTenants) {
      await this.alarms.markNotified(eventId, tenantId)
    }
  }

  private async safeSend(plan: DeliveryPlan, tenantId: string | null): Promise<SendResult> {
    try {
      return await this.sender.send(plan, tenantId)
    } catch (error) {
      return {
        ok: false,
        externalId: null,
        error: `发送异常：${error instanceof Error ? error.message : '未知错误'}`,
      }
    }
  }
}

/** 回执必须先得到正十进制主键；没有主键时发送会绕过持久回执，和 JVM 一样跳过。 */
function validDeliveryId(id: string): boolean {
  return /^[1-9]\d*$/.test(id)
}
