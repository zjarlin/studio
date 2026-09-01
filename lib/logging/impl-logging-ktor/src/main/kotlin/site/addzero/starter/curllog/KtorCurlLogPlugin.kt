package site.addzero.starter.curllog

import io.ktor.http.ContentType
import io.ktor.server.application.Application
import io.ktor.server.application.createApplicationPlugin
import io.ktor.server.application.hooks.CallFailed
import io.ktor.server.application.hooks.ReceiveRequestBytes
import io.ktor.server.plugins.origin
import io.ktor.server.request.contentCharset
import io.ktor.server.request.contentLength
import io.ktor.server.request.contentType
import io.ktor.server.request.httpMethod
import io.ktor.server.request.uri
import io.ktor.util.AttributeKey
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineName
import kotlinx.coroutines.launch
import java.nio.charset.StandardCharsets
import java.time.Instant

internal class KtorCurlLogPluginConfig {
    lateinit var applicationName: String
    lateinit var renderer: CurlCommandRenderer
    lateinit var exceptionFilter: CurlLogExceptionFilter
    var notificationSinks: List<CurlLogNotificationSink> = emptyList()
    var maxBodyBytes: Int = 0
}

internal val KtorCurlLogPlugin = createApplicationPlugin(
    name = "CurlLog",
    createConfiguration = ::KtorCurlLogPluginConfig,
) {
    val applicationName = pluginConfig.applicationName
    val renderer = pluginConfig.renderer
    val exceptionFilter = pluginConfig.exceptionFilter
    val notificationSinks = pluginConfig.notificationSinks
    val maxBodyBytes = pluginConfig.maxBodyBytes

    on(ReceiveRequestBytes) { call, body ->
        if (call.attributes.contains(REQUEST_BODY_CAPTURE_KEY)) {
            return@on body
        }
        val contentType = runCatching { call.request.contentType() }.getOrNull()
        if (contentType?.isJson() != true) {
            return@on body
        }

        val capture = RequestBodyCapture(maxBodyBytes)
        call.attributes.put(REQUEST_BODY_CAPTURE_KEY, capture)
        val contentLength = call.request.contentLength()
        if (contentLength != null && contentLength > maxBodyBytes) {
            capture.markTruncated()
            return@on body
        }
        CapturingByteReadChannel(body, capture)
    }

    on(CallFailed) { call, cause ->
        val event = try {
            if (!exceptionFilter.shouldReport(cause)) {
                return@on
            }
            val snapshot = call.toCurlLogRequestSnapshot()
            val rendered = renderer.render(snapshot)
            CurlLogEvent(
                applicationName = applicationName,
                occurredAt = Instant.now(),
                method = snapshot.method,
                requestUri = call.request.uri.substringBefore('?'),
                curlCommand = rendered.command,
                exceptionClassName = cause.javaClass.name,
                exceptionMessage = cause.message?.takeIf(String::isNotBlank) ?: cause.javaClass.simpleName,
                requestBodyTruncated = rendered.requestBodyTruncated,
            )
        } catch (reportError: Exception) {
            environment.log.error("生成请求异常 curl 失败，保留原始异常", reportError)
            return@on
        }

        val truncation = if (event.requestBodyTruncated) "（请求体超过捕获上限）" else ""
        environment.log.error("请求异常 curl$truncation:\n${event.curlCommand}", cause)
        notificationSinks.forEach { sink ->
            application.launch(CoroutineName("curl-log-notification")) {
                try {
                    sink.notify(event)
                } catch (cancellation: CancellationException) {
                    throw cancellation
                } catch (notificationError: Exception) {
                    environment.log.error(
                        "curl 异常通知发送失败: ${sink::class.qualifiedName}",
                        notificationError,
                    )
                }
            }
        }
    }
}

private fun ContentType.isJson(): Boolean =
    contentType.equals(ContentType.Application.Json.contentType, ignoreCase = true) &&
        (
            contentSubtype.equals(ContentType.Application.Json.contentSubtype, ignoreCase = true) ||
                contentSubtype.endsWith("+json", ignoreCase = true)
            )

private fun io.ktor.server.application.ApplicationCall.toCurlLogRequestSnapshot(): CurlLogRequestSnapshot {
    val origin = request.origin
    val capture = attributes.getOrNull(REQUEST_BODY_CAPTURE_KEY)
    val headers = CURL_HEADER_NAMES.flatMap { name ->
        request.headers.getAll(name).orEmpty().map { value -> name to value }
    }
    return CurlLogRequestSnapshot(
        method = request.httpMethod.value,
        scheme = origin.scheme,
        host = origin.serverHost,
        port = origin.serverPort,
        encodedPath = origin.uri.substringBefore('?').ifEmpty { "/" },
        queryParameters = request.queryParameters.entries().map { entry -> entry.key to entry.value },
        headers = headers,
        body = capture?.bytes()?.takeIf(ByteArray::isNotEmpty),
        bodyCharset = request.contentCharset() ?: StandardCharsets.UTF_8,
        bodyTruncated = capture?.truncated == true,
    )
}

private val REQUEST_BODY_CAPTURE_KEY = AttributeKey<RequestBodyCapture>("CurlLogRequestBodyCapture")
private val CURL_HEADER_NAMES = listOf("Authorization", "Content-Type", "X-Access-Token")
