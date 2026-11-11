package site.addzero.starter.onlineopenapi

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Single
import java.net.URI
import java.util.Locale

@Module
@Configuration
@ComponentScan("site.addzero.starter.onlineopenapi")
class OnlineOpenApiKoinModule

/**
 * 在线调用接口的宿主策略配置。
 *
 * 一律来自应用 YAML（`app.onlineOpenApi.*`），部署差异用同名环境变量覆盖，
 * 优先级为环境变量、YAML、模块默认值；代码里不出现硬编码地址或开关。
 */
interface OnlineOpenApiConfigSpi {
    /**
     * 精确 origin 白名单；默认空表示除本站外全部拒绝。
     * 只有这里列出的 origin 能收到请求，避免接口资产变成任意地址的代理。
     */
    val allowedOrigins: Set<String>

    /**
     * 应用对外公开地址（`app.publicBaseUrl`）。它的 origin 天然可信：
     * 接口资产最常用的就是本站管理接口，要求运维再抄一遍进白名单只会漏配。
     * 为空表示没有本站地址可信任。
     */
    val publicBaseUrl: String?

    /** 单次调用超时（毫秒）。 */
    val timeoutMillis: Long
}

@Single
class ApplicationConfigOnlineOpenApiConfigSpi(
    private val config: ApplicationConfig,
) : OnlineOpenApiConfigSpi {
    override val allowedOrigins: Set<String>
        get() = csv(
            path = "app.onlineOpenApi.allowedOrigins",
            environmentName = "ONLINE_OPENAPI_ALLOWED_ORIGINS",
        ).mapTo(linkedSetOf(), ::origin)

    override val publicBaseUrl: String?
        get() = text(
            path = "app.publicBaseUrl",
            environmentName = "PUBLIC_BASE_URL",
            defaultValue = "",
        ).takeIf(String::isNotEmpty)

    override val timeoutMillis: Long
        get() = positiveLong(
            path = "app.onlineOpenApi.timeoutMillis",
            environmentName = "ONLINE_OPENAPI_TIMEOUT_MILLIS",
            defaultValue = 10_000,
        )

    private fun text(path: String, environmentName: String, defaultValue: String): String =
        raw(path, environmentName) ?: defaultValue

    private fun positiveLong(path: String, environmentName: String, defaultValue: Long): Long {
        val value = raw(path, environmentName) ?: return defaultValue
        val parsed = value.toLongOrNull() ?: throw IllegalStateException("配置 $path 必须是整数")
        require(parsed > 0) { "配置 $path 必须大于 0" }
        return parsed
    }

    private fun csv(path: String, environmentName: String): List<String> {
        val value = raw(path, environmentName) ?: return emptyList()
        return value.split(',').map(String::trim).filter(String::isNotEmpty)
    }

    /**
     * 读取原始配置文本：环境变量优先；YAML 标量与列表写法都要支持，
     * 所以先按标量读，读不成列表才回落（Ktor 对布尔/数值读列表会抛异常）。
     */
    private fun raw(path: String, environmentName: String): String? {
        System.getenv(environmentName)?.trim()?.takeIf(String::isNotEmpty)?.let { return it }
        val property = config.propertyOrNull(path) ?: return null
        runCatching { property.getString() }.getOrNull()
            ?.trim()?.takeIf(String::isNotEmpty)?.let { return it }
        return runCatching { property.getList() }.getOrNull()
            ?.joinToString(",")?.trim()?.takeIf(String::isNotEmpty)
    }

    /** 只接受无凭据、无路径、无查询的精确 HTTP(S) origin，归一成 `scheme://host:port`。 */
    private fun origin(value: String): String {
        val uri = try {
            URI(value)
        } catch (error: Exception) {
            throw IllegalStateException("在线接口配置的 origin 无法解析：$value（${error.message.orEmpty()}）")
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        require(
            scheme in setOf("http", "https") && !uri.host.isNullOrBlank() &&
                uri.userInfo == null && uri.query == null && uri.fragment == null &&
                (uri.path.isNullOrEmpty() || uri.path == "/"),
        ) {
            "在线接口配置的 origin 只允许精确 origin：$value"
        }
        val port = when {
            uri.port >= 0 -> uri.port
            scheme == "https" -> 443
            else -> 80
        }
        return "$scheme://${uri.host.lowercase(Locale.ROOT)}:$port"
    }
}
