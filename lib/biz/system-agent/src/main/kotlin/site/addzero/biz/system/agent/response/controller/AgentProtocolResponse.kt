package site.addzero.biz.system.agent.response.controller

import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.plugins.BadRequestException
import io.ktor.server.plugins.ContentTransformationException
import io.ktor.server.request.receive
import io.ktor.server.response.respondText
import site.addzero.biz.system.agent.response.AgentApiError
import site.addzero.biz.system.agent.response.AgentApiErrorDetail
import site.addzero.biz.system.agent.response.AgentResponseProtocolException
import tools.jackson.databind.JsonNode
import tools.jackson.databind.json.JsonMapper
import tools.jackson.module.kotlin.kotlinModule
import java.util.UUID

internal suspend fun ApplicationCall.receiveProtocolJson(): JsonNode = try {
    receive()
} catch (error: ContentTransformationException) {
    throw invalidJsonError()
} catch (error: BadRequestException) {
    throw invalidJsonError()
}

internal suspend fun ApplicationCall.respondProtocol(block: suspend () -> Any) {
    try {
        val body = block()
        respondProtocolJson(HttpStatusCode.OK, body)
    } catch (error: AgentResponseProtocolException) {
        respondProtocolError(error)
    } catch (error: Exception) {
        val requestId = UUID.randomUUID().toString()
        application.environment.log.error("Responses 请求失败，requestId=$requestId", error)
        val body = AgentApiError(
            AgentApiErrorDetail(
                message = "Agent request failed. Request ID: $requestId",
                type = "server_error",
                code = "server_error",
            ),
        )
        respondProtocolJson(
            HttpStatusCode.InternalServerError,
            body,
        )
    }
}

internal suspend fun ApplicationCall.respondProtocolError(error: AgentResponseProtocolException) {
    val status = HttpStatusCode.fromValue(error.httpStatus)
    val body = error.toError()
    respondProtocolJson(status, body)
}

private suspend fun ApplicationCall.respondProtocolJson(status: HttpStatusCode, value: Any) {
    val text = responseProtocolMapper.writeValueAsString(value)
    response.status(status)
    respondText(
        text = text,
        contentType = ContentType.Application.Json,
    )
}

private fun invalidJsonError() = AgentResponseProtocolException(
    message = "request body is not valid JSON",
    param = null,
    errorCode = "invalid_json",
)

internal val responseProtocolMapper = JsonMapper.builder()
    .addModule(kotlinModule())
    .build()
