package site.addzero.biz.system.message

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import site.addzero.biz.system.user.generated.dto.UserImportCompletedNotification

class UserImportCompletionPublisherTest {
    @Test
    fun `maps user import completion to notice entity`() {
        val message = UserImportCompletedNotification(
            operatorUserId = 7L,
            tenantId = 9L,
            importedUserCount = 3,
            updateSupport = true,
        ).toUserMessage()

        assertEquals(7L, message.user?.id)
        assertEquals(9L, message.tenantId)
        assertEquals("notice", message.type)
        assertNull(message.sourceId)
        assertNull(message.urgentStatus)
        assertEquals("用户导入完成", message.title)
        assertEquals("用户导入成功，共处理 3 名用户，已允许更新已有用户。", message.content)
        assertEquals(
            mapOf("importedUserCount" to "3", "updateSupport" to "true"),
            message.params,
        )
        assertNull(message.readTime)
        assertEquals(7L, message.creator?.id)
        assertEquals(7L, message.updater?.id)
    }
}
