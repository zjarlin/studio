/*
 * 带函数工具的多轮对话契约，区分服务端执行、客户端续接与人工确认。
 */
package site.addzero.biz.system.agent.tool

import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.response.execution.AgentContextUsage
import site.addzero.biz.system.agent.response.execution.AgentReasoningEffort
import site.addzero.biz.system.agent.response.execution.AgentRunEvent
import site.addzero.biz.system.agent.provider.AgentProviderConnection
import site.addzero.biz.system.agent.response.AgentResponseFunctionTool
import tools.jackson.databind.JsonNode

/** 单轮工具对话的模型、上下文、工具声明与续接输入。 */
data class AgentToolConversationRequest(
    val connection: AgentProviderConnection,
    val messages: List<AgentMessage>,
    val input: String,
    val modelId: String,
    val instructions: String?,
    val reasoningEffort: AgentReasoningEffort?,
    val textFormat: JsonNode?,
    val executionContext: AgentExecutionContext,
    val tools: List<AgentResponseFunctionTool>,
    val toolChoice: JsonNode,
    val parallelToolCalls: Boolean,
    val maxToolCalls: Int?,
    val continuations: List<AgentToolContinuation> = emptyList(),
)

/** 前一轮函数调用及其可选执行结果。 */
data class AgentToolContinuation(
    val callId: String,
    val providerCallId: String,
    val name: String,
    val arguments: String,
    val output: String?,
    val executeLocally: Boolean,
)

/** 函数调用应由哪个边界继续处理。 */
enum class AgentFunctionCallHandling {
    SERVER_EXECUTED,
    CLIENT_REQUIRED,
    CONFIRMATION_REQUIRED,
}

/** 一轮工具对话产生的文本或函数调用。 */
sealed interface AgentToolConversationOutput {
    data class Text(val value: String) : AgentToolConversationOutput

    data class FunctionCall(
        val providerCallId: String?,
        val name: String,
        val arguments: String,
        val handling: AgentFunctionCallHandling,
    ) : AgentToolConversationOutput
}

/** 工具对话结果、上下文用量及已消费的续接调用。 */
data class AgentToolConversationResult(
    val output: List<AgentToolConversationOutput>,
    val contextUsage: AgentContextUsage,
    val incompleteReason: String? = null,
    val resolvedCallIds: Set<String> = emptySet(),
)

/** 供应商中立的工具对话执行 SPI。 */
fun interface AgentToolConversationAgent {
    suspend fun respond(
        request: AgentToolConversationRequest,
        observer: suspend (AgentRunEvent) -> Unit,
    ): AgentToolConversationResult
}
