package site.addzero.biz.iot.alarm.notify

import org.koin.core.annotation.Single
import site.addzero.biz.iot.alarm.notify.NotifyChannelSender.SendResult

/**
 * 通知投递执行器：通知层的发送闭环。
 *
 * 流程：resolve → 逐条写 PENDING 回执 → 调渠道发送 → 更新 SENT/FAILED；
 * 失败保留错误信息并有界重试（由 retryPending 驱动），超过上限转明确失败，不无限重试。
 * 幂等：同一 event 的同一 (channel, recipient) 只登记一次，避免重复投递。
 */
@Single
class NotificationDispatcher(
    private val service: NotifyPolicyService,
    private val store: NotifyPolicyStore,
    private val sender: NotifyChannelSender,
) {
    /** 处理一条检测层事件：解析策略并投递。返回解析与投递概况。 */
    fun dispatch(event: NotifyEvent): DispatchSummary {
        val resolved = service.resolve(event)
        if (resolved.suppressed) {
            return DispatchSummary(0, 0, 0, resolved.reason)
        }
        var sent = 0
        var failed = 0
        for (plan in resolved.plans) {
            val deliveryId = store.insertDelivery(plan)
            if (deliveryId <= 0) continue
            val result = safeSend(plan)
            if (result.ok) {
                store.markDeliverySent(deliveryId, result.externalId)
                sent++
            } else {
                store.markDeliveryFailed(deliveryId, result.error ?: "发送失败")
                failed++
            }
        }
        return DispatchSummary(resolved.plans.size, sent, failed, null)
    }

    /** 重试尚未完成的投递：真实重发并更新回执；超过上限的标记永久失败。 */
    fun retryPending(limit: Int = 100): RetrySummary {
        var retried = 0
        var abandoned = 0
        for (pending in store.pendingPlans(limit)) {
            if (pending.attempts >= MAX_ATTEMPTS) {
                store.markDeliveryFailed(pending.deliveryId, "重试超过 $MAX_ATTEMPTS 次，已放弃")
                abandoned++
                continue
            }
            val result = safeSend(pending.plan)
            if (result.ok) {
                store.markDeliverySent(pending.deliveryId, result.externalId)
            } else {
                store.markDeliveryRetrying(pending.deliveryId, result.error ?: "重试发送失败")
            }
            retried++
        }
        return RetrySummary(retried, abandoned)
    }

    private fun safeSend(plan: DeliveryPlan): SendResult = runCatching { sender.send(plan) }
        .getOrElse { SendResult.failed("发送异常：${it.message ?: "未知错误"}") }

    data class DispatchSummary(
        val planned: Int,
        val sent: Int,
        val failed: Int,
        val suppressedReason: String?,
    )

    data class RetrySummary(val retried: Int, val abandoned: Int)

    companion object {
        const val MAX_ATTEMPTS = 5
    }
}
