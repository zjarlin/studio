/*
 * 供应商中立的聊天消息契约，负责表达可持久化的角色与类型化消息片段。
 */
package site.addzero.biz.system.agent.conversation

/**
 * 可持久化的供应商中立消息，parts 用于表达文本与类型化数据。
 */
data class AgentMessage(
    val id: String,
    val role: AgentMessageRole,
    val parts: List<AgentMessagePart>,
)

/** 聊天消息的发送方角色。 */
enum class AgentMessageRole {
    user,
    assistant,
}

/**
 * 类型化消息片段。text 用于文本片段，data 用于 data-* 扩展片段。
 */
data class AgentMessagePart(
    val type: String,
    val id: String? = null,
    val text: String? = null,
    val data: Map<String, Any?>? = null,
)
