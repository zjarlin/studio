package site.addzero.biz.iot.alarm
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LowcodeIotAlertConfigGenerationTest {
    @Test
    fun `generates alert config CRUD and association ids`() {
        val config = runtimeModelContract("iotAlertConfig")
        val properties = config.properties.associateBy { property -> property.name }

        assertEquals("/iot/alert-config", config.path)
        assertTrue(
            setOf("CREATE", "UPDATE", "DELETE", "GET", "PAGE", "SIMPLE_LIST")
                .all(config.enabledOperations::contains),
        )
        assertEquals("array", properties.getValue("receiveTypes").type)
        assertEquals("integer", properties.getValue("receiveTypes").arrayItemType)
        assertEquals("array", properties.getValue("sceneRuleIds").type)
        assertEquals("integer", properties.getValue("sceneRuleIds").arrayItemType)
        assertEquals(null, properties.getValue("sceneRuleIds").referenceTargetModelCode)
        assertFalse("sceneRules" in properties)
        assertEquals("array", properties.getValue("pushRecipientIds").type)
        assertTrue("pushRecipients.email" in config.fetchPaths)
        assertTrue("pushRecipients.mobile" in config.fetchPaths)
        assertFalse("receiveUserIds" in properties)
        assertEquals(
            setOf("name", "status", "createTime"),
            config.queryFields.mapTo(linkedSetOf()) { field -> field.parameterName },
        )
    }

    @Test
    fun `generates source independent push recipient CRUD`() {
        val recipient = runtimeModelContract("iotPushRecipient")
        val properties = recipient.properties.associateBy { property -> property.name }

        assertEquals("/iot/push-recipient", recipient.path)
        // 手机号/邮箱已放宽为选填，由前端与 PushRecipientMutationImpl 校验「至少一项非空」。
        assertEquals(true, properties.getValue("name").required)
        assertEquals(false, properties.getValue("email").required)
        assertEquals(false, properties.getValue("mobile").required)
        assertEquals(
            setOf("name", "email", "mobile", "status", "createTime"),
            recipient.queryFields.mapTo(linkedSetOf()) { field -> field.parameterName },
        )
    }
}
