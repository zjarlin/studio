package site.addzero.biz.system.agent.definition

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.definition.service.impl.normalized
import site.addzero.biz.system.agent.definition.structured.AgentStructuredOutput
import site.addzero.platform.core.ValidationException
import kotlin.test.assertFailsWith

class AgentDefinitionSettingsValidationTest {
    @Test
    fun `normalizes editable settings and enforces an object schema`() {
        val command = AgentDefinitionSettingsCommand(
            modelCode = " model-test ",
            instructions = " 补全当前常量 ",
            structuredOutput = AgentStructuredOutput(
                name = " constant_item_completion ",
                description = " 补全一条常量 ",
                schema = mapOf("type" to "object"),
                strict = false,
            ),
        )

        val normalized = command.normalized()

        assertEquals("model-test", normalized.modelCode)
        assertEquals("补全当前常量", normalized.instructions)
        assertEquals("constant_item_completion", normalized.structuredOutput.name)
        assertEquals("补全一条常量", normalized.structuredOutput.description)
        assertEquals(true, normalized.structuredOutput.strict)
        assertFailsWith<ValidationException> {
            command.copy(
                structuredOutput = command.structuredOutput.copy(schema = mapOf("type" to "array")),
            ).normalized()
        }
    }
}
