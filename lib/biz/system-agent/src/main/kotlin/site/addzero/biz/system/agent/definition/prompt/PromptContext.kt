/*
 * 提示历史裁剪、token 预算、模型限制与 OpenAI 参数映射。
 */
package site.addzero.biz.system.agent.definition.prompt

import ai.koog.prompt.executor.clients.openai.OpenAIChatParams
import ai.koog.prompt.executor.clients.openai.OpenAIResponsesParams
import ai.koog.prompt.executor.clients.openai.base.models.ReasoningEffort
import ai.koog.prompt.executor.clients.openai.models.ReasoningConfig
import ai.koog.prompt.llm.LLModel
import ai.koog.prompt.llm.LLMCapability
import ai.koog.prompt.params.LLMParams
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.response.execution.AgentReasoningEffort
import tools.jackson.module.kotlin.jacksonObjectMapper

/** 经上下文预算裁剪后可直接构建提示的历史消息。 */
internal data class PreparedPromptHistory(
    val messages: List<AgentMessage>,
    val summary: String?,
    val compactedMessages: Int,
    val estimatedInputTokens: Int,
)

internal fun preparePromptHistory(
    messages: List<AgentMessage>,
    input: String,
    contextWindow: Int,
    maxOutputTokens: Int,
    reservedInputTokens: Int = 0,
): PreparedPromptHistory {
    val fixedTokens = estimateTokens(input) + reservedInputTokens
    val historyBudget = (contextWindow - maxOutputTokens - fixedTokens)
        .coerceAtLeast(MIN_HISTORY_BUDGET)
        .times(HISTORY_BUDGET_PERCENT)
        .div(100)
    val historyTokens = messages.sumOf { message -> estimateTokens(message.promptText()) }
    if (historyTokens <= historyBudget) {
        return PreparedPromptHistory(messages, null, 0, fixedTokens + historyTokens)
    }

    val recentBudget = historyBudget * RECENT_HISTORY_PERCENT / 100
    val recent = ArrayDeque<AgentMessage>()
    var recentTokens = 0
    for (message in messages.asReversed()) {
        val tokens = estimateTokens(message.promptText())
        if (recent.isNotEmpty() && recentTokens + tokens > recentBudget) {
            break
        }
        recent.addFirst(message)
        recentTokens += tokens
    }
    val compactedCount = messages.size - recent.size
    val summaryBudget = (historyBudget - recentTokens).coerceAtLeast(MIN_SUMMARY_TOKENS)
    val summary = messages.take(compactedCount)
        .joinToString("\n") { message -> "${message.role.name}: ${message.promptText()}" }
        .take(summaryBudget * ESTIMATED_CHARACTERS_PER_TOKEN)
        .ifBlank { null }
    val summaryTokens = summary?.let(::estimateTokens) ?: 0
    return PreparedPromptHistory(
        messages = recent.toList(),
        summary = summary,
        compactedMessages = compactedCount,
        estimatedInputTokens = fixedTokens + recentTokens + summaryTokens,
    )
}

internal fun AgentMessage.promptText(): String = parts.joinToString("\n") { part ->
    when {
        part.type == "text" -> part.text.orEmpty()
        part.type.startsWith("data-") && part.data != null ->
            promptObjectMapper.writeValueAsString(part.data)
        else -> ""
    }
}.trim()

internal fun estimateTokens(value: String): Int =
    (value.length + ESTIMATED_CHARACTERS_PER_TOKEN - 1) / ESTIMATED_CHARACTERS_PER_TOKEN

internal fun LLModel.contextWindow(): Int = contextLength
    ?.coerceIn(1L, Int.MAX_VALUE.toLong())
    ?.toInt()
    ?: DEFAULT_CONTEXT_WINDOW

internal fun LLModel.outputLimit(): Int = minOf(
    DEFAULT_MAX_OUTPUT_TOKENS,
    maxOutputTokens?.coerceIn(1L, Int.MAX_VALUE.toLong())?.toInt() ?: DEFAULT_MAX_OUTPUT_TOKENS,
)

internal fun buildOpenAIParams(
    model: LLModel,
    maxOutputTokens: Int,
    schema: LLMParams.Schema?,
    reasoningEffort: AgentReasoningEffort?,
): LLMParams {
    val temperature = if (model.supports(LLMCapability.Temperature)) 0.1 else null
    val supportedSchema = schema?.takeIf { candidate -> model.supports(candidate.capability) }
    if (model.supports(LLMCapability.OpenAIEndpoint.Responses)) {
        return OpenAIResponsesParams(
            temperature = temperature,
            maxTokens = maxOutputTokens,
            schema = supportedSchema,
            reasoning = reasoningEffort.koogReasoning(model),
            additionalProperties = reasoningEffort.compatibleResponsesReasoning(model),
        )
    }
    return OpenAIChatParams(
        temperature = temperature,
        maxTokens = maxOutputTokens,
        schema = supportedSchema,
        reasoningEffort = reasoningEffort.koogReasoningEffort(model),
        additionalProperties = reasoningEffort.compatibleChatReasoning(model),
    )
}

private fun AgentReasoningEffort?.koogReasoning(model: LLModel): ReasoningConfig? =
    koogReasoningEffort(model)?.let(::ReasoningConfig)

private fun AgentReasoningEffort?.koogReasoningEffort(model: LLModel): ReasoningEffort? {
    if (this == null || this == AgentReasoningEffort.xhigh || !model.supports(LLMCapability.Thinking)) {
        return null
    }
    return when (this) {
        AgentReasoningEffort.minimal -> ReasoningEffort.MINIMAL
        AgentReasoningEffort.low -> ReasoningEffort.LOW
        AgentReasoningEffort.medium -> ReasoningEffort.MEDIUM
        AgentReasoningEffort.high -> ReasoningEffort.HIGH
        AgentReasoningEffort.xhigh -> return null
    }
}

private fun AgentReasoningEffort?.compatibleResponsesReasoning(model: LLModel): Map<String, JsonElement>? {
    if (this == null || (this != AgentReasoningEffort.xhigh && model.supports(LLMCapability.Thinking))) {
        return null
    }
    return mapOf(
        "reasoning" to buildJsonObject {
            put("effort", name)
        },
    )
}

private fun AgentReasoningEffort?.compatibleChatReasoning(model: LLModel): Map<String, JsonElement>? {
    if (this == null || (this != AgentReasoningEffort.xhigh && model.supports(LLMCapability.Thinking))) {
        return null
    }
    return mapOf("reasoning_effort" to JsonPrimitive(name))
}

private const val HISTORY_BUDGET_PERCENT = 80
private const val RECENT_HISTORY_PERCENT = 70
private const val MIN_HISTORY_BUDGET = 2_048
private const val MIN_SUMMARY_TOKENS = 512
private const val ESTIMATED_CHARACTERS_PER_TOKEN = 3
private const val DEFAULT_CONTEXT_WINDOW = 128_000
private const val DEFAULT_MAX_OUTPUT_TOKENS = 8_192
private val promptObjectMapper = jacksonObjectMapper()
