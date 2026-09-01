package site.addzero.biz.system.sms

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class SmsCodeSceneTest {
    @Test
    fun `maps legacy admin scenes to templates and user type`() {
        assertEquals("admin-sms-login", SmsCodeScene.fromValue(21)?.templateCode)
        assertEquals("admin-sms-register", SmsCodeScene.fromValue(22)?.templateCode)
        assertEquals("admin-reset-password", SmsCodeScene.fromValue(23)?.templateCode)
        assertEquals(2, SmsCodeScene.fromValue(21)?.userType)
        assertNull(SmsCodeScene.fromValue(24))
    }
}
