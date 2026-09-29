package site.addzero.biz.iot.device
import site.addzero.iot.driver.*

import site.addzero.biz.iot.device.generated.dto.IotDeviceImportCompletedNotification

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.core.AuthorizationException

class IotDeviceImportCompletionTest {
    @Test
    fun `creates device import notification from current call context`() {
        val notification = iotDeviceImportCompletedNotification(
            operatorUserId = 7L,
            tenantId = 9L,
            importedDeviceCount = 3,
            updateSupport = false,
        )

        assertEquals(7L, notification.operatorUserId)
        assertEquals(9L, notification.tenantId)
        assertEquals("设备导入完成", notification.title)
        assertEquals("设备导入成功，共处理 3 台设备。", notification.content)
        assertEquals(
            mapOf("importedDeviceCount" to "3", "updateSupport" to "false"),
            notification.params,
        )
    }

    @Test
    fun `maps update mode notification to notice entity`() {
        val message = IotDeviceImportCompletedNotification(
            operatorUserId = 7L,
            tenantId = 9L,
            importedDeviceCount = 2,
            updateSupport = true,
        ).toUserMessage()

        assertEquals(7L, message.user?.id)
        assertEquals(9L, message.tenantId)
        assertEquals("notice", message.type)
        assertNull(message.sourceId)
        assertNull(message.urgentStatus)
        assertEquals("设备导入完成", message.title)
        assertEquals("设备导入成功，共处理 2 台设备，已允许更新已有设备。", message.content)
        assertEquals(
            mapOf("importedDeviceCount" to "2", "updateSupport" to "true"),
            message.params,
        )
        assertNull(message.readTime)
        assertEquals(7L, message.creator?.id)
        assertEquals(7L, message.updater?.id)
    }

    @Test
    fun `requires authenticated operator for device import notification`() {
        assertThrows(AuthorizationException::class.java) {
            iotDeviceImportCompletedNotification(
                operatorUserId = null,
                tenantId = 9L,
                importedDeviceCount = 1,
                updateSupport = false,
            )
        }
    }
}
