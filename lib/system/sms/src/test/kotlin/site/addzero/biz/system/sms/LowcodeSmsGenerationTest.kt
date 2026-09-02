package site.addzero.biz.system.sms


import site.addzero.biz.system.sms.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.createResponseFetcher

class LowcodeSmsGenerationTest {
    @Test
    fun `generates SMS CRUD and protects channel secrets`() {
        val channel = runtimeModelContract("smsChannel")
        val template = runtimeModelContract("smsTemplate")
        val log = runtimeModelContract("smsLog")

        assertEquals("/system/sms-channel", channel.path)
        assertFalse("SIMPLE_LIST" in channel.enabledOperations)
        assertEquals(listOf("apiKey", "apiSecret"), channel.excludePaths)
        assertEquals("/system/sms-template", template.path)
        assertTrue("channel.*" in template.fetchPaths)
        assertEquals("/system/sms-log", log.path)
        assertTrue("template.channel.*" in log.fetchPaths)
        assertFalse("apiSecret" in log.createResponseFetcher(SmsLog::class).toString())
    }
}
