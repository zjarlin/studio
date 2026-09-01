package site.addzero.biz.system.agent.response.controller

import io.ktor.http.ContentType
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.response.respondTextWriter
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.util.getValue
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import site.addzero.biz.system.agent.response.AgentResponseCreateRequest
import site.addzero.biz.system.agent.response.AgentResponseErrorEvent
import site.addzero.biz.system.agent.response.AgentResponseProtocol
import site.addzero.biz.system.agent.response.AgentResponseProtocolException
import site.addzero.biz.system.agent.response.generated.service.AgentResponsesService
import java.util.UUID

internal fun Route.installAgentResponseEndpoints(service: AgentResponsesService) {
    post("/responses") {
        val request = try {
            AgentResponseProtocol.parseCreateRequest(call.receiveProtocolJson())
        } catch (error: AgentResponseProtocolException) {
            call.respondProtocolError(error)
            return@post
        }
        if (request.stream) {
            call.streamResponse(service, request)
            return@post
        }
        call.respondProtocol {
            service.create(request, call.agentActor(), null)
        }
    }
    get("/responses/{response_id}") {
        call.respondProtocol {
            val response_id: String by call.pathParameters
            service.retrieve(response_id.requireOpaqueId("response_id", "resp_"), call.agentActor())
        }
    }
    post("/responses/{response_id}/cancel") {
        call.respondProtocol {
            val response_id: String by call.pathParameters
            service.cancel(response_id.requireOpaqueId("response_id", "resp_"), call.agentActor())
        }
    }
    post("/conversations") {
        call.respondProtocol {
            val root = call.receiveProtocolJson()
            val request = AgentResponseProtocol.parseConversationCreateRequest(root)
            service.createConversation(request, call.agentActor())
        }
    }
}

private suspend fun ApplicationCall.streamResponse(
    service: AgentResponsesService,
    request: AgentResponseCreateRequest,
) {
    respondTextWriter(ContentType.Text.EventStream) {
        coroutineScope {
            val writeMutex = Mutex()
            suspend fun writeEvent(type: String, payload: Any) {
                val json = responseProtocolMapper.writeValueAsString(payload)
                writeMutex.withLock {
                    write("event: $type\n")
                    write("data: $json\n\n")
                    flush()
                }
            }
            val heartbeat = launch {
                while (isActive) {
                    delay(SSE_HEARTBEAT_INTERVAL_MILLIS)
                    writeMutex.withLock {
                        write(": heartbeat\n\n")
                        flush()
                    }
                }
            }
            try {
                service.create(
                    request = request,
                    actor = agentActor(),
                    events = { event -> writeEvent(event.type, event) },
                )
            } catch (error: AgentResponseProtocolException) {
                val event = AgentResponseErrorEvent(
                    code = error.errorCode,
                    message = error.message.orEmpty(),
                    param = error.param,
                    sequenceNumber = 0,
                )
                writeEvent(event.type, event)
            } catch (error: Exception) {
                val requestId = UUID.randomUUID().toString()
                application.environment.log.error("Responses 流执行失败，requestId=$requestId", error)
                val event = AgentResponseErrorEvent(
                    code = "server_error",
                    message = "Agent execution failed. Request ID: $requestId",
                    sequenceNumber = 0,
                )
                writeEvent(event.type, event)
            } finally {
                heartbeat.cancelAndJoin()
                if (currentCoroutineContext().isActive) {
                    writeMutex.withLock {
                        write("data: [DONE]\n\n")
                        flush()
                    }
                }
            }
        }
    }
}

private fun String.requireOpaqueId(name: String, prefix: String): String {
    val value = trim()
    if (!value.startsWith(prefix) || value.length == prefix.length) {
        throw AgentResponseProtocolException(
            message = "$name is invalid",
            param = name,
            errorCode = "invalid_parameter",
        )
    }
    return value
}

private const val SSE_HEARTBEAT_INTERVAL_MILLIS = 5_000L
