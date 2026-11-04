package site.addzero.platform.web

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Single
import java.net.URI

/** 从宿主配置计算公开 API 地址，不读取对象存储连接地址。 */
@Single
class ApplicationConfigPublicApiUrlResolver(
    config: ApplicationConfig,
) : PublicApiUrlResolver {
    private val publicApiBaseUrl = buildPublicApiBaseUrl(
        publicBaseUrl = config.propertyOrNull(PUBLIC_BASE_URL_PATH)
            ?.getString()
            ?: DEFAULT_PUBLIC_BASE_URL,
        apiPrefix = config.propertyOrNull(API_PREFIX_PATH)?.getString(),
    )

    override fun resolve(resourceUrl: String): String {
        val normalizedUrl = resourceUrl.trim()
        if (normalizedUrl.isAbsoluteHttpUrl()) {
            return normalizedUrl
        }
        require(normalizedUrl.startsWith('/') && !normalizedUrl.startsWith("//")) {
            "API 资源地址必须是以 / 开头的相对路径或绝对 HTTP(S) 地址: $resourceUrl"
        }
        return publicApiBaseUrl + normalizedUrl
    }
}

private fun buildPublicApiBaseUrl(publicBaseUrl: String, apiPrefix: String?): String {
    val normalizedBaseUrl = publicBaseUrl.trim().trimEnd('/')
    require(normalizedBaseUrl.isAbsoluteHttpUrl()) {
        "配置 $PUBLIC_BASE_URL_PATH 必须是绝对 HTTP(S) 地址: $publicBaseUrl"
    }
    val baseUri = URI(normalizedBaseUrl)
    require(baseUri.rawQuery == null && baseUri.rawFragment == null) {
        "配置 $PUBLIC_BASE_URL_PATH 不能包含查询参数或片段: $publicBaseUrl"
    }
    val normalizedApiPrefix = normalizeApiPrefix(apiPrefix)
    return normalizedBaseUrl + normalizedApiPrefix
}

private fun normalizeApiPrefix(configuredValue: String?): String {
    val value = configuredValue?.trim().orEmpty()
    if (value.isEmpty() || value == "/") {
        return ""
    }
    require(API_PREFIX_PATTERN.matches(value)) {
        "配置 $API_PREFIX_PATH 必须是 / 或以 / 开头且不以 / 结尾的 URL 路径"
    }
    return value
}

private fun String.isAbsoluteHttpUrl(): Boolean {
    val uri = runCatching { URI(this) }.getOrNull() ?: return false
    val scheme = uri.scheme?.lowercase() ?: return false
    return scheme in HTTP_SCHEMES && !uri.host.isNullOrBlank()
}

private const val PUBLIC_BASE_URL_PATH = "app.publicBaseUrl"
private const val API_PREFIX_PATH = "app.web.apiPrefix"
private const val DEFAULT_PUBLIC_BASE_URL = "http://localhost:48080"
private val HTTP_SCHEMES = setOf("http", "https")
private val API_PREFIX_PATTERN = Regex("^/[A-Za-z0-9._~-]+(?:/[A-Za-z0-9._~-]+)*$")
