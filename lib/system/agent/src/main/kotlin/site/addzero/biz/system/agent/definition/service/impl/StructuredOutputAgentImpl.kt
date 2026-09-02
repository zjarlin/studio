/*
 * 严格结构化输出 SPI 的模型执行与返回值校验。
 */
package site.addzero.biz.system.agent.definition.service.impl

import site.addzero.biz.system.agent.definition.structured.*

import com.networknt.schema.InputFormat
import com.networknt.schema.SchemaRegistry
import com.networknt.schema.SpecificationVersion
import kotlinx.coroutines.CancellationException
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.response.execution.AgentExecutionErrorCode
import site.addzero.biz.system.agent.response.execution.AgentExecutionException
import site.addzero.biz.system.agent.response.execution.AgentRunEvent
import site.addzero.biz.system.agent.response.execution.AgentRunPhase
import site.addzero.biz.system.agent.response.execution.AgentRunState
import site.addzero.biz.system.agent.response.execution.PromptRunner
import site.addzero.biz.system.agent.definition.prompt.PreparedPromptHistory
import site.addzero.biz.system.agent.definition.prompt.contextWindow
import site.addzero.biz.system.agent.definition.prompt.outputLimit
import site.addzero.biz.system.agent.definition.prompt.preparePromptHistory
import site.addzero.biz.system.agent.provider.AgentProviderConnection
import site.addzero.biz.system.agent.provider.resolveOpenAIModel
import tools.jackson.core.type.TypeReference
import tools.jackson.module.kotlin.jacksonObjectMapper

/**
 * 使用 Koog 执行调用方提供的任意 JSON Schema 结构化输出。
 */
@Single
internal class StructuredOutputAgentImpl(
    private val modelRunner: PromptRunner,
) : StructuredOutputAgent {
    override suspend fun execute(
        connection: AgentProviderConnection,
        request: StructuredOutputRequest,
        observer: suspend (AgentRunEvent) -> Unit,
    ): StructuredOutputResult {
        require(request.input.isNotBlank()) { "消息内容不能为空" }
        require(request.instructions.isNotBlank()) { "结构化输出指令不能为空" }
        observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.RUNNING, "正在整理结构化上下文"))

        val model = resolveOpenAIModel(request.modelId)
        val schemaJson = request.output.toSchemaJson()
        val systemPrompt = structuredSystemPrompt(model, request.instructions, request.output, schemaJson)
        val history = preparePromptHistory(
            messages = request.messages.dropLast(1),
            input = request.input,
            contextWindow = model.contextWindow(),
            maxOutputTokens = model.outputLimit(),
            reservedInputTokens = structuredPromptReservedTokens(model, systemPrompt, schemaJson),
        )
        emitStructuredCompactionEvents(history, observer)
        val structuredPrompt = buildStructuredOutputPrompt(
            model = model,
            history = history,
            input = request.input,
            output = request.output,
            schemaJson = schemaJson,
            systemPrompt = systemPrompt,
            reasoningEffort = request.reasoningEffort,
        )
        return try {
            val modelResult = modelRunner.executePrompt(
                connection = connection,
                prompt = structuredPrompt,
                model = model,
                history = history,
                observer = observer,
            )
            observer(AgentRunEvent(AgentRunPhase.VALIDATION, AgentRunState.RUNNING, "正在校验结构"))
            val output = parseAndValidate(modelResult.text, request.output)
            observer(AgentRunEvent(AgentRunPhase.VALIDATION, AgentRunState.COMPLETED, "结构校验通过"))
            observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.COMPLETED, "结构化输出已生成"))
            StructuredOutputResult(
                output = output,
                contextUsage = modelResult.contextUsage,
            )
        } catch (error: CancellationException) {
            observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.CANCELLED, "已取消结构化输出"))
            throw error
        } catch (error: AgentExecutionException) {
            observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.FAILED, "结构化输出失败"))
            throw error
        } catch (error: Exception) {
            observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.FAILED, "结构化输出失败"))
            throw AgentExecutionException(
                code = AgentExecutionErrorCode.MODEL_REQUEST_FAILED,
                clientMessage = "模型请求失败，请稍后重试；持续失败时请检查模型和连接配置。",
                cause = error,
            )
        }
    }

    internal fun parseAndValidate(
        raw: String,
        output: AgentStructuredOutput,
    ): Map<String, Any?> {
        try {
            val node = objectMapper.readTree(normalizeStructuredOutput(raw))
            val schema = schemaRegistry.getSchema(
                objectMapper.writeValueAsString(output.schema),
                InputFormat.JSON,
            )
            val errors = schema.validate(node)
            require(errors.isEmpty()) {
                errors.joinToString("；") { error ->
                    val location = error.instanceLocation.toString().ifBlank { "$" }
                    "${location}: ${error.message}"
                }
            }
            return objectMapper.convertValue(node, object : TypeReference<LinkedHashMap<String, Any?>>() {})
        } catch (error: Exception) {
            throw AgentExecutionException(
                code = AgentExecutionErrorCode.INVALID_STRUCTURED_OUTPUT,
                clientMessage = "当前模型未返回有效的结构化结果，请重试或切换支持结构化输出的模型。",
                cause = error,
            )
        }
    }

    companion object {
        private val objectMapper = jacksonObjectMapper()
        private val schemaRegistry = SchemaRegistry.withDefaultDialect(
            SpecificationVersion.DRAFT_2020_12,
        ) { builder ->
            builder.schemaIdResolvers { resolvers -> resolvers.mapPrefix("schema:", "classpath:") }
        }
    }
}

private suspend fun emitStructuredCompactionEvents(
    history: PreparedPromptHistory,
    observer: suspend (AgentRunEvent) -> Unit,
) {
    if (history.compactedMessages == 0) {
        return
    }
    observer(AgentRunEvent(AgentRunPhase.COMPACTION, AgentRunState.RUNNING, "正在压缩较早的会话上下文"))
    observer(
        AgentRunEvent(
            AgentRunPhase.COMPACTION,
            AgentRunState.COMPLETED,
            "已压缩 ${history.compactedMessages} 条历史消息",
        ),
    )
}

private fun normalizeStructuredOutput(raw: String): String {
    val normalized = raw.trim()
    val fence = "```"
    if (!normalized.startsWith(fence) || !normalized.endsWith(fence)) {
        return normalized
    }
    return normalized
        .removePrefix("```json")
        .removePrefix(fence)
        .removeSuffix(fence)
        .trim()
}
