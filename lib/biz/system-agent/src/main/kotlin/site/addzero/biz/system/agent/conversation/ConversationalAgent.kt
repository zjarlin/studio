/*
 * 无工具普通对话的请求、结果与供应商中立执行 SPI。
 */
package site.addzero.biz.system.agent.conversation

import site.addzero.biz.system.agent.response.execution.AgentContextUsage
import site.addzero.biz.system.agent.response.execution.AgentReasoningEffort
import site.addzero.biz.system.agent.response.execution.AgentRunEvent
import site.addzero.biz.system.agent.provider.AgentProviderConnection

/** 普通对话请求。 */
data class ConversationalRequest(
    val messages: List<AgentMessage>,
    val input: String,
    val modelId: String,
    val reasoningEffort: AgentReasoningEffort? = null,
    val instructions: String? = null,
)

/** 普通对话结果及模型上下文用量。 */
data class ConversationalResult(
    val text: String,
    val contextUsage: AgentContextUsage,
)

/**
 * 普通对话 SPI。实现不应擅自注入宿主业务提示词或结构化输出契约。
 */
/** 执行普通对话且不隐式注入宿主业务提示词。 */
fun interface ConversationalAgent {
    suspend fun respond(
        connection: AgentProviderConnection,
        request: ConversationalRequest,
        observer: suspend (AgentRunEvent) -> Unit,
    ): ConversationalResult
}
