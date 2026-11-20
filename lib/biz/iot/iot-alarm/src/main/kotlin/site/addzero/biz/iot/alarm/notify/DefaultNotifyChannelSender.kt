package site.addzero.biz.iot.alarm.notify

import org.koin.core.annotation.Single
import site.addzero.biz.system.message.NotifyMessagePublisher
import site.addzero.biz.system.message.generated.dto.NotifyMessagePublishInput

/**
 * 默认通知发送器：
 * - 站内信（IN_APP）：经 [NotifyMessagePublisher] 真实落站内消息（iot-contracts 已导出 system/message）。
 * - WebSocket（WEB_SOCKET）：弹窗由告警事件的实时广播承载，这里返回成功表示已交给实时通道；
 *   真正的弹窗由规则引擎 CREATE_ALARM 发布的 IotAlarmEvent 驱动（见 AlarmNotificationHost）。
 * - 短信 / 邮件：本模块未依赖对应系统模块，返回明确失败并提示宿主装配真实实现。
 *
 * 需要短信/邮件真实投递时，宿主实现 [NotifyChannelSender] 并以 @Single(binds=[NotifyChannelSender::class])
 * 覆盖本默认绑定。失败一定留痕，不静默吞掉。
 */
@Single(binds = [NotifyChannelSender::class])
class DefaultNotifyChannelSender(
    private val notifyPublisher: NotifyMessagePublisher? = null,
) : NotifyChannelSender {
    override fun send(plan: DeliveryPlan): NotifyChannelSender.SendResult = when (plan.channel) {
        NotifyChannels.IN_APP -> sendInApp(plan)
        NotifyChannels.WEB_SOCKET -> NotifyChannelSender.SendResult.ok("ws:${plan.eventId}")
        NotifyChannels.SMS -> NotifyChannelSender.SendResult.failed("短信渠道未装配：宿主需实现 NotifyChannelSender 的短信发送")
        NotifyChannels.MAIL -> NotifyChannelSender.SendResult.failed("邮件渠道未装配：宿主需实现 NotifyChannelSender 的邮件发送")
        else -> NotifyChannelSender.SendResult.failed("未知渠道：${plan.channel}")
    }

    private fun sendInApp(plan: DeliveryPlan): NotifyChannelSender.SendResult {
        val publisher = notifyPublisher
            ?: return NotifyChannelSender.SendResult.failed("站内信发布器未装配")
        val userId = plan.recipient.toLongOrNull()
            ?: return NotifyChannelSender.SendResult.failed("站内信收件人不是有效用户编号：${plan.recipient.take(40)}")
        val id = runCatching {
            publisher.publishInCurrentTransaction(
                NotifyMessagePublishInput(
                    userId = userId,
                    templateCode = "alarm_notify",
                    sourceId = plan.policyId,
                    title = "告警通知",
                    templateParams = mapOf("content" to plan.message),
                    actorUserId = null,
                    tenantId = plan.tenantId,
                ),
            )
        }.getOrElse { return NotifyChannelSender.SendResult.failed("站内信发布失败：${it.message ?: "未知错误"}") }
        return NotifyChannelSender.SendResult.ok(id.toString())
    }
}
