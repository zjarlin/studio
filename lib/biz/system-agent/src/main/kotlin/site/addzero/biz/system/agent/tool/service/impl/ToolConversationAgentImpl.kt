/*
 * 工具对话 SPI 的模型实现，负责工具选择、循环调用、续接与超时。
 */
package site.addzero.biz.system.agent.tool.service.impl

import site.addzero.biz.system.agent.tool.*

import ai.koog.agents.core.tools.ToolBase
import ai.koog.agents.core.tools.ToolDescriptor
import ai.koog.agents.core.tools.ToolParameterDescriptor
import ai.koog.agents.core.tools.ToolParameterType
import ai.koog.prompt.Prompt
import ai.koog.prompt.message.Message
import ai.koog.prompt.message.MessagePart
import ai.koog.prompt.message.RequestMetaInfo
import ai.koog.prompt.message.ResponseMetaInfo
import ai.koog.prompt.params.LLMParams
import ai.koog.serialization.JSONObject
import ai.koog.serialization.jackson.JacksonSerializer
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.KotlinModule
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withTimeout
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.conversation.buildConversationPrompt
import site.addzero.biz.system.agent.conversation.conversationProjection
import site.addzero.biz.system.agent.response.execution.AgentContextUsage
import site.addzero.biz.system.agent.response.execution.AgentRunEvent
import site.addzero.biz.system.agent.response.execution.AgentRunPhase
import site.addzero.biz.system.agent.response.execution.AgentRunState
import site.addzero.biz.system.agent.response.execution.PromptRunner
import site.addzero.biz.system.agent.definition.prompt.contextWindow
import site.addzero.biz.system.agent.definition.prompt.outputLimit
import site.addzero.biz.system.agent.definition.prompt.preparePromptHistory
import site.addzero.biz.system.agent.provider.resolveOpenAIModel
import site.addzero.biz.system.agent.provider.isEstimatedOpenAIModel
import site.addzero.biz.system.agent.response.AgentResponseFunctionTool
import site.addzero.biz.system.agent.response.AgentResponseProtocolException
import site.addzero.biz.system.agent.response.toTextSchema
import site.addzero.biz.system.agent.response.validateResponseText
import site.addzero.biz.system.agent.response.withTextFormat
import site.addzero.biz.system.agent.tool.generated.dto.AgentToolSet
import tools.jackson.databind.JsonNode

