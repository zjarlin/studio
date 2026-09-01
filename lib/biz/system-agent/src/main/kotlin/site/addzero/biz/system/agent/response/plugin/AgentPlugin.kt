/*
 * 按输入选择并执行领域能力的智能体插件契约。
 */
package site.addzero.biz.system.agent.response.plugin

import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.conversation.AgentMessagePart
import site.addzero.biz.system.agent.response.execution.AgentContextUsage
import site.addzero.biz.system.agent.response.execution.AgentReasoningEffort
import site.addzero.biz.system.agent.response.execution.AgentRunEvent
import site.addzero.biz.system.agent.provider.AgentProviderConnection
import site.addzero.platform.plugin.Plugin

/** 插件选择阶段可读取的输入与宿主上下文。 */
data class AgentPluginSelection(
    val input: String,
    val context: Map<String, Any?>,
)

/** 已选插件的完整执行请求。 */
data class AgentPluginRequest(
    val messages: List<AgentMessage>,
    val input: String,
    val modelId: String,
    val context: Map<String, Any?>,
    val reasoningEffort: AgentReasoningEffort? = null,
    val instructions: String? = null,
)

/** 插件返回的文本、消息片段与上下文用量。 */
data class AgentPluginResult(
    val text: String,
    val contextUsage: AgentContextUsage,
    val parts: List<AgentMessagePart> = emptyList(),
)

/** 由 Koin 收集的智能体功能插件，自行负责选择条件和执行语义。 */
interface AgentPlugin : Plugin {
    /** 进入该插件时向客户端展示的语义标签。 */
    val label: String

    /** 判断当前输入是否应由该插件处理。 */
    suspend fun supports(selection: AgentPluginSelection): Boolean

    /** 使用已选择的模型连接执行插件能力。 */
    suspend fun execute(
        connection: AgentProviderConnection,
        request: AgentPluginRequest,
        observer: suspend (AgentRunEvent) -> Unit,
    ): AgentPluginResult
}
