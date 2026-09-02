package site.addzero.biz.system.agent.definition.structured

import ai.koog.prompt.Prompt
import ai.koog.prompt.dsl.prompt
import ai.koog.prompt.llm.LLMCapability
import ai.koog.prompt.llm.LLModel
import ai.koog.prompt.params.LLMParams
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import site.addzero.biz.system.agent.conversation.AgentMessageRole
import site.addzero.biz.system.agent.definition.prompt.PreparedPromptHistory
import site.addzero.biz.system.agent.definition.prompt.buildOpenAIParams
import site.addzero.biz.system.agent.definition.prompt.estimateTokens
import site.addzero.biz.system.agent.definition.prompt.outputLimit
import site.addzero.biz.system.agent.definition.prompt.promptText
import site.addzero.biz.system.agent.response.execution.AgentReasoningEffort
import tools.jackson.module.kotlin.jacksonObjectMapper

internal fun buildStructuredOutputPrompt(
    model: LLModel,
    history: PreparedPromptHistory,
    input: String,
    output: AgentStructuredOutput,
    schemaJson: JsonObject = output.toSchemaJson(),
    systemPrompt: String = structuredSystemPrompt(model, "", output, schemaJson),
    reasoningEffort: AgentReasoningEffort?,
): Prompt {
    val schema = LLMParams.Schema.JSON.Standard(output.name, schemaJson)
    return prompt(
        id = output.name,
        params = buildOpenAIParams(
            model = model,
            maxOutputTokens = model.outputLimit(),
            schema = schema,
            reasoningEffort = reasoningEffort,
        ),
    ) {
        system(systemPrompt)
        history.summary?.let { summary ->
            system("早期会话已压缩为以下上下文：\n$summary")
        }
        history.messages.forEach { message ->
            val content = message.promptText()
            if (content.isNotBlank()) {
                when (message.role) {
                    AgentMessageRole.user -> user(content)
                    AgentMessageRole.assistant -> assistant(content)
                }
            }
        }
        user(input)
    }
}

internal fun structuredSystemPrompt(
    model: LLModel,
    instructions: String,
    output: AgentStructuredOutput,
    schemaJson: JsonObject,
): String {
    val prompt = buildString {
        append(instructions.trim())
        output.description
            ?.trim()
            ?.takeIf(String::isNotEmpty)
            ?.let { description ->
                append("\n\n输出说明：")
                append(description)
            }
    }
    if (model.supports(LLMCapability.Schema.JSON.Standard)) {
        return prompt
    }
    return "$prompt\n\n输出必须是且只能是符合以下 JSON Schema 的 JSON，不要使用 Markdown 代码块或附加说明：\n$schemaJson"
}

internal fun structuredPromptReservedTokens(
    model: LLModel,
    systemPrompt: String,
    schemaJson: JsonObject,
): Int {
    val systemPromptTokens = estimateTokens(systemPrompt)
    if (!model.supports(LLMCapability.Schema.JSON.Standard)) {
        return systemPromptTokens
    }
    return systemPromptTokens + estimateTokens(schemaJson.toString())
}

internal fun AgentStructuredOutput.toSchemaJson(): JsonObject =
    Json.parseToJsonElement(structuredPromptObjectMapper.writeValueAsString(schema)).jsonObject

private val structuredPromptObjectMapper = jacksonObjectMapper()
