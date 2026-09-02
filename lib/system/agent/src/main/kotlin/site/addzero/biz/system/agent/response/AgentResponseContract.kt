/*
 * Responses 兼容接口的请求、响应、会话、错误与服务契约。
 */
package site.addzero.biz.system.agent.response

import com.fasterxml.jackson.annotation.JsonProperty
import com.fasterxml.jackson.annotation.JsonSubTypes
import com.fasterxml.jackson.annotation.JsonTypeInfo
import tools.jackson.databind.JsonNode

data class AgentResponseCreateRequest(
    val model: String,
    val input: AgentResponseInput,
    val instructions: String? = null,
    val metadata: Map<String, String> = emptyMap(),
    val stream: Boolean = false,
    val background: Boolean = false,
    val reasoning: AgentResponseReasoningConfig? = null,
    val text: AgentResponseTextConfig = AgentResponseTextConfig(),
    val tools: List<AgentResponseFunctionTool> = emptyList(),
    val toolChoice: JsonNode,
    val parallelToolCalls: Boolean = true,
    val maxToolCalls: Int? = null,
    val previousResponseId: String? = null,
    val conversation: AgentResponseConversationReference? = null,
    val store: Boolean = true,
)

sealed interface AgentResponseInput {
    data class Text(val value: String) : AgentResponseInput

    data class Items(val value: List<JsonNode>) : AgentResponseInput
}

data class AgentResponseReasoningConfig(
    val effort: String? = null,
    val summary: String? = null,
)

data class AgentResponseTextConfig(
    val format: JsonNode? = null,
)

data class AgentResponseFunctionTool(
    val type: String = "function",
    val name: String,
    val description: String? = null,
    val parameters: JsonNode,
    val strict: Boolean = false,
)

data class AgentResponseConversationReference(
    val id: String,
)

enum class AgentResponseStatus {
    queued,
    in_progress,
    completed,
    incomplete,
    failed,
    cancelled,
}

data class AgentResponseError(
    val code: String,
    val message: String,
)

data class AgentResponseIncompleteDetails(
    val reason: String,
)

data class AgentResponseUsage(
    @JsonProperty("input_tokens")
    val inputTokens: Int,
    @JsonProperty("output_tokens")
    val outputTokens: Int,
    @JsonProperty("total_tokens")
    val totalTokens: Int,
    @JsonProperty("input_tokens_details")
    val inputTokensDetails: AgentResponseInputTokenDetails = AgentResponseInputTokenDetails(),
    @JsonProperty("output_tokens_details")
    val outputTokensDetails: AgentResponseOutputTokenDetails = AgentResponseOutputTokenDetails(),
)

data class AgentResponseInputTokenDetails(
    @JsonProperty("cached_tokens")
    val cachedTokens: Int = 0,
)

data class AgentResponseOutputTokenDetails(
    @JsonProperty("reasoning_tokens")
    val reasoningTokens: Int = 0,
)

@JsonTypeInfo(
    use = JsonTypeInfo.Id.NAME,
    include = JsonTypeInfo.As.EXISTING_PROPERTY,
    property = "type",
    visible = true,
)
@JsonSubTypes(
    JsonSubTypes.Type(value = AgentResponseMessage::class, name = "message"),
    JsonSubTypes.Type(value = AgentResponseFunctionCall::class, name = "function_call"),
)
sealed interface AgentResponseOutputItem {
    val id: String
    val type: String
    val status: AgentResponseStatus
}

data class AgentResponseMessage(
    override val id: String,
    override val type: String = "message",
    override val status: AgentResponseStatus = AgentResponseStatus.completed,
    val role: String = "assistant",
    val content: List<AgentResponseOutputContent>,
) : AgentResponseOutputItem

data class AgentResponseFunctionCall(
    override val id: String,
    override val type: String = "function_call",
    override val status: AgentResponseStatus = AgentResponseStatus.completed,
    @JsonProperty("call_id")
    val callId: String,
    val name: String,
    val arguments: String,
) : AgentResponseOutputItem

data class AgentResponseOutputContent(
    val type: String = "output_text",
    val text: String,
    val annotations: List<Any> = emptyList(),
)

data class AgentResponse(
    val id: String,
    @JsonProperty("object")
    val objectType: String = "response",
    @JsonProperty("created_at")
    val createdAt: Long,
    val status: AgentResponseStatus,
    val error: AgentResponseError? = null,
    @JsonProperty("incomplete_details")
    val incompleteDetails: AgentResponseIncompleteDetails? = null,
    val instructions: String? = null,
    @JsonProperty("max_output_tokens")
    val maxOutputTokens: Int? = null,
    val model: String,
    val output: List<AgentResponseOutputItem> = emptyList(),
    @JsonProperty("parallel_tool_calls")
    val parallelToolCalls: Boolean = true,
    @JsonProperty("previous_response_id")
    val previousResponseId: String? = null,
    val reasoning: AgentResponseReasoningConfig? = null,
    val store: Boolean = true,
    val temperature: Double? = null,
    val text: AgentResponseTextConfig = AgentResponseTextConfig(),
    @JsonProperty("tool_choice")
    val toolChoice: JsonNode,
    val tools: List<AgentResponseFunctionTool> = emptyList(),
    @JsonProperty("top_p")
    val topP: Double? = null,
    val truncation: String = "disabled",
    val usage: AgentResponseUsage? = null,
    val metadata: Map<String, String> = emptyMap(),
    val background: Boolean = false,
    @JsonProperty("completed_at")
    val completedAt: Long? = null,
    val conversation: AgentResponseConversationReference? = null,
    @JsonProperty("max_tool_calls")
    val maxToolCalls: Int? = null,
    val prompt: JsonNode? = null,
    @JsonProperty("prompt_cache_key")
    val promptCacheKey: String? = null,
    @JsonProperty("safety_identifier")
    val safetyIdentifier: String? = null,
    @JsonProperty("service_tier")
    val serviceTier: String? = null,
    val user: String? = null,
    @JsonProperty("output_text")
    val outputText: String = "",
)

data class AgentConversationCreateRequest(
    val metadata: Map<String, String> = emptyMap(),
    val items: List<JsonNode> = emptyList(),
)

data class AgentConversation(
    val id: String,
    @JsonProperty("object")
    val objectType: String = "conversation",
    @JsonProperty("created_at")
    val createdAt: Long,
    val metadata: Map<String, String> = emptyMap(),
)

data class AgentApiError(
    val error: AgentApiErrorDetail,
)

data class AgentApiErrorDetail(
    val message: String,
    val type: String,
    val param: String? = null,
    val code: String? = null,
)

class AgentResponseProtocolException(
    message: String,
    val param: String? = null,
    val errorCode: String = "invalid_parameter",
    val httpStatus: Int = 400,
    val errorType: String = "invalid_request_error",
) : IllegalArgumentException(message) {
    fun toError(): AgentApiError = AgentApiError(
        AgentApiErrorDetail(
            message = message.orEmpty(),
            type = errorType,
            param = param,
            code = errorCode,
        ),
    )
}

fun interface AgentResponseEventSink {
    suspend fun emit(event: AgentResponseStreamEvent)
}