/** 使用请求级工具注册表执行一轮或多轮 Koog 工具对话。 */
@Single
internal class ToolConversationAgentImpl(
    private val modelRunner: PromptRunner,
    private val registryAssembler: ToolRegistryAssembler,
) : AgentToolConversationAgent {
    override suspend fun respond(
        request: AgentToolConversationRequest,
        observer: suspend (AgentRunEvent) -> Unit,
    ): AgentToolConversationResult {
        require(request.input.isNotBlank()) { "消息内容不能为空" }
        val requestedNames = request.selectedToolNames()
        val prepared = registryAssembler.prepare(request.executionContext, requestedNames)
        val descriptors = request.tools
            .filter { tool -> tool.name in requestedNames }
            .map { declared ->
                prepared.registry.getToolOrNull(declared.name)?.descriptor ?: declared.toToolDescriptor()
            }
        val model = resolveOpenAIModel(request.modelId)
        val history = preparePromptHistory(
            messages = request.messages.dropLast(1).map(AgentMessage::conversationProjection),
            input = request.input,
            contextWindow = model.contextWindow(),
            maxOutputTokens = model.outputLimit(),
        )
        var prompt = buildConversationPrompt(
            model = model,
            history = history,
            input = request.input,
            reasoningEffort = request.reasoningEffort,
            instructions = request.instructions
                .withPageContext(request.executionContext)
                .withTextFormat(request.textFormat),
            schema = request.textFormat.toTextSchema(),
        ).withToolChoice(request.toolChoice)
        if (request.continuations.isNotEmpty()) {
            val continuationMessages = mutableListOf<Message>()
            for (continuation in request.continuations) {
                val continuationOutput = continuation.resolve(prepared, observer)
                continuationMessages += Message.Assistant(
                    MessagePart.Tool.Call(
                        id = continuation.providerCallId,
                        tool = continuation.name,
                        args = continuation.arguments,
                    ),
                    ResponseMetaInfo.Empty,
                )
                continuationMessages += Message.User(
                    MessagePart.Tool.Result(
                        id = continuation.providerCallId,
                        tool = continuation.name,
                        output = continuationOutput,
                    ),
                    RequestMetaInfo.Empty,
                )
            }
            prompt = prompt.withMessages { messages ->
                messages + continuationMessages
            }
        }
        val output = mutableListOf<AgentToolConversationOutput>()
        var usage = AgentContextUsage(
            inputTokens = 0,
            outputTokens = 0,
            totalTokens = 0,
            contextWindow = model.contextWindow(),
            contextWindowEstimated = isEstimatedOpenAIModel(model.id),
            compactedMessages = history.compactedMessages,
        )
        var toolCallCount = 0

        observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.RUNNING, "正在处理工具对话"))
        return try {
            repeat(MAX_TOOL_ITERATIONS) {
                val modelResult = modelRunner.executePrompt(
                    connection = request.connection,
                    prompt = prompt,
                    model = model,
                    history = history,
                    observer = observer,
                    tools = descriptors,
                )
                usage += modelResult.contextUsage
                val calls = modelResult.message.parts.filterIsInstance<MessagePart.Tool.Call>()
                val text = modelResult.text.trim()
                if (text.isNotEmpty()) output += AgentToolConversationOutput.Text(text)
                if (calls.isEmpty()) {
                    request.textFormat.validateResponseText(text)
                    observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.COMPLETED, "工具对话已完成"))
                    return AgentToolConversationResult(
                        output = output,
                        contextUsage = usage,
                        resolvedCallIds = request.continuations.mapTo(linkedSetOf()) { continuation -> continuation.callId },
                    )
                }

                val remaining = request.maxToolCalls?.minus(toolCallCount)
                if (remaining != null && calls.size > remaining) {
                    observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.COMPLETED, "已达到工具调用上限"))
                    return AgentToolConversationResult(
                        output = output,
                        contextUsage = usage,
                        incompleteReason = "max_tool_calls",
                        resolvedCallIds = request.continuations.mapTo(linkedSetOf()) { continuation -> continuation.callId },
                    )
                }
                toolCallCount += calls.size

                val executions = calls.mapIndexed { index, call ->
                    val localTool = prepared.registry.getToolOrNull(call.tool)
                    val policy = prepared.policies[call.tool]
                    val handling = when {
                        localTool == null || policy == null -> AgentFunctionCallHandling.CLIENT_REQUIRED
                        policy.confirmation == AgentToolConfirmation.REQUIRED ->
                            AgentFunctionCallHandling.CONFIRMATION_REQUIRED
                        else -> AgentFunctionCallHandling.SERVER_EXECUTED
                    }
                    output += AgentToolConversationOutput.FunctionCall(
                        providerCallId = call.id,
                        name = call.tool,
                        arguments = call.args,
                        handling = handling,
                    )
                    ToolExecution(
                        call = call,
                        tool = localTool,
                        policy = policy,
                        handling = handling,
                        eventKey = call.id ?: "tool_${toolCallCount - calls.size + index}",
                    )
                }
                if (executions.any { execution -> execution.handling != AgentFunctionCallHandling.SERVER_EXECUTED }) {
                    observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.COMPLETED, "等待工具结果"))
                    return AgentToolConversationResult(
                        output = output,
                        contextUsage = usage,
                        resolvedCallIds = request.continuations.mapTo(linkedSetOf()) { continuation -> continuation.callId },
                    )
                }

                val results = if (request.parallelToolCalls) {
                    coroutineScope {
                        executions.map { execution -> async { execution.execute(observer) } }.awaitAll()
                    }
                } else {
                    executions.map { execution -> execution.execute(observer) }
                }
                prompt = prompt.withMessages { messages ->
                    messages + modelResult.message + Message.User(results, RequestMetaInfo.Empty)
                }
            }

            observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.COMPLETED, "已达到工具迭代上限"))
            AgentToolConversationResult(
                output = output,
                contextUsage = usage,
                incompleteReason = "max_tool_calls",
                resolvedCallIds = request.continuations.mapTo(linkedSetOf()) { continuation -> continuation.callId },
            )
        } catch (error: CancellationException) {
            observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.CANCELLED, "已取消工具对话"))
            throw error
        } catch (error: Exception) {
            observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.FAILED, "工具对话执行失败"))
            throw error
        }
    }
}

private suspend fun AgentToolContinuation.resolve(
    prepared: AgentToolSet,
    observer: suspend (AgentRunEvent) -> Unit,
): String {
    if (!executeLocally) return checkNotNull(output)
    val tool = prepared.registry.getToolOrNull(name)
        ?: throw AgentResponseProtocolException(
            message = "confirmed tool is not available for this request",
            param = "tools",
            errorCode = "tool_not_available",
        )
    val policy = prepared.policies[name]
        ?: throw IllegalStateException("Koog 工具缺少执行策略: $name")
    if (policy.confirmation != AgentToolConfirmation.REQUIRED) {
        throw AgentResponseProtocolException(
            message = "tool confirmation no longer matches the registered policy",
            param = "input.call_id",
            errorCode = "tool_policy_changed",
            httpStatus = 409,
        )
    }
    val eventKey = providerCallId
    observer(toolRunEvent(AgentRunState.RUNNING, name, eventKey))
    return try {
        val result = withTimeout(policy.timeoutMillis) { tool.executeJson(arguments) }
        observer(toolRunEvent(AgentRunState.COMPLETED, name, eventKey))
        result
    } catch (error: CancellationException) {
        observer(toolRunEvent(AgentRunState.CANCELLED, name, eventKey))
        throw error
    } catch (error: Exception) {
        observer(toolRunEvent(AgentRunState.FAILED, name, eventKey))
        throw error
    }
}

