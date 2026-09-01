package site.addzero.biz.iot.alarm
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract

import org.junit.jupiter.api.Assertions.assertEquals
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
        assertEquals("array", properties.getValue("receiveUserIds").type)
        assertTrue("receiveUsers.nickname" in config.fetchPaths)
        assertEquals(
            setOf("name", "status", "createTime"),
            config.queryFields.mapTo(linkedSetOf()) { field -> field.parameterName },
        )
    }
}
