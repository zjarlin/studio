package site.addzero.biz.iot.rule
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LowcodeIotRuleGenerationTest {
    @Test
    fun `generates rule engine REST contract from model`() {
        val rule = runtimeModelContract("iotRule")

        assertEquals("/iot/rule-engine", rule.path)
        assertEquals("IoT 规则引擎规则。", rule.modelDescription)
        assertTrue("CREATE" in rule.enabledOperations)
        assertTrue("PAGE" in rule.enabledOperations)
        assertTrue(rule.queryFields.any { field -> field.parameterName == "ruleName" && field.operator == "LIKE" })
        assertTrue(rule.queryFields.any { field -> field.parameterName == "status" && field.operator == "EQ" })
        assertTrue(rule.properties.any { property -> property.name == "triggerWhen" })
    }

    @Test
    fun `generates scene rule CRUD from frontend contract metadata`() {
        val rule = runtimeModelContract("iotSceneRule")
        val properties = rule.properties.associateBy { property -> property.name }

        assertEquals("/iot/scene-rule", rule.path)
        assertTrue(
            setOf("CREATE", "UPDATE", "DELETE", "GET", "PAGE", "SIMPLE_LIST")
                .all(rule.enabledOperations::contains),
        )
        assertEquals("array", properties.getValue("triggers").type)
        assertEquals("object", properties.getValue("triggers").arrayItemType)
        assertEquals("array", properties.getValue("actions").type)
        assertEquals("date-time", properties.getValue("lastTriggerTime").format)
        assertEquals(
            setOf("name", "status", "createTime"),
            rule.queryFields.mapTo(linkedSetOf()) { field -> field.parameterName },
        )
    }
}
