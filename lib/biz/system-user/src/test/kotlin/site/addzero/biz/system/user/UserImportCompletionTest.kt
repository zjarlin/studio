package site.addzero.biz.system.user

import site.addzero.biz.system.user.generated.dto.UserImportCompletedNotification
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.core.AuthorizationException

class UserImportCompletionTest {
    @Test
    fun `creates import notification from current call context`() {
        val notification = userImportCompletedNotification(
            operatorUserId = 7L,
            tenantId = 9L,
            importedUserCount = 3,
            updateSupport = false,
        )

        assertEquals(7L, notification.operatorUserId)
        assertEquals(9L, notification.tenantId)
        assertEquals("用户导入完成", notification.title)
        assertEquals("用户导入成功，共处理 3 名用户。", notification.content)
        assertEquals(
            mapOf("importedUserCount" to "3", "updateSupport" to "false"),
            notification.params,
        )
    }

    @Test
    fun `describes update mode in import notification`() {
        val notification = UserImportCompletedNotification(
            operatorUserId = 7L,
            tenantId = 9L,
            importedUserCount = 2,
            updateSupport = true,
        )

        assertEquals("用户导入成功，共处理 2 名用户，已允许更新已有用户。", notification.content)
        assertEquals("true", notification.params.getValue("updateSupport"))
    }

    @Test
    fun `requires authenticated operator for import notification`() {
        assertThrows(AuthorizationException::class.java) {
            userImportCompletedNotification(
                operatorUserId = null,
                tenantId = 9L,
                importedUserCount = 1,
                updateSupport = false,
            )
        }
    }
}
