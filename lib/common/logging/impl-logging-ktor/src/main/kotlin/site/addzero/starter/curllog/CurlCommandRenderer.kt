package site.addzero.starter.curllog

import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ArrayNode
import tools.jackson.databind.node.ObjectNode
import io.ktor.http.Parameters
import io.ktor.http.URLBuilder
import io.ktor.http.URLProtocol
import io.ktor.http.encodedPath
import org.koin.core.annotation.Single
import java.nio.charset.Charset

internal data class CurlLogRequestSnapshot(
    val method: String,
    val scheme: String,
    val host: String,
    val port: Int,
    val encodedPath: String,
    val queryParameters: List<Pair<String, List<String>>>,
    val headers: List<Pair<String, String>>,
    val body: ByteArray?,
    val bodyCharset: Charset,
    val bodyTruncated: Boolean,
)

internal data class RenderedCurl(
    val command: String,
    val requestBodyTruncated: Boolean,
)

/** 将 Ktor 请求快照渲染为经过脱敏的 POSIX shell curl。 */
@Single
class CurlCommandRenderer(
    private val objectMapper: ObjectMapper,
    private val config: CurlLogConfigSpi,
) {
    internal fun render(request: CurlLogRequestSnapshot): RenderedCurl {
        val command = StringBuilder("curl --request ")
            .append(shellQuote(request.method))
        request.headers.forEach { (name, value) ->
            val safeValue = if (shouldRedactHeader(name)) REDACTED_VALUE else value
            command.append(" --header ")
                .append(shellQuote("$name: $safeValue"))
        }
        if (request.method != "GET" && !request.bodyTruncated) {
            request.body
                ?.takeIf(ByteArray::isNotEmpty)
                ?.toString(request.bodyCharset)
                ?.let(::redactJsonBody)
                ?.let { body -> command.append(" --data-raw ").append(shellQuote(body)) }
        }
        command.append(' ').append(shellQuote(request.redactedUrl()))
        return RenderedCurl(command.toString(), request.bodyTruncated)
    }

    private fun CurlLogRequestSnapshot.redactedUrl(): String {
        val safeParameters = Parameters.build {
            queryParameters.forEach { (name, values) ->
                val safeValues = if (name.isSensitiveName()) {
                    List(values.size) { REDACTED_VALUE }
                } else {
                    values
                }
                appendAll(name, safeValues)
            }
        }
        return URLBuilder(
            protocol = URLProtocol.createOrDefault(scheme),
            host = host,
            port = port,
            parameters = safeParameters,
        ).apply {
            encodedPath = this@redactedUrl.encodedPath
        }.buildString()
    }

    private fun redactJsonBody(body: String): String {
        val root = runCatching { objectMapper.readTree(body) }.getOrNull()
            ?: return redactInvalidJson(body)
        redactJsonNode(root)
        return objectMapper.writeValueAsString(root)
    }

    private fun redactJsonNode(node: JsonNode) {
        when (node) {
            is ObjectNode -> node.properties().map { entry -> entry.key }.forEach { name ->
                if (name.isSensitiveName()) {
                    node.put(name, REDACTED_VALUE)
                } else {
                    node[name]?.let(::redactJsonNode)
                }
            }
            is ArrayNode -> node.forEach(::redactJsonNode)
        }
    }

    private fun redactInvalidJson(body: String): String {
        if (SENSITIVE_JSON_CONTAINER.containsMatchIn(body)) {
            return "{\"secretValues\":\"$REDACTED_VALUE\"}"
        }
        return SENSITIVE_JSON_VALUE.replace(body) { result ->
            result.groupValues[1] + "\"$REDACTED_VALUE\""
        }
    }

    private fun shouldRedactHeader(name: String): Boolean {
        if (name.equals(AUTHORIZATION_HEADER, ignoreCase = true)) {
            return !config.includeAuthorization
        }
        return name.normalizedName() in ALWAYS_REDACTED_HEADER_NAMES
    }

    private fun String.isSensitiveName(): Boolean = normalizedName() in SENSITIVE_VALUE_NAMES

    private fun String.normalizedName(): String = lowercase().filter(Char::isLetterOrDigit)

    private fun shellQuote(value: String): String = "'${value.replace("'", "'\"'\"'")}'"

    private companion object {
        const val AUTHORIZATION_HEADER = "Authorization"
        const val REDACTED_VALUE = "***"
        val ALWAYS_REDACTED_HEADER_NAMES = setOf("xaccesstoken")
        val SENSITIVE_VALUE_NAMES = setOf(
            "password",
            "passwd",
            "token",
            "accesstoken",
            "refreshtoken",
            "secret",
            "clientsecret",
            "apikey",
            "secretvalues",
        )
        val SENSITIVE_JSON_CONTAINER = Regex("(?i)\"secret[_-]?values\"\\s*:")
        val SENSITIVE_JSON_VALUE = Regex(
            "(?i)(\"(?:password|passwd|token|access[_-]?token|refresh[_-]?token|secret|client[_-]?secret|api[_-]?key)\"\\s*:\\s*)" +
                "(\"(?:\\\\.|[^\"\\\\])*\"|[^,}\\]\\s]+)",
        )
    }
}
