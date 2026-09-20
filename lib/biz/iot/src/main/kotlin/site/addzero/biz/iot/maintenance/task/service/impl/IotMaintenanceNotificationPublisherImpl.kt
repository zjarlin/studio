package site.addzero.biz.iot.maintenance.task.service.impl
import site.addzero.iot.driver.*


import site.addzero.biz.iot.maintenance.generated.entity.*
import site.addzero.biz.iot.maintenance.generated.service.IOT_MAINTENANCE_PLAN_NOT_EXISTS
import site.addzero.biz.iot.maintenance.task.generated.entity.*
import site.addzero.biz.iot.maintenance.task.generated.service.IotMaintenanceNotificationPublisher
import org.koin.core.annotation.Single
import site.addzero.biz.system.message.RoleMessagePublisher
import site.addzero.biz.system.message.generated.dto.RoleMessagePublishCommand
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import java.time.format.DateTimeFormatter

/** 向租户内保养人员和管理员发布任务消息。 */
@Single
class IotMaintenanceNotificationPublisherImpl(
    private val roleMessagePublisher: RoleMessagePublisher,
    private val callContextProvider: CallContextProvider,
) : IotMaintenanceNotificationPublisher {
    override fun publish(
        task: IotMaintenanceTask,
        actionText: String,
        maintenanceTypeText: String?,
    ): Int {
        val context = callContextProvider.current
        val statusText = task.workOrderStatus?.description ?: UNKNOWN_STATUS_TEXT
        val taskText = task.orderNo?.takeIf(String::isNotBlank) ?: task.id.toString()
        val deviceText = task.device?.name?.takeIf(String::isNotBlank) ?: UNKNOWN_DEVICE_TEXT
        val maintenancePlan = task.maintenancePlan
            ?: throw BusinessException(IOT_MAINTENANCE_PLAN_NOT_EXISTS, "IoT 保养计划不存在")
        val plannedTimeText = task.plannedTime.format(MAINTENANCE_MESSAGE_TIME_FORMATTER)
        val params = buildMap<String, Any?> {
            put("taskId", task.id)
            put("maintenanceTaskId", task.id)
            put("orderNo", task.orderNo)
            put("actionText", actionText)
            put("status", task.workOrderStatus?.code)
            put("statusText", task.workOrderStatus?.description)
            put("plannedTime", plannedTimeText)
            put("startTime", task.startTime?.format(MAINTENANCE_MESSAGE_TIME_FORMATTER))
            put("completeTime", task.completeTime?.format(MAINTENANCE_MESSAGE_TIME_FORMATTER))
            put("maintenancePlanId", maintenancePlan.id)
            put("maintenanceType", maintenancePlan.maintenanceType)
            put("maintenanceTypeText", maintenanceTypeText)
            put("deviceId", task.device?.id)
            put("deviceName", task.device?.name)
            put("handlerName", task.handlerName)
            put("startedById", task.startedBy?.id)
            put("completedById", task.completedBy?.id)
            put("maintenanceResult", task.maintenanceResult)
            put("durationSeconds", task.durationSeconds)
        }
        val content = "保养任务 $taskText（$deviceText）$actionText，当前状态：$statusText，计划时间：$plannedTimeText"
        val command = RoleMessagePublishCommand(
            roleCodes = MAINTENANCE_ROLE_CODES,
            type = MAINTENANCE_MESSAGE_TYPE,
            sourceId = task.id,
            title = actionText,
            content = content,
            params = params,
            urgentStatus = null,
            actorUserId = context.userId,
            tenantId = task.tenantId ?: context.visitTenantId,
        )
        return roleMessagePublisher.publishInCurrentTransaction(command)
    }
}

private const val MAINTENANCE_MESSAGE_TYPE = "maintenance"
private const val UNKNOWN_STATUS_TEXT = "未知状态"
private const val UNKNOWN_DEVICE_TEXT = "未知设备"
private val MAINTENANCE_ROLE_CODES = listOf("wsryjs", "super_admin")
private val MAINTENANCE_MESSAGE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
