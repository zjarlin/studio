package site.addzero.application.compiler

import java.net.URI

/** 应用定义派生出的 HTTP API 访问端点。 */
data class ApplicationApiEndpoint(
    val publicBaseUrl: String,
    val apiPrefix: String,
    val baseUrl: String,
)

/** 判断应用标识是否会占用 Studio 或网关管理端的根路径。 */
fun isReservedApplicationGatewaySegment(applicationId: String): Boolean =
    applicationId in APPLICATION_GATEWAY_RESERVED_SEGMENTS

/** 从应用配置元数据解析 API Studio 可使用的访问端点。 */
fun LsiApplicationDefinition.resolveApiEndpoint(): ApplicationApiEndpoint? {
    if (!hasApplicationRuntime()) return null
    val configuredPublicBaseUrl = configurationValue(PUBLIC_BASE_URL_PATH)
    val publicBaseUrl = if (configuredPublicBaseUrl != null) {
        configuredPublicBaseUrl.normalizePublicBaseUrl() ?: return null
    } else {
        configurationValue(PORT_PATH)?.toLocalPublicBaseUrl() ?: return null
    }
    val normalizedPrefix = configurationValue(API_PREFIX_PATH).normalizeApiPrefix()
        ?: return null
    val apiPrefix = normalizedPrefix.ifEmpty { "/" }
    return ApplicationApiEndpoint(
        publicBaseUrl = publicBaseUrl,
        apiPrefix = apiPrefix,
        baseUrl = publicBaseUrl + normalizedPrefix,
    )
}

/** 从 Studio 网关元数据派生统一入口，并保留应用自己的 API 前缀。 */
fun LsiApplicationDefinition.resolveGatewayApiEndpoint(
    gatewayPublicBaseUrl: String,
): ApplicationApiEndpoint? {
    if (!hasApplicationRuntime()) return null
    val normalizedPublicBaseUrl = gatewayPublicBaseUrl.normalizePublicBaseUrl() ?: return null
    val normalizedApiPrefix = configurationValue(API_PREFIX_PATH).normalizeApiPrefix() ?: return null
    val applicationBaseUrl = "$normalizedPublicBaseUrl/$applicationId"
    return ApplicationApiEndpoint(
        publicBaseUrl = applicationBaseUrl,
        apiPrefix = normalizedApiPrefix.ifEmpty { "/" },
        baseUrl = applicationBaseUrl + normalizedApiPrefix,
    )
}

private fun LsiApplicationDefinition.configurationValue(path: String): String? {
    val entry = configuration.singleOrNull { candidate ->
        candidate.profile == ApplicationConfigProfile.COMMON && candidate.path == path
    } ?: return null
    val configuredValue = when (entry.source) {
        ApplicationConfigSource.LITERAL -> entry.value
        ApplicationConfigSource.ENVIRONMENT -> entry.defaultValue
    }
    return configuredValue?.trim()?.takeIf(String::isNotEmpty)
}

private fun String.normalizePublicBaseUrl(): String? {
    val normalized = trim().trimEnd('/')
    val uri = runCatching { URI(normalized) }.getOrNull() ?: return null
    val scheme = uri.scheme?.lowercase() ?: return null
    if (scheme !in HTTP_SCHEMES || uri.host.isNullOrBlank()) {
        return null
    }
    if (uri.rawQuery != null || uri.rawFragment != null) {
        return null
    }
    return normalized
}

private fun String.toLocalPublicBaseUrl(): String? {
    val port = toIntOrNull()?.takeIf { candidate -> candidate in 1..65535 } ?: return null
    return "http://localhost:$port"
}

private fun String?.normalizeApiPrefix(): String? {
    val normalized = this?.trim().orEmpty()
    if (normalized.isEmpty() || normalized == "/") {
        return ""
    }
    return normalized.takeIf(API_PREFIX_PATTERN::matches)
}

private const val PORT_PATH = "ktor.deployment.port"
private const val PUBLIC_BASE_URL_PATH = "app.publicBaseUrl"
private const val API_PREFIX_PATH = "app.web.apiPrefix"
private val HTTP_SCHEMES = setOf("http", "https")
private val API_PREFIX_PATTERN = Regex("^/[A-Za-z0-9._~-]+(?:/[A-Za-z0-9._~-]+)*$")
private val APPLICATION_GATEWAY_RESERVED_SEGMENTS = setOf(
    "actuator",
    "admin-api",
    "api",
    "auth",
    "health",
    "internal",
    "lowcode",
    "lowcode-studio",
    "v3",
    "ws",
)
