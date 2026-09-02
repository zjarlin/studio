package site.addzero.biz.system.agent.response

import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.response.execution.AgentRunTraceItem
import site.addzero.biz.system.agent.response.AgentResponse
import site.addzero.biz.system.agent.response.AgentResponseContentPartEvent
import site.addzero.biz.system.agent.response.AgentResponseEventSink
import site.addzero.biz.system.agent.response.AgentResponseFunctionArgumentsDeltaEvent
import site.addzero.biz.system.agent.response.AgentResponseFunctionArgumentsDoneEvent
import site.addzero.biz.system.agent.response.AgentResponseFunctionCall
import site.addzero.biz.system.agent.response.AgentResponseLifecycleEvent
import site.addzero.biz.system.agent.response.AgentResponseMessage
import site.addzero.biz.system.agent.response.AgentResponseOutputContent
import site.addzero.biz.system.agent.response.AgentResponseOutputItemEvent
import site.addzero.biz.system.agent.response.AgentResponseOutputTextDeltaEvent
import site.addzero.biz.system.agent.response.AgentResponseOutputTextDoneEvent
import site.addzero.biz.system.agent.response.AgentResponseRunEvent
import site.addzero.biz.system.agent.response.AgentResponseStatus
import site.addzero.biz.system.agent.response.AgentResponseStreamEvent
import java.util.concurrent.atomic.AtomicInteger

internal class AgentResponseEventEmitter(
    private val sink: AgentResponseEventSink?,
) {
    private val sequence = AtomicInteger()

    fun nextSequence(): Int = sequence.getAndIncrement()

    suspend fun emit(event: AgentResponseStreamEvent) {
        sink?.emit(event)
    }

    suspend fun emitRun(responseId: String, item: AgentRunTraceItem) {
        emit(
            AgentResponseRunEvent(
                responseId = responseId,
                eventId = item.id,
                phase = item.phase.name.lowercase(),
                state = item.state.name.lowercase(),
                label = item.label,
                sequenceNumber = nextSequence(),
            ),
        )
    }

    suspend fun emitData(responseId: String, message: AgentMessage) {
        message.parts
            .filter { part -> part.type.startsWith("data-") && part.type !in INTERNAL_DATA_PART_TYPES }
            .forEach { part ->
                emit(
                    AgentResponseDataEvent(
                        responseId = responseId,
                        itemId = message.id,
                        eventId = part.id ?: "${message.id}-${part.type}",
                        dataType = part.type,
                        data = part.data.orEmpty(),
                        sequenceNumber = nextSequence(),
                    ),
                )
            }
    }

    suspend fun emitCompleted(response: AgentResponse) {
        response.output.forEachIndexed { outputIndex, item ->
            when (item) {
                is AgentResponseMessage -> emitMessage(item, outputIndex)
                is AgentResponseFunctionCall -> emitFunctionCall(item, outputIndex)
            }
        }
        val terminalType = when (response.status) {
            AgentResponseStatus.incomplete -> "response.incomplete"
            AgentResponseStatus.failed -> "response.failed"
            else -> "response.completed"
        }
        emit(AgentResponseLifecycleEvent(terminalType, response, nextSequence()))
    }

    private suspend fun emitMessage(message: AgentResponseMessage, outputIndex: Int) {
        val pendingMessage = message.copy(status = AgentResponseStatus.in_progress, content = emptyList())
        emit(AgentResponseOutputItemEvent("response.output_item.added", pendingMessage, outputIndex, nextSequence()))
        message.content.forEachIndexed { contentIndex, finalPart ->
            val emptyPart = AgentResponseOutputContent(text = "")
            emit(
                AgentResponseContentPartEvent(
                    "response.content_part.added",
                    emptyPart,
                    message.id,
                    outputIndex,
                    contentIndex,
                    nextSequence(),
                ),
            )
            emit(
                AgentResponseOutputTextDeltaEvent(
                    itemId = message.id,
                    outputIndex = outputIndex,
                    contentIndex = contentIndex,
                    delta = finalPart.text,
                    sequenceNumber = nextSequence(),
                ),
            )
            emit(
                AgentResponseOutputTextDoneEvent(
                    itemId = message.id,
                    outputIndex = outputIndex,
                    contentIndex = contentIndex,
                    text = finalPart.text,
                    sequenceNumber = nextSequence(),
                ),
            )
            emit(
                AgentResponseContentPartEvent(
                    "response.content_part.done",
                    finalPart,
                    message.id,
                    outputIndex,
                    contentIndex,
                    nextSequence(),
                ),
            )
        }
        emit(AgentResponseOutputItemEvent("response.output_item.done", message, outputIndex, nextSequence()))
    }

    private suspend fun emitFunctionCall(call: AgentResponseFunctionCall, outputIndex: Int) {
        val pendingCall = call.copy(status = AgentResponseStatus.in_progress, arguments = "")
        emit(AgentResponseOutputItemEvent("response.output_item.added", pendingCall, outputIndex, nextSequence()))
        emit(
            AgentResponseFunctionArgumentsDeltaEvent(
                itemId = call.id,
                outputIndex = outputIndex,
                delta = call.arguments,
                sequenceNumber = nextSequence(),
            ),
        )
        emit(
            AgentResponseFunctionArgumentsDoneEvent(
                itemId = call.id,
                outputIndex = outputIndex,
                name = call.name,
                arguments = call.arguments,
                sequenceNumber = nextSequence(),
            ),
        )
        emit(AgentResponseOutputItemEvent("response.output_item.done", call, outputIndex, nextSequence()))
    }
}

private val INTERNAL_DATA_PART_TYPES = setOf("data-context", "data-observation")
