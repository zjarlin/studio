/*
 * 严格结构化输出的请求、结果与执行 SPI，由宿主提供指令和 JSON Schema。
 */
package site.addzero.biz.system.agent.definition.structured

import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.response.execution.AgentContextUsage
import site.addzero.biz.system.agent.response.execution.AgentReasoningEffort
import site.addzero.biz.system.agent.response.execution.AgentRunEvent
import site.addzero.biz.system.agent.provider.AgentProviderConnection

/** 智能体的严格结构化输出契约。 */
data class AgentStructuredOutput(
    val name: String,
    val description: String? = null,
    val schema: Map<String, Any?>,
    val strict: Boolean = true,
)

/** 单次结构化输出请求。 */
data class StructuredOutputRequest(
    val messages: List<AgentMessage>,
    val input: String,
    val modelId: String,
    val instructions: String,
    val output: AgentStructuredOutput,
    val reasoningEffort: AgentReasoningEffort? = null,
)

/** 已校验的结构化输出及模型上下文用量。 */
data class StructuredOutputResult(
    val output: Map<String, Any?>,
    val contextUsage: AgentContextUsage,
)

/** 供应商中立的结构化输出 SPI，Schema 和提示词由功能插件提供。 */
fun interface StructuredOutputAgent {
    suspend fun execute(
        connection: AgentProviderConnection,
        request: StructuredOutputRequest,
        observer: suspend (AgentRunEvent) -> Unit,
    ): StructuredOutputResult
}