private data class ToolExecution(
    val call: MessagePart.Tool.Call,
    val tool: ToolBase<*, *>?,
    val policy: AgentToolPolicy?,
    val handling: AgentFunctionCallHandling,
    val eventKey: String,
) {
    suspend fun execute(observer: suspend (AgentRunEvent) -> Unit): MessagePart.Tool.Result {
        check(handling == AgentFunctionCallHandling.SERVER_EXECUTED)
        val executableTool = checkNotNull(tool)
        val executionPolicy = checkNotNull(policy)
        observer(toolRunEvent(AgentRunState.RUNNING, call.tool, eventKey))
        return try {
            val output = withTimeout(executionPolicy.timeoutMillis) {
                executableTool.executeJson(call.args)
            }
            observer(toolRunEvent(AgentRunState.COMPLETED, call.tool, eventKey))
            MessagePart.Tool.Result(
                id = call.id,
                tool = call.tool,
                output = output,
            )
        } catch (error: CancellationException) {
            observer(toolRunEvent(AgentRunState.CANCELLED, call.tool, eventKey))
            throw error
        } catch (error: Exception) {
            observer(toolRunEvent(AgentRunState.FAILED, call.tool, eventKey))
            throw error
        }
    }
}

private fun toolRunEvent(
    state: AgentRunState,
    toolName: String,
    key: String,
): AgentRunEvent {
    val label = when (state) {
        AgentRunState.RUNNING -> "正在执行工具 $toolName"
        AgentRunState.COMPLETED -> "已执行工具 $toolName"
        AgentRunState.FAILED -> "工具 $toolName 执行失败"
        AgentRunState.CANCELLED -> "已取消工具 $toolName"
    }
    return AgentRunEvent(
        phase = AgentRunPhase.TOOL,
        state = state,
        label = label,
        key = key,
    )
}

@Suppress("UNCHECKED_CAST")
private suspend fun ToolBase<*, *>.executeJson(arguments: String): String {
    val typed = this as ToolBase<Any?, Any?>
    val serializer = koogToolSerializer
    val rawArguments = serializer.decodeJSONElementFromString(arguments) as? JSONObject
        ?: throw AgentResponseProtocolException(
            message = "tool arguments must be a JSON object",
            param = "input",
            errorCode = "invalid_tool_arguments",
        )
    val decoded = typed.decodeArgs(rawArguments, serializer)
    val result = typed.execute(decoded, ai.koog.agents.core.tools.ToolCallMetadata.EMPTY)
    return typed.encodeResultToString(result, serializer)
}

private fun AgentToolConversationRequest.selectedToolNames(): Set<String> {
    val declared = tools.map(AgentResponseFunctionTool::name).toSet()
    if (toolChoice.isString && toolChoice.stringValue() == "none") return emptySet()
    if (!toolChoice.isObject) return declared
    return when (toolChoice["type"]?.stringValue()) {
        "function" -> setOf(toolChoice["name"]?.stringValue().orEmpty()).also { selected ->
            if (!declared.containsAll(selected)) {
                throw AgentResponseProtocolException(
                    message = "tool_choice references an undeclared function",
                    param = "tool_choice.name",
                    errorCode = "invalid_tool_choice",
                )
            }
        }

        "allowed_tools" -> toolChoice["tools"]
            ?.mapNotNull { item -> item["name"]?.stringValue() }
            ?.toSet()
            ?.also { selected ->
                if (!declared.containsAll(selected)) {
                    throw AgentResponseProtocolException(
                        message = "tool_choice references an undeclared function",
                        param = "tool_choice.tools",
                        errorCode = "invalid_tool_choice",
                    )
                }
            }
            ?: emptySet()

        else -> declared
    }
}

