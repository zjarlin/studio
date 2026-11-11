package site.addzero.starter.onlineopenapi

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import site.addzero.onlineopenapi.OnlineOpenApiGateway
import site.addzero.onlineopenapi.OnlineOpenApiRequest
import site.addzero.onlineopenapi.OnlineOpenApiResponse
import site.addzero.platform.core.ValidationException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.util.Locale

/**
 * 应用宿主的在线调用策略：本站自身 origin（`app.publicBaseUrl`）始终放行，
 * 其它地址必须由运维在 `app.onlineOpenApi.allowedOrigins`
 * （或 `ONLINE_OPENAPI_ALLOWED_ORIGINS`）里显式开放精确 origin。
 *
 * 目标是本站时自动注入当前调用者的访问令牌：接口资产因此不必保存凭据，
 * 也不能用它去冒充别人——被调用接口仍按调用者权限复核。外部地址不会收到令牌。
 * 禁止重定向、用户信息和非 HTTP(S) 协议，请求与响应各最多 64 KiB。
 */
@Single(binds = [OnlineOpenApiGateway::class])
class JvmOnlineOpenApiGateway(
    private val config: OnlineOpenApiConfigSpi,
) : OnlineOpenApiGateway {
    private val allowedOrigins = config.allowedOrigins
    /** 本站 origin。配置写错时按「没有本站地址」处理，退回纯白名单，不因启动失败拖垮调用。 */
    private val publicOrigin = config.publicBaseUrl?.let { value ->
        runCatching { origin(URI(value)) }.getOrNull()
    }
    private val timeout = Duration.ofMillis(config.timeoutMillis)
    private val client = actionClient()

    override suspend fun send(request: OnlineOpenApiRequest): OnlineOpenApiResponse =
        withContext(Dispatchers.IO) {
            val method = request.method.uppercase(Locale.ROOT)
            if (method !in ALLOWED_METHODS) {
                throw ValidationException("在线接口方法不支持：${request.method}")
            }
            val body = request.body
            if (body != null && body.toByteArray().size > MAX_REQUEST_BYTES) {
                throw ValidationException("在线接口请求体不能超过 64 KiB")
            }
            val uri = parse(request.url)
            val target = origin(uri)
            val sameOrigin = publicOrigin != null && target == publicOrigin
            if (!sameOrigin && target !in allowedOrigins) {
                throw ValidationException(
                    "在线接口地址未在 app.onlineOpenApi.allowedOrigins" +
                        "（ONLINE_OPENAPI_ALLOWED_ORIGINS）白名单中",
                )
            }
            val builder = HttpRequest.newBuilder(uri).timeout(timeout)
            val headers = request.headers.toMutableMap()
            if (sameOrigin && request.callerToken != null &&
                headers.keys.none { it.equals("Authorization", ignoreCase = true) }
            ) {
                headers["Authorization"] = "Bearer ${request.callerToken}"
            }
            if (body != null && headers.keys.none { it.equals("Content-Type", ignoreCase = true) }) {
                headers["Content-Type"] = "application/json"
            }
            for ((name, value) in headers) {
                if (FORBIDDEN_HEADERS.contains(name.lowercase(Locale.ROOT))) {
                    throw ValidationException("在线接口不允许设置请求头：$name")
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
                    throw ValidationException("在线接口响应体不能超过 64 KiB")
                }
                bytes.toString(Charsets.UTF_8)
            }
            if (response.statusCode() !in 200..299) {
                throw ValidationException(
                    "在线接口返回 ${response.statusCode()}：${responseBody.take(500)}",
                )
            }
            OnlineOpenApiResponse(response.statusCode(), responseBody)
        }

    private fun parse(url: String): URI = try {
        URI(url).also { uri ->
            if (uri.scheme?.lowercase(Locale.ROOT) !in setOf("http", "https") ||
                uri.host.isNullOrBlank() || uri.userInfo != null || uri.fragment != null
            ) {
                throw ValidationException("在线接口地址必须是无凭据、无片段的 HTTP(S) URL")
            }
        }
    } catch (error: ValidationException) {
        throw error
    } catch (error: Exception) {
        throw ValidationException("在线接口地址格式不正确：${error.message.orEmpty()}")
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
