package site.addzero.biz.system.message


import site.addzero.biz.system.message.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.createResponseFetcher

class LowcodeMessageGenerationTest {
    @Test
    fun `generates template CRUD and user message response metadata`() {
        val template = runtimeModelContract("notifyTemplate")
        val message = runtimeModelContract("userMessage")

        assertEquals("/system/notify-template", template.path)
        assertTrue("PAGE" in template.enabledOperations)
        assertEquals("/system/user-message", message.path)
        assertEquals(listOf("/system/notify-message"), message.aliasPaths)
        assertEquals(
            listOf("/system/user-message", "/system/notify-message"),
            message.paths,
        )
        assertFalse("GET" in message.enabledOperations)
        assertFalse("PAGE" in message.enabledOperations)
        assertEquals(listOf("user.password"), message.excludePaths)
        assertTrue("user.depts.name" in message.fetchPaths)

        val fetcher = message.createResponseFetcher(UserMessage::class).toString()
        assertTrue("depts" in fetcher)
        assertFalse("password" in fetcher)
    }
}
