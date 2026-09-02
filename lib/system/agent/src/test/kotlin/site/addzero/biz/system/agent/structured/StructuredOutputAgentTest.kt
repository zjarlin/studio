package site.addzero.biz.system.agent.definition.structured

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.definition.service.impl.StructuredOutputAgentImpl
import site.addzero.biz.system.agent.response.execution.AgentExecutionErrorCode
import site.addzero.biz.system.agent.response.execution.AgentExecutionException
import site.addzero.biz.system.agent.response.execution.AgentModelRunner

class StructuredOutputAgentTest {
    @Test
    fun `validates caller supplied structured output schema`() {
        val output = StructuredOutputAgentImpl(AgentModelRunner()).parseAndValidate(
            raw = """{"result":"ok"}""",
            output = resultOutput(),
        )

        assertEquals("ok", output["result"])
    }

    @Test
    fun `rejects output that does not match caller supplied schema`() {
        val error = assertThrows(AgentExecutionException::class.java) {
            StructuredOutputAgentImpl(AgentModelRunner()).parseAndValidate(
                raw = """{"result":1}""",
                output = resultOutput(),
            )
        }

        assertEquals(AgentExecutionErrorCode.INVALID_STRUCTURED_OUTPUT, error.code)
    }
}

internal fun resultOutput(): AgentStructuredOutput = AgentStructuredOutput(
    name = "result_output",
    schema = mapOf(
        "type" to "object",
        "properties" to mapOf(
            "result" to mapOf("type" to "string"),
        ),
        "required" to listOf("result"),
        "additionalProperties" to false,
    ),
)
