package site.addzero.starter.curllog

import tools.jackson.databind.ObjectMapper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.time.Duration
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.HexFormat
import java.util.concurrent.ConcurrentHashMap

/** curl 日志通知专用 HTTP 客户端。 */
internal class CurlLogHttpClient(
    val delegate: HttpClient,
)

/** 使用企微群机器人发送 curl 异常事件。 */
@Single
internal class WeComCurlLogNotificationSink(
    private val config: CurlLogConfigSpi,
    private val objectMapper: ObjectMapper,
    private val httpClient: CurlLogHttpClient,
) : CurlLogNotificationSink {
    private val recentNotifications = ConcurrentHashMap<String, Long>()

    override suspend fun notify(event: CurlLogEvent) {
        val settings = config.weCom
        if (!settings.enabled) {
            return
        }
        if (isDuplicate(event, settings.duplicateIntervalSeconds)) {
            return
        }

        val contents = buildContents(event, settings)
        withContext(Dispatchers.IO) {
            contents.forEach { content -> sendContent(content, settings.webhook) }
        }
    }

    private fun sendContent(content: String, webhook: String) {
        val payload = objectMapper.writeValueAsString(
            mapOf(
                "msgtype" to "markdown_v2",
                "markdown_v2" to mapOf("content" to content),
            ),
        )
        val request = HttpRequest.newBuilder(URI.create(webhook))
            .timeout(REQUEST_TIMEOUT)
            .header("Content-Type", "application/json; charset=UTF-8")
            .POST(HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
            .build()
        val response = httpClient.delegate.send(
            request,
            HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8),
        )
        check(response.statusCode() in 200..299) {
            "企微 curl 通知失败: HTTP ${response.statusCode()}"
        }
        check(isSuccessResponse(response.body())) {
            "企微 curl 通知失败: ${response.body()}"
        }
    }

    private fun isDuplicate(event: CurlLogEvent, intervalSeconds: Long): Boolean {
        if (intervalSeconds <= 0) {
            return false
        }
        val now = System.currentTimeMillis()
        val intervalMillis = intervalSeconds * 1000
        recentNotifications.entries.removeIf { entry -> now - entry.value >= intervalMillis }
        var duplicate = false
        recentNotifications.compute(event.fingerprint()) { _, previous ->
            if (previous != null && now - previous < intervalMillis) {
                duplicate = true
                previous
            } else {
                now
            }
        }
        return duplicate
    }

    private fun CurlLogEvent.fingerprint(): String {
        val value = listOf(method, requestUri, exceptionClassName, exceptionMessage, curlCommand)
            .joinToString(separator = "\u0000")
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(StandardCharsets.UTF_8))
        return HexFormat.of().formatHex(digest)
    }

    private fun buildContents(
        event: CurlLogEvent,
        settings: WeComCurlLogSettings,
    ): List<String> {
        val fence = event.curlCommand.markdownFence()
        var partDigits = 1
        while (true) {
            val largestPartLabel = "9".repeat(partDigits)
            val emptyPart = buildPartContent(
                event = event,
                settings = settings,
                curlChunk = "",
                fence = fence,
                partNumber = largestPartLabel,
                partCount = largestPartLabel,
            )
            val curlChunkBytes = settings.maxContentBytes - emptyPart.toByteArray(StandardCharsets.UTF_8).size
            require(curlChunkBytes >= MAX_UTF8_CODE_POINT_BYTES) {
                "企微 curl 通知元数据超过单条消息上限 ${settings.maxContentBytes} 字节"
            }
            val curlChunks = Utf8Text.split(event.curlCommand, curlChunkBytes)
            val requiredPartDigits = curlChunks.size.toString().length
            if (requiredPartDigits <= partDigits) {
                return curlChunks.mapIndexed { index, curlChunk ->
                    buildPartContent(
                        event = event,
                        settings = settings,
                        curlChunk = curlChunk,
                        fence = fence,
                        partNumber = (index + 1).toString(),
                        partCount = curlChunks.size.toString(),
                    )
                }
            }
            partDigits = requiredPartDigits
        }
    }

    private fun buildPartContent(
        event: CurlLogEvent,
        settings: WeComCurlLogSettings,
        curlChunk: String,
        fence: String,
        partNumber: String,
        partCount: String,
    ): String = buildString {
        appendLine("## ${settings.title}（$partNumber/$partCount）")
        appendLine("- 应用：${event.applicationName.inlineCode()}")
        appendLine("- 时间：${event.occurredAt.atZone(ZoneId.systemDefault()).format(TIME_FORMATTER)}")
        appendLine("- 请求：`${event.method.inlineCode()} ${event.requestUri.inlineCode()}`")
        appendLine("- 异常：`${event.exceptionClassName.inlineCode()}: ${event.exceptionMessage.inlineCode()}`")
        if (event.requestBodyTruncated) {
            appendLine("- 请求体：超过捕获上限，curl 未包含请求体")
        }
        appendLine()
        appendLine("${fence}shell")
        appendLine(curlChunk)
        append(fence)
    }

    private fun String.markdownFence(): String {
        var longestRun = 0
        var currentRun = 0
        forEach { character ->
            if (character == '`') {
                currentRun += 1
                longestRun = maxOf(longestRun, currentRun)
            } else {
                currentRun = 0
            }
        }
        return "`".repeat(maxOf(MIN_MARKDOWN_FENCE_LENGTH, longestRun + 1))
    }

    private fun String.inlineCode(): String = replace('`', '\'')

    private fun isSuccessResponse(body: String): Boolean = runCatching {
        objectMapper.readTree(body).path("errcode").asInt(-1) == 0
    }.getOrDefault(false)

    private companion object {
        val REQUEST_TIMEOUT: Duration = Duration.ofSeconds(5)
        val TIME_FORMATTER: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
        const val MAX_UTF8_CODE_POINT_BYTES = 4
        const val MIN_MARKDOWN_FENCE_LENGTH = 3
    }
}