private fun Prompt.withToolChoice(toolChoice: JsonNode): Prompt {
    val choice = when {
        toolChoice.isString -> when (toolChoice.stringValue()) {
            "none" -> LLMParams.ToolChoice.None
            "required" -> LLMParams.ToolChoice.Required
            else -> LLMParams.ToolChoice.Auto
        }

        toolChoice["type"]?.stringValue() == "function" ->
            LLMParams.ToolChoice.Named(toolChoice["name"].stringValue())

        toolChoice["type"]?.stringValue() == "allowed_tools" &&
            toolChoice["mode"]?.stringValue() == "required" -> LLMParams.ToolChoice.Required

        else -> LLMParams.ToolChoice.Auto
    }
    return withParams(params.copy(toolChoice = choice))
}

private fun AgentResponseFunctionTool.toToolDescriptor(): ToolDescriptor {
    val root = parameters.requireSchemaObject("tools.parameters")
    val properties = root["properties"]?.requireSchemaObject("tools.parameters.properties")
        ?.properties()
        ?.asSequence()
        ?.associate { property -> property.key to property.value }
        .orEmpty()
    val required: Set<String> = root["required"]?.let { node ->
        if (!node.isArray || node.any { item -> !item.isString }) {
            throw invalidToolSchema("required must be an array of strings")
        }
        node.toList().map { item -> item.stringValue() }.toSet()
    }.orEmpty()
    val parameters = properties.map { (parameterName, schema) ->
        ToolParameterDescriptor(
            name = parameterName,
            description = schema["description"]?.stringValue().orEmpty(),
            type = schema.toToolParameterType("tools.parameters.properties.$parameterName"),
        )
    }
    return ToolDescriptor(
        name = name,
        description = description.orEmpty(),
        requiredParameters = parameters.filter { parameter -> parameter.name in required },
        optionalParameters = parameters.filterNot { parameter -> parameter.name in required },
    )
}

private fun JsonNode.toToolParameterType(param: String): ToolParameterType {
    val enumValues = get("enum")
    if (enumValues != null) {
        if (!enumValues.isArray || enumValues.any { item -> !item.isString }) {
            throw invalidToolSchema("$param.enum must contain only strings")
        }
        return ToolParameterType.Enum(
            enumValues.toList().map { item -> item.stringValue() }.toTypedArray(),
        )
    }
    return when (get("type")?.stringValue()) {
        "string" -> ToolParameterType.String
        "integer" -> ToolParameterType.Integer
        "number" -> ToolParameterType.Float
        "boolean" -> ToolParameterType.Boolean
        "array" -> ToolParameterType.List(
            get("items")?.toToolParameterType("$param.items")
                ?: throw invalidToolSchema("$param.items is required"),
        )

        "object" -> {
            val properties = get("properties")?.requireSchemaObject("$param.properties")
                ?.properties()
                ?.asSequence()
                ?.map { property ->
                    ToolParameterDescriptor(
                        name = property.key,
                        description = property.value["description"]?.stringValue().orEmpty(),
                        type = property.value.toToolParameterType("$param.properties.${property.key}"),
                    )
                }
                ?.toList()
                .orEmpty()
            val required: List<String> = get("required")
                ?.toList()
                ?.map { item -> item.stringValue() }
                .orEmpty()
            ToolParameterType.Object(
                properties = properties,
                requiredProperties = required,
                additionalProperties = get("additionalProperties")?.booleanValue(),
            )
        }

        else -> throw invalidToolSchema("$param.type is unsupported")
    }
}

private fun JsonNode.requireSchemaObject(param: String): JsonNode {
    if (!isObject) throw invalidToolSchema("$param must be an object")
    return this
}

private fun invalidToolSchema(message: String): AgentResponseProtocolException = AgentResponseProtocolException(
    message = message,
    param = "tools",
    errorCode = "invalid_tool_schema",
)

private fun String?.withPageContext(context: AgentExecutionContext): String? {
    val page = context.pageContext ?: return this
    val rendered = buildString {
        append("页面场景: ").appendLine(page.scene)
        if (page.resourceRefs.isNotEmpty()) {
            append("资源引用: ")
            appendLine(page.resourceRefs.joinToString { reference -> "${reference.type}:${reference.id}" })
        }
        page.draft?.let { draft -> append("未保存草稿: ").appendLine(draft.toString()) }
        page.state?.let { state -> append("页面状态: ").appendLine(state.toString()) }
    }.trim()
    return listOfNotNull(this?.takeIf(String::isNotBlank), rendered).joinToString("\n\n")
}

private operator fun AgentContextUsage.plus(other: AgentContextUsage): AgentContextUsage = copy(
    inputTokens = inputTokens + other.inputTokens,
    outputTokens = outputTokens + other.outputTokens,
    totalTokens = totalTokens + other.totalTokens,
    compactedMessages = maxOf(compactedMessages, other.compactedMessages),
)

private const val MAX_TOOL_ITERATIONS = 32
private val koogToolSerializer = JacksonSerializer(
    ObjectMapper().registerModule(KotlinModule.Builder().build()),
)
