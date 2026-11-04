package site.addzero.platform.web

import io.ktor.http.HttpStatusCode
import io.ktor.http.content.NullBody
import io.ktor.http.content.OutgoingContent
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.createApplicationPlugin
import io.ktor.server.response.respond
import io.ktor.server.response.responseType
import io.ktor.util.AttributeKey
import io.ktor.utils.io.ByteReadChannel
import kotlinx.coroutines.flow.Flow
import site.addzero.platform.core.CommonResult
import java.io.InputStream
import tools.jackson.databind.ObjectMapper

private val RESPONSE_MAPPER_KEY = AttributeKey<ObjectMapper>("PlatformResponseMapper")

/** Select a schema-specific JSON policy before the shared success envelope and HTTP converter. */
fun ApplicationCall.useResponseMapper(mapper: ObjectMapper) { attributes.put(RESPONSE_MAPPER_KEY, mapper) }

private val RAW_RESPONSE_KEY = AttributeKey<Unit>("PlatformRawResponse")

/**
 * 将普通 Ktor 响应统一包装为平台成功响应。
 */
val CommonResultResponse = createApplicationPlugin("CommonResultResponse") {
    onCallRespond { call, _ ->
        val originalType = call.response.responseType?.type
        val raw = call.attributes.contains(RAW_RESPONSE_KEY) || originalType == CommonResult::class
        transformBody { body ->
            val response = if (raw) body else body.toCommonResultResponse()
            val mapper = call.attributes.getOrNull(RESPONSE_MAPPER_KEY)
            if (mapper == null || response.isTransportPayload() || response == NullBody) response else mapper.valueToTree(response)
        }
    }
}

/**
 * 发送明确不使用统一响应包装的协议对象。
 */
suspend fun ApplicationCall.respondRaw(data: Any) {
    markRawResponse()
    respond(data)
}

/** 标记不允许平台成功包络介入的协议路由。 */
fun ApplicationCall.markRawResponse() {
    attributes.put(RAW_RESPONSE_KEY, Unit)
}

private fun Any.isTransportPayload(): Boolean = when (this) {
    is OutgoingContent,
    is HttpStatusCode,
    is ByteArray,
    is ByteReadChannel,
    is InputStream,
    is Flow<*>,
    -> true
    else -> false
}

private fun Any.toCommonResultResponse(): Any = when {
    this is CommonResult<*> || isTransportPayload() -> this
    this == NullBody -> CommonResult.success<Any?>(null)
    else -> CommonResult.success(this)
}
