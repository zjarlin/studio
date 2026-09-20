package site.addzero.biz.iot.repair
import site.addzero.iot.driver.*

import site.addzero.biz.iot.repair.task.service.impl.IotRepairNotificationPublisherImpl



import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.iot.repair.generated.entity.*
import site.addzero.biz.iot.repair.task.generated.entity.*
import site.addzero.biz.iot.device.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.biz.system.message.generated.dto.NotifyMessagePublishInput
import site.addzero.biz.system.message.NotifyMessagePublisher
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.RequestCallContextProvider
import kotlinx.coroutines.runBlocking
import java.time.LocalDateTime

class IotRepairNotificationPublisherTest {
    @Test
    fun `maps repair task into template notification`() = runBlocking {
        val messagePublisher = RecordingNotifyMessagePublisher()
        val callContextProvider = RequestCallContextProvider()
        val publisher = IotRepairNotificationPublisherImpl(messagePublisher, callContextProvider)
        val context = CallContext(
            principal = LoginPrincipal(7, 1, 9, emptySet(), emptySet()),
        )
        val task = repairTask(reportUser = SystemUser {
            id = 5
            username = "reporter"
            nickname = "上报人"
            realname = null
        })

        val messageId = callContextProvider.withCallContext(context.principal) {
            publisher.publish(
                task = task,
                status = IotWorkOrderStatus.COMPLETED,
                actionText = "维修任务状态变更",
                handleContent = "更换接触器",
                handleTime = LocalDateTime.of(2026, 7, 30, 14, 5, 6),
                operatorName = "维修员",
                dispatcherName = "调度员",
            )
        }

        assertEquals(101L, messageId)
        val command = messagePublisher.commands.single()
        assertEquals(5L, command.userId)
        assertEquals("repair", command.templateCode)
        assertEquals(21L, command.sourceId)
        assertEquals("维修任务状态变更", command.title)
        assertEquals(7L, command.actorUserId)
        assertEquals(9L, command.tenantId)
        assertEquals("2", command.templateParams["status"])
        assertEquals("已完成", command.templateParams["statusText"])
        assertEquals("WO-11", command.templateParams["taskText"])
        assertEquals("2026-07-30 14:05:06", command.templateParams["handleTime"])
        assertEquals("更换接触器", command.templateParams["handleContent"])
        assertEquals("\n处理内容：更换接触器", command.templateParams["contentText"])
        assertEquals("泵房异响", command.templateParams["faultDescription"])
        assertEquals("维修员", command.templateParams["operatorName"])
        assertEquals("调度员", command.templateParams["dispatcherName"])
        assertEquals("上报人", command.templateParams["reporterName"])
    }

    @Test
    fun `does not publish when malfunction has no reporter`() = runBlocking {
        val messagePublisher = RecordingNotifyMessagePublisher()
        val callContextProvider = RequestCallContextProvider()
        val publisher = IotRepairNotificationPublisherImpl(messagePublisher, callContextProvider)

        val messageId = callContextProvider.withCallContext(principal = null, visitTenantId = 9) {
            publisher.publish(
                task = repairTask(reportUser = null),
                status = IotWorkOrderStatus.PENDING,
                actionText = "创建维修任务",
                handleContent = null,
                handleTime = LocalDateTime.of(2026, 7, 30, 14, 5, 6),
                operatorName = null,
                dispatcherName = null,
            )
        }

        assertNull(messageId)
        assertEquals(emptyList<NotifyMessagePublishInput>(), messagePublisher.commands)
    }

    private fun repairTask(reportUser: SystemUser?): IotRepairTask = IotRepairTask {
        id = 21
        creatorId = 3
        malfunction = IotMalfunction {
            id = 11
            orderNo = "WO-11"
            faultType = "motor"
            faultLocation = "泵房"
            urgentStatus = "high"
            faultDescription = "泵房异响"
            device = IotDevice {
                id = 31
                name = "1 号水泵"
            }
            this.reportUser = reportUser
        }
    }
}

private class RecordingNotifyMessagePublisher : NotifyMessagePublisher {
    val commands = mutableListOf<NotifyMessagePublishInput>()

    override fun publishInCurrentTransaction(command: NotifyMessagePublishInput): Long {
        commands += command
        return 101
    }
}
