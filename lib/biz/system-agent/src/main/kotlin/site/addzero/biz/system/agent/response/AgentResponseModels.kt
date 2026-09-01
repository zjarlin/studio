package site.addzero.biz.system.agent.response

import site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentConversation
import site.addzero.biz.system.agent.tool.AgentToolConversationOutput

internal data class AgentConversationResolution(
    val entity: StoredAgentConversation?,
    val publicReference: AgentResponseConversationReference?,
    val persistItems: Boolean,
)

internal data class AgentToolCompletion(
    val response: AgentResponse,
    val pendingCalls: List<PendingAgentToolCall>,
)

internal data class PendingAgentToolCall(
    val call: AgentResponseFunctionCall,
    val source: AgentToolConversationOutput.FunctionCall,
)
