package site.addzero.biz.system.agent.response

import site.addzero.biz.system.agent.context.AgentResolvedContextSnapshot
import site.addzero.biz.system.agent.conversation.AgentActor
import site.addzero.biz.system.agent.conversation.AgentMessageRole
import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.conversation.AgentMessagePart
import site.addzero.biz.system.agent.response.execution.AgentContextUsage
import site.addzero.biz.system.agent.response.execution.AgentExecutionException
import site.addzero.biz.system.agent.response.execution.AgentReasoningEffort
import site.addzero.biz.system.agent.response.execution.AgentRunTraceItem
import site.addzero.biz.system.agent.response.AGENT_RUN_TRACE_METADATA_KEY
import site.addzero.biz.system.agent.response.AgentResponseCreateRequest
import site.addzero.biz.system.agent.response.AgentResponseInput
import site.addzero.biz.system.agent.response.AgentResponseInputTokenDetails
import site.addzero.biz.system.agent.response.AgentResponseOutputTokenDetails
import site.addzero.biz.system.agent.response.AgentResponseProtocolException
import site.addzero.biz.system.agent.response.AgentResponseReasoningConfig
import site.addzero.biz.system.agent.response.AgentResponseUsage
import site.addzero.platform.core.ValidationException
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.node.ObjectNode
import tools.jackson.module.kotlin.kotlinModule

internal fun AgentResponseInput.rawItems(): List<JsonNode> = when (this) {
    is AgentResponseInput.Text -> listOf(
        responseMapper.createObjectNode()
            .put("type", "message")
            .put("role", "user")
            .put("content", value),
    )

    is AgentResponseInput.Items -> value
}

internal fun AgentResponseInput.toMessages(): List<AgentMessage> =
    rawItems().mapNotNull { item -> item.toMessage(newAgentMessageId()) }

internal fun JsonNode.toMessage(fallbackId: String): AgentMessage? {
    val type = get("type")?.takeIf { value -> value.isString }?.stringValue()
    val id = get("id")?.takeIf { value -> value.isString }?.stringValue() ?: fallbackId
    if (type == "function_call" || type == "function_call_output") {
        return null
    }
    val role = get("role")?.takeIf { value -> value.isString }?.stringValue()
    if (role !in setOf("user", "assistant")) {
        return null
    }
    return AgentMessage(
        id = id,
        role = if (role == "user") AgentMessageRole.user else AgentMessageRole.assistant,
        parts = listOf(AgentMessagePart(type = "text", text = messageText())),
    )
}

internal fun JsonNode.messageText(): String {
    val content = get("content") ?: return ""
    if (content.isString) {
        return content.stringValue()
    }
    if (!content.isArray) {
        return ""
    }
    return content.mapNotNull { part ->
        val type = part["type"]?.takeIf { value -> value.isString }?.stringValue()
        if (type in setOf("input_text", "output_text", "text")) {
            part["text"]?.takeIf { value -> value.isString }?.stringValue()
        } else {
            null
        }
    }.joinToString("\n")
}

internal fun JsonNode.withPublicItemId(): JsonNode {
    if (get("id")?.isString == true) {
        return this
    }
    val objectNode = deepCopy() as ObjectNode
    val functionCall = get("type")?.stringValue() == "function_call"
    objectNode.put("id", if (functionCall) newAgentFunctionCallId() else newAgentMessageId())
    return objectNode
}

internal fun AgentMessage.textContent(): String = parts
    .filter { part -> part.type == "text" }
    .joinToString("\n") { part -> part.text.orEmpty() }

internal fun Map<String, Any?>?.toResponseUsage(): AgentResponseUsage? {
    this ?: return null
    val inputTokens = (get("inputTokens") as? Number)?.toInt() ?: 0
    val outputTokens = (get("outputTokens") as? Number)?.toInt() ?: 0
    val totalTokens = (get("totalTokens") as? Number)?.toInt() ?: inputTokens + outputTokens
    return AgentResponseUsage(
        inputTokens = inputTokens,
        outputTokens = outputTokens,
        totalTokens = totalTokens,
        inputTokensDetails = AgentResponseInputTokenDetails(),
        outputTokensDetails = AgentResponseOutputTokenDetails(),
    )
}

internal fun AgentContextUsage.toResponseUsage(): AgentResponseUsage =
    AgentResponseUsage(
        inputTokens = inputTokens,
        outputTokens = outputTokens,
        totalTokens = totalTokens,
        inputTokensDetails = AgentResponseInputTokenDetails(),
        outputTokensDetails = AgentResponseOutputTokenDetails(),
    )

internal fun AgentResolvedContextSnapshot?.toAgentContext(): Map<String, Any?> {
    this ?: return emptyMap()
    return linkedMapOf<String, Any?>(
        "scene" to scene,
        "resourceRefs" to resourceRefs,
        "draft" to draft,
    ).apply {
        state?.takeIf(JsonNode::isObject)?.properties()?.forEach { (name, value) ->
            put(name, value.toContextValue())
        }
    }
}

private fun JsonNode.toContextValue(): Any? = when {
    isString -> stringValue()
    isBoolean -> booleanValue()
    isNumber -> numberValue()
    isNull -> null
    else -> this
}

internal fun AgentResponseReasoningConfig?.toAgentReasoningEffort(): AgentReasoningEffort? =
    when (this?.effort) {
        "minimal" -> AgentReasoningEffort.minimal
        "low" -> AgentReasoningEffort.low
        "medium" -> AgentReasoningEffort.medium
        "high" -> AgentReasoningEffort.high
        "xhigh" -> AgentReasoningEffort.xhigh
        else -> null
    }

internal fun Throwable.responseErrorCode(): String = when (this) {
    is AgentResponseProtocolException -> errorCode
    is ValidationException -> "invalid_request"
    is AgentExecutionException -> code.name.lowercase()
    else -> "server_error"
}

internal fun Throwable.responseErrorMessage(): String = when (this) {
    is AgentResponseProtocolException -> message.orEmpty()
    is ValidationException -> message.orEmpty()
    is AgentExecutionException -> clientMessage
    else -> message?.takeIf(String::isNotBlank) ?: "Agent execution failed"
}

internal fun AgentRunTraceItem.toMessagePart(): AgentMessagePart = AgentMessagePart(
    type = "data-observation",
    id = id,
    data = linkedMapOf(
        "phase" to phase.name.lowercase(),
        "state" to state.name.lowercase(),
        "label" to label,
    ),
)

internal fun AgentActor.requireResponsesIdentity(): Long = userId
    ?: throw AgentResponseProtocolException(
        message = "authentication is required",
        param = null,
        errorCode = "authentication_required",
        httpStatus = 401,
        errorType = "authentication_error",
    )

internal fun currentEpochSeconds(): Long = System.currentTimeMillis() / 1_000

internal fun String.toTraceMessageId(): String = "trace_${removePrefix("resp_")}"

internal val AgentResponseCreateRequest.runTraceEventsEnabled: Boolean
    get() = metadata[AGENT_RUN_TRACE_METADATA_KEY]?.toBooleanStrictOrNull() == true

internal val responseMapper = JsonMapper.builder().addModule(kotlinModule()).build()
internal const val CONTEXT_SNAPSHOT_METADATA_KEY = "agent_context_snapshot_id"
internal const val DEFAULT_CONVERSATION_TITLE = "新对话"
internal const val PENDING_TOOL_CALL_TTL_MINUTES = 15L
internal const val CONTINUE_AFTER_TOOL_OUTPUT = "Continue using the supplied tool result."
