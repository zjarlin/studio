package site.addzero.biz.system.agent.tool

import ai.koog.agents.core.tools.SimpleTool
import ai.koog.agents.core.tools.ToolDescriptor
import ai.koog.agents.core.tools.ToolParameterDescriptor
import ai.koog.agents.core.tools.ToolParameterType
import ai.koog.serialization.typeToken
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.provider.AgentProviderConnection
import site.addzero.biz.system.agent.provider.openAIClient
import site.addzero.biz.system.agent.provider.resolveOpenAIModel
import ai.koog.prompt.dsl.prompt
import ai.koog.prompt.executor.llms.MultiLLMPromptExecutor

@Serializable
data class ProbeArgs(val kind: String, val id: String)

private class ProbeTool : SimpleTool<ProbeArgs>(
    argsType = typeToken<ProbeArgs>(),
    name = "probe_tool",
    description = "probe",
) {
    override suspend fun execute(args: ProbeArgs): String = "ok"
}

private fun ai.koog.prompt.Prompt.withToolChoiceForProbe(): ai.koog.prompt.Prompt =
    withParams(params.copy(toolChoice = ai.koog.prompt.params.LLMParams.ToolChoice.Auto))

class ToolPathProbeTest {
    @Test
    fun `sends tool to openai compatible endpoint`() = runBlocking {
        val conn = AgentProviderConnection("sk-test", System.getenv("PROBE_BASE_URL") ?: "http://127.0.0.1:47999/v1")
        val tool = ProbeTool()
        println("DESCRIPTOR=${tool.descriptor}")
        val executor = MultiLLMPromptExecutor(openAIClient(conn))
        val p = prompt("probe") { user("hello") }.withToolChoiceForProbe()
        val result = executor.execute(p, resolveOpenAIModel("gpt-5.4-mini"), listOf(tool.descriptor))
        println("RESULT=${result.textContent()}")
    }
}
