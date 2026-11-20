package site.addzero.biz.iot.alarm.notify

import java.time.Instant

/** 渠道编码，与字典 iot_alert_receive_type 对齐。 */
object NotifyChannels {
    const val SMS = 1
    const val MAIL = 2
    const val IN_APP = 3
    const val WEB_SOCKET = 4

    val ALL = setOf(SMS, MAIL, IN_APP, WEB_SOCKET)
}

/**
 * 触发通知的事件快照。检测层（规则引擎 CREATE_ALARM / SCADA 告警）只产出这个结构，
 * 不决定收件人、渠道与消息正文；这些内容由通知策略解析。
 *
 * [labels] 用于策略匹配与抑制（如 deviceId / areaId / ruleCode / level）；
 * [variables] 用于消息模板渲染（如 deviceName / metricName / metricValue）。
 */
data class NotifyEvent(
    val eventId: String,
    val tenantId: Long?,
    val level: Int,
    val labels: Map<String, String>,
    val variables: Map<String, Any?>,
    val occurredAt: Instant = Instant.now(),
)

/** 通知策略：从 match_conditions 匹配事件，level 决定渠道组合。 */
data class NotifyPolicy(
    val id: Long,
    val tenantId: Long?,
    val name: String,
    val status: Int,
    val matchConditions: Map<String, Any?>,
    val effectiveWindow: Map<String, Any?>?,
    val repeatIntervalSeconds: Long?,
    val escalationPolicyId: Long?,
    val channels: List<NotifyPolicyChannel>,
)

/** 级别→渠道→模板。 */
data class NotifyPolicyChannel(
    val id: Long,
    val level: Int,
    val channel: Int,
    val templateCode: String?,
)

/** 通知组成员：用户或角色，可指定渠道与联系方式覆盖。 */
data class NotifyGroupMember(
    val memberType: String,
    val memberId: Long,
    val channel: Int?,
    val contactOverride: String?,
)

/** 一条待投递计划：策略解析结果，交给 NotificationDispatcher 执行。 */
data class DeliveryPlan(
    val eventId: String,
    val tenantId: Long?,
    val policyId: Long,
    val level: Int,
    val channel: Int,
    val recipient: String,
    val message: String,
    val repeatIntervalSeconds: Long?,
)

/** 投递计划 + 静默/抑制判定结果。 */
data class ResolveResult(
    val plans: List<DeliveryPlan>,
    val suppressed: Boolean,
    val reason: String?,
)
