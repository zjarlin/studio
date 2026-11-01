package site.addzero.biz.iot.repair.task.service.impl
import site.addzero.iot.driver.*



import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.iot.repair.generated.entity.*
import site.addzero.biz.iot.repair.task.generated.entity.*
import site.addzero.biz.iot.repair.task.generated.service.IotRepairNotificationPublisher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.biz.system.message.generated.dto.NotifyMessagePublishInput
import site.addzero.biz.system.message.NotifyMessagePublisher
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.core.CallContextProvider
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/** 通过消息中心的 `repair` 模板发布维修通知。 */
@Single
class IotRepairNotificationPublisherImpl(
    private val notifyMessagePublisher: NotifyMessagePublisher,
    private val callContextProvider: CallContextProvider,
) : IotRepairNotificationPublisher {
    override fun publish(
        task: IotRepairTask,
        status: IotWorkOrderStatus,
        actionText: String,
        handleContent: String?,
        handleTime: LocalDateTime,
        operatorName: String?,
        dispatcherName: String?,
    ): Long? {
        val context = callContextProvider.current
        val malfunction = task.malfunction ?: return null
        val reportUserId = malfunction.reportUser?.id ?: return null
        val taskText = malfunction.orderNo?.takeIf(String::isNotBlank) ?: task.id.toString()
        val params = buildMap<String, Any?> {
            put("taskId", task.id)
            put("repairTaskId", task.id)
            put("taskText", taskText)
            put("status", status.code)
            put("statusText", status.description)
            put("handleTime", handleTime.format(REPAIR_MESSAGE_TIME_FORMATTER))
            put("actionText", actionText)
            putIfNotBlank("operatorName", operatorName)
            putIfNotBlank("returnOperatorName", operatorName)
            putIfNotBlank("operatorText", operatorName?.let { name -> "\n退单人：$name" })
            putIfNotNull("dispatcherId", task.creator?.id)
            putIfNotBlank("dispatcherName", dispatcherName)
            putIfNotBlank("dispatcherText", dispatcherName?.let { name -> "\n派单人：$name" })
            putIfNotNull("malfunctionId", malfunction.id)
            putIfNotBlank("orderNo", malfunction.orderNo)
            putIfNotBlank("faultType", malfunction.faultType)
            putIfNotBlank("faultLocation", malfunction.faultLocation)
            putIfNotBlank("faultDescription", malfunction.faultDescription)
            putIfNotBlank(
                "faultDescriptionText",
                malfunction.faultDescription?.let { description -> "\n故障描述：$description" },
            )
            putIfNotBlank("urgentStatus", malfunction.urgentStatus)
            putIfNotNull("deviceId", malfunction.device?.id)
            putIfNotBlank("deviceName", malfunction.device?.name)
            putIfNotNull("reporterId", malfunction.reportUser?.id)
            putIfNotBlank("reporterName", malfunction.reportUser.displayName())
            putIfNotBlank("handleContent", handleContent)
            putIfNotBlank("contentText", handleContent?.let { content -> "\n处理内容：$content" })
        }
        val command = NotifyMessagePublishInput(
            userId = reportUserId,
            templateCode = REPAIR_MESSAGE_TEMPLATE,
            sourceId = task.id,
            title = actionText,
            templateParams = params,
            actorUserId = context.userId,
            tenantId = context.visitTenantId,
        )
        return notifyMessagePublisher.publishInCurrentTransaction(command)
    }
}

private fun MutableMap<String, Any?>.putIfNotNull(key: String, value: Long?) {
    value?.let { actual -> put(key, actual) }
}

private fun MutableMap<String, Any?>.putIfNotBlank(key: String, value: String?) {
    value?.takeIf(String::isNotBlank)?.let { actual -> put(key, actual) }
}

private fun SystemUser?.displayName(): String? {
    val user = this ?: return null
    return user.realname?.takeIf(String::isNotBlank)
        ?: user.nickname?.takeIf(String::isNotBlank)
        ?: user.username
}

private const val REPAIR_MESSAGE_TEMPLATE = "repair"
private val REPAIR_MESSAGE_TIME_FORMATTER: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
