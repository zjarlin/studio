package site.addzero.starter.curllog

import java.time.Instant

/** 异常请求生成的可重放 curl 事件。 */
data class CurlLogEvent(
    val applicationName: String,
    val occurredAt: Instant,
    val method: String,
    val requestUri: String,
    val curlCommand: String,
    val exceptionClassName: String,
    val exceptionMessage: String,
    val requestBodyTruncated: Boolean,
)

/** curl 异常事件通知扩展点。 */
fun interface CurlLogNotificationSink {
    suspend fun notify(event: CurlLogEvent)
}

/** 判断异常是否需要生成 curl 并通知。 */
fun interface CurlLogExceptionFilter {
    fun shouldReport(exception: Throwable): Boolean
}
