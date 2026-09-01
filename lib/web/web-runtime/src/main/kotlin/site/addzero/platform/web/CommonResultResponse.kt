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

private val RAW_RESPONSE_KEY = AttributeKey<Unit>("PlatformRawResponse")

/**
 * 将普通 Ktor 响应统一包装为平台成功响应。
 */
val CommonResultResponse = createApplicationPlugin("CommonResultResponse") {
    onCallRespond { call, _ ->
        val originalType = call.response.responseType?.type
        if (call.attributes.contains(RAW_RESPONSE_KEY) || originalType == CommonResult::class) {
            return@onCallRespond
        }
        transformBody { body -> body.toCommonResultResponse() }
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

private fun Any.toCommonResultResponse(): Any = when (this) {
    is CommonResult<*>,
    is OutgoingContent,
    is HttpStatusCode,
    is ByteArray,
    is ByteReadChannel,
    is InputStream,
    is Flow<*>,
    -> this

    NullBody -> CommonResult.success<Any?>(null)
    else -> CommonResult.success(this)
}
