package site.addzero.biz.iot.alarm.notify

/**
 * 通知渠道发送端口。
 *
 * iot-alarm 不直接依赖短信/邮件模块，避免模块耦合与生成代码冲突。
 * 宿主可装配真实实现；未装配时使用 [DefaultNotifyChannelSender]，它对站内信与
 * WebSocket 走平台已有能力真实发送，对短信/邮件返回明确失败，绝不静默当作成功。
 */
interface NotifyChannelSender {
    /**
     * 发送一条通知。
     * @return 成功时返回外部回执编号（可为空），失败时返回 [SendResult.failed]。
     */
    fun send(plan: DeliveryPlan): SendResult

    data class SendResult(val ok: Boolean, val externalId: String? = null, val error: String? = null) {
        companion object {
            fun ok(externalId: String? = null) = SendResult(true, externalId, null)
            fun failed(reason: String) = SendResult(false, null, reason)
        }
    }
}
