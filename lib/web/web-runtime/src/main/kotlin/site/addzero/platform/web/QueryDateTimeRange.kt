package site.addzero.platform.web

import io.ktor.server.application.ApplicationCall
import site.addzero.platform.core.ValidationException
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

fun ApplicationCall.queryDateTimeRange(parameterName: String): List<LocalDateTime> {
    val repeated = request.queryParameters.getAll(parameterName).orEmpty() +
        request.queryParameters.getAll("$parameterName[]").orEmpty()
    val indexed = listOf(
        request.queryParameters.getAll("$parameterName[0]")?.firstOrNull(),
        request.queryParameters.getAll("$parameterName[1]")?.firstOrNull(),
    ).mapNotNull { value -> value?.trim()?.takeIf(String::isNotEmpty) }
    val values = repeated
        .flatMap { value -> value.split(',') }
        .map(String::trim)
        .filter(String::isNotEmpty)
        .ifEmpty { indexed }
    return values.take(2).map { value -> value.toQueryDateTime(parameterName) }
}

private fun String.toQueryDateTime(parameterName: String): LocalDateTime =
    runCatching { LocalDateTime.parse(this, QUERY_DATE_TIME_FORMATTER) }
        .recoverCatching { LocalDateTime.parse(this) }
        .getOrElse { throw ValidationException("请求参数 $parameterName 格式错误") }

private val QUERY_DATE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
