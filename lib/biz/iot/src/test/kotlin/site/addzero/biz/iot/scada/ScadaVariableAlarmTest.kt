package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import kotlin.test.*

/** 报警限校验与实时判定是纯函数：这里验证阈值顺序、量程相容与回差行为。 */
class ScadaVariableAlarmTest {
    @Test
    fun `报警限校验顺序量程与类型`() {
        fun variable(vararg alarm: Pair<String, Any?>): Map<String, Any?> =
            mapOf("type" to "number", "source" to "INTERNAL", "value" to 1L, "alarm" to mapOf(*alarm))

        validateVariableAlarm(variable("lolo" to 0, "lo" to 10, "hi" to 90, "hihi" to 100), "number")
        validateVariableAlarm(variable("level" to "CRITICAL", "hi" to 90, "deadband" to 1), "number")

        val order = assertFailsWith<ValidationException> { validateVariableAlarm(variable("hi" to 10, "hihi" to 5), "number") }
        assertContains(order.message.orEmpty(), "报警限顺序")
        val lowOrder = assertFailsWith<ValidationException> { validateVariableAlarm(variable("lolo" to 20, "lo" to 10), "number") }
        assertContains(lowOrder.message.orEmpty(), "报警限顺序")
        val level = assertFailsWith<ValidationException> { validateVariableAlarm(variable("level" to "HIGH", "hi" to 1), "number") }
        assertContains(level.message.orEmpty(), "WARN、ALARM 或 CRITICAL")
        val text = assertFailsWith<ValidationException> { validateVariableAlarm(mapOf("type" to "string", "source" to "INTERNAL", "value" to "运行", "alarm" to mapOf("hi" to 1)), "string") }
        assertContains(text.message.orEmpty(), "只有数值变量可以配置报警限")
        val outside = assertFailsWith<ValidationException> {
            validateVariableAlarm(mapOf("type" to "number", "source" to "INTERNAL", "value" to 1L, "engineering" to mapOf("rangeMin" to 0, "rangeMax" to 50), "alarm" to mapOf("hi" to 90)), "number")
        }
        assertContains(outside.message.orEmpty(), "高于量程上限")
        val unknown = assertFailsWith<ValidationException> { validateVariableAlarm(variable("high" to 1), "number") }
        assertContains(unknown.message.orEmpty(), "只支持报警等级、报警死区与四个限值")
        val badBound = assertFailsWith<ValidationException> { validateVariableAlarm(variable("hi" to "很高"), "number") }
        assertContains(badBound.message.orEmpty(), "应为数值")
    }

    @Test
    fun `实时报警按阈值判定并支持死区回差`() {
        val config = alarmConfig(mapOf("alarm" to mapOf("level" to "ALARM", "lo" to 10, "hi" to 90, "deadband" to 2)))
        assertTrue(config.configured)
        assertEquals(ScadaAlarmState("NORMAL", null, null), evaluateAlarm(50, "GOOD", config, null))
        assertEquals(ScadaAlarmState("HI", 90.0, "ALARM"), evaluateAlarm(95, "GOOD", config, null))
        assertEquals(ScadaAlarmState("LO", 10.0, "ALARM"), evaluateAlarm(5, "GOOD", config, null))
        // 已报警时用死区放宽回差：95 → 89 仍在报警（89 > 88），88 以下才复位。
        assertEquals("HI", evaluateAlarm(89, "GOOD", config, "HI").state)
        assertEquals("NORMAL", evaluateAlarm(88, "GOOD", config, "HI").state)
        assertEquals("LO", evaluateAlarm(11, "GOOD", config, "LO").state)
        assertEquals("NORMAL", evaluateAlarm(12, "GOOD", config, "LO").state)
        // 坏质量或非数值不产生报警，交由质量字段表达。
        assertEquals("NORMAL", evaluateAlarm(95, "BAD", config, null).state)
        assertEquals("NORMAL", evaluateAlarm(null, "GOOD", config, null).state)
        assertEquals("NORMAL", evaluateAlarm("运行", "GOOD", config, null).state)
        // 高高限与低低限优先于普通限值。
        val critical = alarmConfig(mapOf("alarm" to mapOf("lolo" to 0, "lo" to 10, "hi" to 90, "hihi" to 100)))
        assertEquals("HIHI", evaluateAlarm(120, "GOOD", critical, null).state)
        assertEquals("LOLO", evaluateAlarm(-5, "GOOD", critical, null).state)
        assertFalse(alarmConfig(mapOf("type" to "number")).configured)
    }
}
