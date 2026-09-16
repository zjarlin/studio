package site.addzero.biz.iot.assembly.generated.controller

import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.NullBody
import io.ktor.server.application.call
import io.ktor.server.util.getValue
import io.ktor.server.plugins.origin
import io.ktor.server.request.receive
import io.ktor.server.request.receiveNullable
import io.ktor.server.request.uri
import io.ktor.server.response.*
import io.ktor.server.routing.*
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.*
import site.addzero.iot.runtime.ActionResult
import site.addzero.platform.core.BusinessException
import site.addzero.platform.web.markRawResponse
import site.addzero.platform.web.respondRaw
import tools.jackson.databind.ObjectMapper
import java.util.UUID

@Single
class IotThingDescriptionController(private val descriptions: ThingDescriptionService, private val reader: AssemblyReader,
    private val operations: DeviceOperations, private val queries: TelemetryQueries, private val mapper: ObjectMapper) {
    fun install(parent: Route, kind: AssemblyKind) {
        parent.get("/description") {
            val owner = call.assemblyOwner(kind)
            val origin = call.request.origin
            val baseUrl = "${origin.scheme}://${origin.serverHost}:${origin.serverPort}" + call.request.uri.substringBefore("/description")
            val description = descriptions.describe(owner, baseUrl)
            call.markRawResponse()
            val contentType = ContentType.parse("application/td+json")
            call.respondText(description, contentType)
        }
        parent.route("/thing") {
            get("/properties/{key}") {
                val owner = call.assemblyOwner(kind)
                val key = requireNotNull(call.parameters["key"])
                val sample = operations.preview(owner, setOf(key)).single()
                if (sample.quality != "OK") throw BusinessException(503, "属性读取质量：${sample.quality}")
                val response = sample.value ?: NullBody
                call.respondRaw(response)
            }
            put("/properties/{key}") {
                val owner = call.assemblyOwner(kind)
                val key = requireNotNull(call.parameters["key"])
                val value = call.receive<Any>()
                val input = DeviceOperationInput(call.request.headers["Idempotency-Key"] ?: UUID.randomUUID().toString(), reader.get(owner).revision, key, value)
                val record = operations.execute(owner, "WRITE", input)
                if (record.state != "SUCCEEDED") throw BusinessException(409, "设备写入状态：${record.state}，操作记录：${record.id}")
                call.markRawResponse()
                val response = HttpStatusCode.NoContent
                call.respond(response)
            }
            post("/actions/{key}") {
                val owner = call.assemblyOwner(kind)
                val key = requireNotNull(call.parameters["key"])
                val value = call.receiveNullable<Any>()
                val input = DeviceOperationInput(call.request.headers["Idempotency-Key"] ?: UUID.randomUUID().toString(), reader.get(owner).revision, key, value)
                val record = operations.execute(owner, "INVOKE", input)
                if (record.state != "SUCCEEDED") throw BusinessException(409, "设备动作状态：${record.state}，操作记录：${record.id}")
                val result = mapper.convertValue(record.result, ActionResult::class.java)
                val response = result.outputs.singleOrNull() ?: result.outputs.takeIf { it.isNotEmpty() } ?: NullBody
                call.respondRaw(response)
            }
            get("/events/{key}") {
                val owner = call.assemblyOwner(kind)
                val key = requireNotNull(call.parameters["key"])
                require(reader.get(owner).configuration.events.any { it.key == key }) { "事件尚未绑定" }
                val after: String? by call.queryParameters
                var cursor = call.request.headers["Last-Event-ID"] ?: after ?: "0"
                call.markRawResponse()
                val eventType = ContentType.Text.EventStream
                call.respondTextWriter(eventType) {
                    while (currentCoroutineContext().isActive) {
                        val events = queries.events(owner, cursor, 200)
                        events.forEach { event ->
                            cursor = event.id
                            if (event.key == key) write("id: ${event.id}\ndata: ${mapper.writeValueAsString(event.data)}\n\n")
                        }
                        if (events.isEmpty()) write(": heartbeat\n\n")
                        flush()
                        delay(1000)
                    }
                }
            }
        }
    }
}
