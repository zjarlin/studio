package site.addzero.biz.iot.maintenance
import site.addzero.iot.driver.*

import site.addzero.biz.iot.maintenance.task.service.impl.IotMaintenanceNotificationPublisherImpl



import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.iot.maintenance.generated.entity.*
import site.addzero.biz.iot.maintenance.task.generated.entity.*
import site.addzero.biz.iot.device.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.biz.system.message.RoleMessagePublisher
import site.addzero.biz.system.message.generated.dto.RoleMessagePublishCommand
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.RequestCallContextProvider
import kotlinx.coroutines.runBlocking
import java.time.LocalDateTime

class IotMaintenanceNotificationPublisherTest {
    @Test
    fun `maps completed task into tenant role message`() = runBlocking {
        val roleMessagePublisher = RecordingRoleMessagePublisher()
        val callContextProvider = RequestCallContextProvider()
        val publisher = IotMaintenanceNotificationPublisherImpl(roleMessagePublisher, callContextProvider)
        val task = completedTask()
        val context = CallContext(
            principal = LoginPrincipal(7, 1, null, emptySet(), emptySet()),
        )

        val recipientCount = callContextProvider.withCallContext(context.principal) {
            publisher.publish(
                task = task,
                actionText = "保养任务已完成",
                maintenanceTypeText = "定期保养",
            )
        }

        assertEquals(2, recipientCount)
        val command = roleMessagePublisher.commands.single()
        assertEquals(listOf("wsryjs", "super_admin"), command.roleCodes)
        assertEquals("maintenance", command.type)
        assertEquals(21L, command.sourceId)
        assertEquals("保养任务已完成", command.title)
        assertEquals(
            "保养任务 BYRW-20260730-0001（1 号水泵）保养任务已完成，当前状态：已完成，计划时间：2026-07-30 10:00:00",
            command.content,
        )
        assertEquals(7L, command.actorUserId)
        assertEquals(9L, command.tenantId)
        assertEquals("2", command.params["status"])
        assertEquals("已完成", command.params["statusText"])
        assertEquals("定期保养", command.params["maintenanceTypeText"])
        assertEquals(31L, command.params["deviceId"])
        assertEquals(7L, command.params["startedById"])
        assertEquals(8L, command.params["completedById"])
        assertEquals(3600L, command.params["durationSeconds"])
    }

    private fun completedTask(): IotMaintenanceTask = IotMaintenanceTask {
        id = 21
        tenantId = 9
        orderNo = "BYRW-20260730-0001"
        workOrderStatus = IotWorkOrderStatus.COMPLETED
        plannedTime = LocalDateTime.of(2026, 7, 30, 10, 0)
        startTime = LocalDateTime.of(2026, 7, 30, 10, 5)
        completeTime = LocalDateTime.of(2026, 7, 30, 11, 5)
        handlerName = "张三"
        startedBy = SystemUser { id = 7 }
        completedBy = SystemUser { id = 8 }
        maintenanceResult = "保养完成"
        durationSeconds = 3600
        device = IotDevice {
            id = 31
            name = "1 号水泵"
        }
        maintenancePlan = IotMaintenancePlan {
            id = 11
            maintenanceType = "REGULAR_MAINTENANCE"
        }
    }
}

private class RecordingRoleMessagePublisher : RoleMessagePublisher {
    val commands = mutableListOf<RoleMessagePublishCommand>()

    override fun publishInCurrentTransaction(command: RoleMessagePublishCommand): Int {
        commands += command
        return 2
    }
}
