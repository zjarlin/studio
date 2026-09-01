/*
 * 宿主会话管理契约，执行统一由 Responses 入口调用。
 */
package site.addzero.biz.system.agent.conversation

import site.addzero.biz.system.agent.response.execution.AgentReasoningEffort
import site.addzero.biz.system.agent.provider.AgentProviderModel
import java.time.LocalDateTime

/** 当前请求的调用者身份与授权上下文。 */
data class AgentActor(
    val userId: Long?,
    val userType: Int? = null,
    val tenantId: Long? = null,
    val permissions: Set<String> = emptySet(),
    val roles: Set<String> = emptySet(),
)

data class AgentProviderSettingsView(
    val baseUrl: String,
    val apiKeyConfigured: Boolean,
    val apiKeyMasked: String?,
)

data class AgentProviderSettingsCommand(
    val baseUrl: String,
    val apiKey: String? = null,
)

data class AgentConversationCreateCommand(
    val title: String? = null,
    val modelId: String,
)

data class AgentConversationModelCommand(
    val conversationId: Long,
    val modelId: String,
)

data class AgentConversationSummary(
    val id: Long,
    val externalId: String,
    val title: String,
    val modelId: String?,
    val createTime: LocalDateTime,
    val updateTime: LocalDateTime?,
)

internal data class AgentExecutionRequest(
    val modelId: String,
    val messages: List<AgentMessage>,
    val context: Map<String, Any?> = emptyMap(),
    val reasoningEffort: AgentReasoningEffort? = null,
    val instructions: String? = null,
)

/** 加密持久化中的模型供应商凭据。 */
interface AgentCredentialCipher {
    fun encrypt(value: String): String

    fun decrypt(value: String): String
}
