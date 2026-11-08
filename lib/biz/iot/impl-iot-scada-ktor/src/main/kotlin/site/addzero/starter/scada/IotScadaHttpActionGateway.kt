package site.addzero.starter.scada

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import site.addzero.biz.iot.scada.ScadaHttpActionGateway
import site.addzero.biz.iot.scada.ScadaHttpActionResponse
import site.addzero.biz.iot.scada.ScadaHttpRequest
import site.addzero.platform.core.ValidationException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.Locale

/**
 * 应用宿主的 HTTP 动作策略。默认没有可访问地址；运维在 `app.scada.httpAction.allowedOrigins`
 * （或 `SCADA_HTTP_ACTION_ALLOWED_ORIGINS`）里显式开放精确 origin。
 * 禁止重定向、用户信息和非 HTTP(S) 协议，响应最多读取 64 KiB。
 */
@Single(binds = [ScadaHttpActionGateway::class])
class IotScadaHttpActionGateway(
    private val config: ScadaHostConfigSpi,
) : ScadaHttpActionGateway {
    private val allowedOrigins = config.httpActionAllowedOrigins
    private val timeout = Duration.ofMillis(config.httpActionTimeoutMillis)
    private val client = actionClient()

    override suspend fun send(request: ScadaHttpRequest): ScadaHttpActionResponse = withContext(Dispatchers.IO) {
        val method = request.method.uppercase(Locale.ROOT)
        if (method !in ALLOWED_METHODS) {
            throw ValidationException("HTTP 动作方法不支持：${request.method}")
        }
        val body = request.body
        if (body != null && body.toByteArray().size > MAX_REQUEST_BYTES) {
            throw ValidationException("HTTP 动作请求体不能超过 64 KiB")
        }
        val uri = parse(request.url)
        if (origin(uri) !in allowedOrigins) {
            throw ValidationException(
                "HTTP 动作地址未在 app.scada.httpAction.allowedOrigins（SCADA_HTTP_ACTION_ALLOWED_ORIGINS）白名单中",
            )
        }
        val builder = HttpRequest.newBuilder(uri).timeout(timeout)
        val headers = request.headers.toMutableMap()
        if (body != null && headers.keys.none { it.equals("Content-Type", ignoreCase = true) }) {
            headers["Content-Type"] = "application/json"
        }
        for ((name, value) in headers) {
            if (FORBIDDEN_HEADERS.contains(name.lowercase(Locale.ROOT))) {
                throw ValidationException("HTTP 动作不允许设置请求头：$name")
            }
            builder.header(name, value)
        }
        val publisher = if (body == null) HttpRequest.BodyPublishers.noBody()
        else HttpRequest.BodyPublishers.ofString(body)
        when (method) {
            "GET" -> builder.GET()
            "DELETE" -> builder.DELETE()
            else -> builder.method(method, publisher)
        }
        val response = client.send(builder.build(), HttpResponse.BodyHandlers.ofInputStream())
        val responseBody = response.body().use { stream ->
            val bytes = stream.readNBytes(MAX_RESPONSE_BYTES + 1)
            if (bytes.size > MAX_RESPONSE_BYTES) {
                throw ValidationException("HTTP 动作响应体不能超过 64 KiB")
            }
            bytes.toString(Charsets.UTF_8)
        }
        if (response.statusCode() !in 200..299) {
            throw ValidationException("HTTP 动作返回 ${response.statusCode()}：${responseBody.take(500)}")
        }
        ScadaHttpActionResponse(response.statusCode(), responseBody)
    }

    private fun parse(url: String): URI = try {
        URI(url).also { uri ->
            if (uri.scheme?.lowercase(Locale.ROOT) !in setOf("http", "https") ||
                uri.host.isNullOrBlank() || uri.userInfo != null || uri.fragment != null
            ) {
                throw ValidationException("HTTP 动作地址必须是无凭据、无片段的 HTTP(S) URL")
            }
        }
    } catch (error: ValidationException) {
        throw error
    } catch (error: Exception) {
        throw ValidationException("HTTP 动作地址格式不正确：${error.message.orEmpty()}")
    }

    private fun origin(uri: URI): String {
        val scheme = uri.scheme.lowercase(Locale.ROOT)
        val port = when {
            uri.port >= 0 -> uri.port
            scheme == "https" -> 443
            else -> 80
        }
        return "$scheme://${uri.host.lowercase(Locale.ROOT)}:$port"
    }

    private companion object {
        private const val MAX_REQUEST_BYTES = 65536
        private const val MAX_RESPONSE_BYTES = 65536
        private val ALLOWED_METHODS = setOf("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD")
        private val FORBIDDEN_HEADERS = setOf(
            "host", "content-length", "connection", "upgrade", "transfer-encoding", "expect",
        )

        private fun actionClient(): HttpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build()
    }
}
