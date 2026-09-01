package site.addzero.biz.system.message

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.message.generated.dto.MessageTabOutput
import site.addzero.biz.system.message.generated.service.buildMessageTabs

class MessageTabsTest {
    @Test
    fun `keeps message type visible after all messages are read`() {
        val tabs = buildMessageTabs(
            configuredTypes = listOf("notice", "repair", "maintenance"),
            existingTypes = setOf("notice", "repair"),
            unreadByType = mapOf("notice" to 2L),
            superAdmin = false,
        )

        assertEquals(
            listOf(
                MessageTabOutput("all", 2L),
                MessageTabOutput("notice", 2L),
                MessageTabOutput("repair", 0L),
            ),
            tabs,
        )
    }

    @Test
    fun `shows every configured type to super administrator`() {
        val tabs = buildMessageTabs(
            configuredTypes = listOf("notice", "repair", "maintenance"),
            existingTypes = emptySet(),
            unreadByType = emptyMap(),
            superAdmin = true,
        )

        assertEquals(
            listOf(
                MessageTabOutput("all", 0L),
                MessageTabOutput("notice", 0L),
                MessageTabOutput("repair", 0L),
                MessageTabOutput("maintenance", 0L),
            ),
            tabs,
        )
    }
}
