package site.addzero.biz.system.agent.structured

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.definition.AgentDefinition
import site.addzero.biz.system.agent.definition.AgentDefinitionProvider
import site.addzero.biz.system.agent.definition.service.impl.ConfiguredStructuredOutputServiceImpl
import site.addzero.biz.system.agent.definition.structured.AgentStructuredOutput
import site.addzero.biz.system.agent.definition.structured.ConfiguredStructuredOutputRequest
import site.addzero.biz.system.agent.definition.structured.StructuredOutputAgent
import site.addzero.biz.system.agent.definition.structured.StructuredOutputRequest
import site.addzero.biz.system.agent.definition.structured.StructuredOutputResult
import site.addzero.biz.system.agent.provider.AgentProviderConnection
import site.addzero.biz.system.agent.provider.AgentProviderConnectionProvider
import site.addzero.biz.system.agent.response.execution.AgentContextUsage

class ConfiguredStructuredOutputServiceTest {
    @Test
    fun `resolves saved prompt and schema by agent code`() = runBlocking {
        var receivedRequest: StructuredOutputRequest? = null
        val definition = AgentDefinition(
            code = "constantItemCompletion",
            name = "常量项补全",
            modelCode = "model-test",
            instructions = "补全常量项",
            output = outputSchema(),
        )
        val service = ConfiguredStructuredOutputServiceImpl(
            definitionProvider = AgentDefinitionProvider { code -> definition.takeIf { it.code == code } },
            connectionProvider = AgentProviderConnectionProvider {
                AgentProviderConnection("secret", "https://example.com")
            },
            structuredOutputAgent = StructuredOutputAgent { _, request, _ ->
                receivedRequest = request
                StructuredOutputResult(
                    output = linkedMapOf(
                        "name" to "ENABLED",
                        "type" to "INT",
                        "value" to "1",
                        "description" to "开启状态。",
                    ),
                    contextUsage = AgentContextUsage(1, 1, 2, 128_000, true),
                )
            },
        )

        val result = service.generate(
            ConfiguredStructuredOutputRequest(
                agentCode = " constantItemCompletion ",
                input = mapOf("description" to "开", "value" to "1"),
            ),
        )

        assertEquals("ENABLED", result["name"])
        assertEquals("model-test", receivedRequest?.modelId)
        assertEquals("补全常量项", receivedRequest?.instructions)
        assertEquals("constant_item_completion", receivedRequest?.output?.name)
        assertTrue(receivedRequest?.input.orEmpty().contains("\"description\":\"开\""))
        assertTrue(receivedRequest?.input.orEmpty().contains("\"value\":\"1\""))
    }
}

private fun outputSchema(): AgentStructuredOutput = AgentStructuredOutput(
    name = "constant_item_completion",
    schema = mapOf(
        "type" to "object",
        "properties" to mapOf(
            "name" to mapOf("type" to "string"),
            "type" to mapOf("type" to "string"),
            "value" to mapOf("type" to "string"),
            "description" to mapOf("type" to "string"),
        ),
        "required" to listOf("name", "type", "value", "description"),
        "additionalProperties" to false,
    ),
)
