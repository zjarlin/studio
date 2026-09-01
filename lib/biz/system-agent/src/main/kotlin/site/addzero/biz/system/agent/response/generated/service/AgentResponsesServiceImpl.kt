package site.addzero.biz.system.agent.response.generated.service

import site.addzero.biz.system.agent.conversation.generated.service.AgentConversationServiceImpl

import site.addzero.biz.system.agent.response.*

import kotlinx.coroutines.CancellationException
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.context.generated.service.AgentContextSnapshotService
import site.addzero.biz.system.agent.context.AgentResolvedContextSnapshot
import site.addzero.biz.system.agent.conversation.AgentActor
import site.addzero.biz.system.agent.conversation.AgentExecutionRequest
import site.addzero.biz.system.agent.conversation.AgentMessageRole
import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.response.execution.AgentRunTrace
import site.addzero.biz.system.agent.response.AgentConversation
import site.addzero.biz.system.agent.response.AgentConversationCreateRequest
import site.addzero.biz.system.agent.response.AgentResponse
import site.addzero.biz.system.agent.response.AgentResponseConversationReference
import site.addzero.biz.system.agent.response.AgentResponseCreateRequest
import site.addzero.biz.system.agent.response.AgentResponseError
import site.addzero.biz.system.agent.response.AgentResponseErrorEvent
import site.addzero.biz.system.agent.response.AgentResponseEventSink
import site.addzero.biz.system.agent.response.AgentResponseFunctionCall
import site.addzero.biz.system.agent.response.AgentResponseIncompleteDetails
import site.addzero.biz.system.agent.response.AgentResponseLifecycleEvent
import site.addzero.biz.system.agent.response.AgentResponseMessage
import site.addzero.biz.system.agent.response.AgentResponseOutputContent
import site.addzero.biz.system.agent.response.AgentResponseProtocolException
import site.addzero.biz.system.agent.response.AgentResponseStatus
import site.addzero.biz.system.agent.response.AgentResponseTaskManager
import site.addzero.biz.system.agent.response.generated.service.AgentResponsesService
import site.addzero.biz.system.agent.tool.AgentExecutionContext
import site.addzero.biz.system.agent.tool.AgentFunctionCallHandling
import site.addzero.biz.system.agent.tool.AgentToolCallPersistence
import site.addzero.biz.system.agent.tool.AgentToolContinuation
import site.addzero.biz.system.agent.tool.AgentToolConversationAgent
import site.addzero.biz.system.agent.tool.AgentToolConversationOutput
import site.addzero.biz.system.agent.tool.AgentToolConversationRequest
import site.addzero.biz.system.agent.tool.AgentToolConversationResult

@Single
internal class AgentResponsesServiceImpl(
    private val persistence: AgentResponsePersistence,
    private val toolCalls: AgentToolCallPersistence,
    private val runtime: AgentConversationServiceImpl,
    private val toolConversationAgent: AgentToolConversationAgent,
    private val contextSnapshotService: AgentContextSnapshotService,
    private val taskManager: AgentResponseTaskManager,
) : AgentResponsesService {
    override suspend fun create(
        request: AgentResponseCreateRequest,
        actor: AgentActor,
        events: AgentResponseEventSink?,
    ): AgentResponse {
        actor.requireResponsesIdentity()
        val resolution = persistence.resolveConversation(request, actor)
        val pageContext = resolvePageContext(request, actor)
        val continuations = toolCalls.claimContinuations(request, actor, resolution)
        val inputMessages = request.input.toMessages()
        val input = inputMessages.lastOrNull { message -> message.role == AgentMessageRole.user }
            ?.textContent()
            ?.trim()
            .orEmpty()
        if (input.isEmpty() && continuations.isEmpty()) {
            throw AgentResponseProtocolException(
                message = "input must contain a user message or function_call_output",
                param = "input",
                errorCode = "missing_required_parameter",
            )
        }
        val responseId = newAgentResponseId()
        val initialStatus = if (request.background) AgentResponseStatus.queued else AgentResponseStatus.in_progress
        val initial = newResponse(request, responseId, resolution.publicReference, initialStatus)
        if (request.store) {
            persistence.saveResponse(initial, resolution.entity, actor, SaveMode.INSERT_ONLY)
        }
        if (request.background) {
            taskManager.launch(responseId) {
                execute(
                    request,
                    actor,
                    resolution,
                    initial.copy(status = AgentResponseStatus.in_progress),
                    pageContext,
                    inputMessages,
                    continuations,
                    null,
                )
            }
            return initial
        }

        val emitter = AgentResponseEventEmitter(events)
        emitter.emit(AgentResponseLifecycleEvent("response.created", initial, emitter.nextSequence()))
        emitter.emit(AgentResponseLifecycleEvent("response.in_progress", initial, emitter.nextSequence()))
        return execute(request, actor, resolution, initial, pageContext, inputMessages, continuations, emitter)
    }

    override suspend fun retrieve(responseId: String, actor: AgentActor): AgentResponse {
        actor.requireResponsesIdentity()
        return persistence.requireOwnedResponse(responseId, actor).payload
    }

    override suspend fun cancel(responseId: String, actor: AgentActor): AgentResponse {
        actor.requireResponsesIdentity()
        val stored = persistence.requireOwnedResponse(responseId, actor)
        if (!stored.background) {
            throw AgentResponseProtocolException(
                message = "only background responses can be cancelled",
                param = "response_id",
                errorCode = "invalid_response_state",
            )
        }
        if (stored.status !in setOf(AgentResponseStatus.queued, AgentResponseStatus.in_progress)) {
            throw AgentResponseProtocolException(
                message = "response is not cancellable in status ${stored.status}",
                param = "response_id",
                errorCode = "invalid_response_state",
                httpStatus = 409,
            )
        }
        taskManager.cancel(responseId)
        val cancelled = stored.payload.copy(
            status = AgentResponseStatus.cancelled,
            completedAt = currentEpochSeconds(),
        )
        persistence.saveResponse(cancelled, stored.conversation, actor, SaveMode.UPDATE_ONLY, stored.id)
        return cancelled
    }

    override suspend fun createConversation(
        request: AgentConversationCreateRequest,
        actor: AgentActor,
    ): AgentConversation {
        actor.requireResponsesIdentity()
        return persistence.createConversation(request, actor)
    }

    private suspend fun execute(
        request: AgentResponseCreateRequest,
        actor: AgentActor,
        resolution: AgentConversationResolution,
        initial: AgentResponse,
        pageContext: AgentResolvedContextSnapshot?,
        inputMessages: List<AgentMessage>,
        continuations: List<AgentToolContinuation>,
        emitter: AgentResponseEventEmitter?,
    ): AgentResponse {
        val trace = AgentRunTrace(initial.id) { item ->
            if (request.runTraceEventsEnabled) {
                emitter?.emitRun(initial.id, item)
            }
        }
        var tracePersisted = false
        suspend fun persistTraceOnce() {
            if (tracePersisted) {
                return
            }
            tracePersisted = true
            persistence.persistRunTrace(trace, initial.id, resolution, actor)
        }
        return try {
            val priorMessages = resolution.entity
                ?.let { conversation -> persistence.conversationMessages(conversation.id) }
                .orEmpty()
            if (resolution.persistItems) {
                persistence.appendConversationItems(checkNotNull(resolution.entity), request.input.rawItems(), actor)
            }
            val messages = priorMessages + inputMessages
            var pendingCalls = emptyList<PendingAgentToolCall>()
            val completed = if (
                request.tools.isEmpty() &&
                continuations.isEmpty() &&
                request.text.format?.get("type")?.stringValue() in setOf(null, "text")
            ) {
                val assistant = runtime.respond(
                    command = AgentExecutionRequest(
                        modelId = request.model,
                        messages = messages,
                        context = pageContext.toAgentContext(),
                        reasoningEffort = request.reasoning.toAgentReasoningEffort(),
                        instructions = combinedInstructions(request),
                    ),
                    responseMessageId = newAgentMessageId(),
                    observer = trace::record,
                )
                emitter?.emitData(initial.id, assistant)
                completedResponse(initial, assistant)
            } else {
                val result = toolConversationAgent.respond(
                    request = AgentToolConversationRequest(
                        connection = runtime.agentConnection(),
                        messages = messages,
                        input = inputMessages.lastOrNull { message -> message.role == AgentMessageRole.user }
                            ?.textContent()
                            ?.takeIf(String::isNotBlank)
                            ?: CONTINUE_AFTER_TOOL_OUTPUT,
                        modelId = request.model,
                        instructions = combinedInstructions(request),
                        reasoningEffort = request.reasoning.toAgentReasoningEffort(),
                        textFormat = request.text.format,
                        executionContext = AgentExecutionContext(
                            actor = actor,
                            pageContext = pageContext,
                            responseId = initial.id,
                            conversationId = resolution.entity?.externalId,
                        ),
                        tools = request.tools,
                        toolChoice = request.toolChoice,
                        parallelToolCalls = request.parallelToolCalls,
                        maxToolCalls = request.maxToolCalls,
                        continuations = continuations,
                    ),
                    observer = trace::record,
                )
                val completion = completedResponse(initial, result)
                pendingCalls = completion.pendingCalls
                toolCalls.markResolved(result.resolvedCallIds, actor)
                completion.response
            }
            toolCalls.savePending(pendingCalls, initial, resolution.entity, pageContext, actor)
            persistTraceOnce()
            if (resolution.persistItems) {
                persistence.appendConversationItems(
                    checkNotNull(resolution.entity),
                    completed.output.map(responseMapper::valueToTree),
                    actor,
                )
            }
            if (request.store) {
                persistence.saveResponse(completed, resolution.entity, actor, SaveMode.UPDATE_ONLY)
            }
            emitter?.emitCompleted(completed)
            completed
        } catch (error: CancellationException) {
            persistTraceOnce()
            val cancelled = initial.copy(
                status = AgentResponseStatus.cancelled,
                completedAt = currentEpochSeconds(),
            )
            if (request.store) {
                persistence.saveResponse(cancelled, resolution.entity, actor, SaveMode.UPDATE_ONLY)
            }
            cancelled
        } catch (error: Exception) {
            persistTraceOnce()
            val failure = initial.copy(
                status = AgentResponseStatus.failed,
                error = AgentResponseError(
                    code = error.responseErrorCode(),
                    message = error.responseErrorMessage(),
                ),
                completedAt = currentEpochSeconds(),
            )
            if (request.store) {
                persistence.saveResponse(failure, resolution.entity, actor, SaveMode.UPDATE_ONLY)
            }
            emitter?.emit(
                AgentResponseErrorEvent(
                    code = failure.error?.code,
                    message = failure.error?.message.orEmpty(),
                    sequenceNumber = emitter.nextSequence(),
                ),
            )
            emitter?.emit(
                AgentResponseLifecycleEvent(
                    type = "response.failed",
                    response = failure,
                    sequenceNumber = emitter.nextSequence(),
                ),
            )
            failure
        }
    }

    private fun newResponse(
        request: AgentResponseCreateRequest,
        responseId: String,
        conversation: AgentResponseConversationReference?,
        status: AgentResponseStatus,
    ): AgentResponse = AgentResponse(
        id = responseId,
        createdAt = currentEpochSeconds(),
        status = status,
        instructions = request.instructions,
        model = request.model,
        parallelToolCalls = request.parallelToolCalls,
        previousResponseId = request.previousResponseId,
        reasoning = request.reasoning,
        store = request.store,
        text = request.text,
        toolChoice = request.toolChoice,
        tools = request.tools,
        metadata = request.metadata,
        background = request.background,
        conversation = conversation,
        maxToolCalls = request.maxToolCalls,
    )

    private fun completedResponse(initial: AgentResponse, message: AgentMessage): AgentResponse {
        val text = message.textContent()
        val usage = message.parts
            .firstOrNull { part -> part.type == "data-context" }
            ?.data
            .toResponseUsage()
        return initial.copy(
            status = AgentResponseStatus.completed,
            output = listOf(
                AgentResponseMessage(
                    id = message.id,
                    content = listOf(AgentResponseOutputContent(text = text)),
                ),
            ),
            usage = usage,
            completedAt = currentEpochSeconds(),
            outputText = text,
        )
    }

    private fun completedResponse(
        initial: AgentResponse,
        result: AgentToolConversationResult,
    ): AgentToolCompletion {
        val pendingCalls = mutableListOf<PendingAgentToolCall>()
        val output = result.output.map { item ->
            when (item) {
                is AgentToolConversationOutput.Text -> AgentResponseMessage(
                    id = newAgentMessageId(),
                    content = listOf(AgentResponseOutputContent(text = item.value)),
                )

                is AgentToolConversationOutput.FunctionCall -> {
                    val call = AgentResponseFunctionCall(
                        id = newAgentFunctionCallId(),
                        callId = newAgentToolCallId(),
                        name = item.name,
                        arguments = item.arguments,
                    )
                    if (item.handling != AgentFunctionCallHandling.SERVER_EXECUTED) {
                        pendingCalls += PendingAgentToolCall(call, item)
                    }
                    call
                }
            }
        }
        val text = result.output.filterIsInstance<AgentToolConversationOutput.Text>()
            .joinToString("\n") { item -> item.value }
        val incomplete = result.incompleteReason
        return AgentToolCompletion(
            response = initial.copy(
                status = if (incomplete == null) AgentResponseStatus.completed else AgentResponseStatus.incomplete,
                output = output,
                usage = result.contextUsage.toResponseUsage(),
                incompleteDetails = incomplete?.let(::AgentResponseIncompleteDetails),
                completedAt = currentEpochSeconds(),
                outputText = text,
            ),
            pendingCalls = pendingCalls,
        )
    }

    private suspend fun resolvePageContext(
        request: AgentResponseCreateRequest,
        actor: AgentActor,
    ): AgentResolvedContextSnapshot? = request.metadata[CONTEXT_SNAPSHOT_METADATA_KEY]
        ?.let { snapshotId -> contextSnapshotService.resolve(snapshotId, actor) }

    private fun combinedInstructions(request: AgentResponseCreateRequest): String? {
        val inputInstructions = request.input.rawItems().mapNotNull { item ->
            val role = item["role"]?.takeIf { value -> value.isString }?.stringValue()
            if (role == "system" || role == "developer") item.messageText() else null
        }
        return (listOfNotNull(request.instructions) + inputInstructions)
            .filter(String::isNotBlank)
            .joinToString("\n")
            .takeIf(String::isNotBlank)
    }
}
