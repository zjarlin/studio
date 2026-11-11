package site.addzero.starter.scada

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Single
import site.addzero.starter.database.DatabaseConfigSpi
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import java.net.URI
import java.util.Locale

@Module
@Configuration
@ComponentScan("site.addzero.starter.scada")
class ScadaHostKoinModule

/**
 * 组态宿主策略配置 SPI。
 *
 * 纯配置项一律来自应用 YAML（`app.scada.*`）；部署差异允许用同名环境变量覆盖，
 * 优先级为环境变量、YAML、模块默认值。代码里不再出现硬编码地址或开关。
 */
interface ScadaHostConfigSpi {
    /** 变量运行开关；数据库未启用时强制关闭，避免无持久化的空转。 */
    val variableRuntimeEnabled: Boolean

    /** 画面变量计算使用的 Node 可执行文件；桌面由打包运行时通过环境变量注入。 */
    val nodeExecutable: String

    /** `HTTP_REQUEST` 动作的精确 origin 白名单；默认空白名单即全部拒绝（本站自身除外）。 */
    val httpActionAllowedOrigins: Set<String>

    /**
     * 应用对外公开地址（`app.publicBaseUrl`）。它的 origin 天然可信：
     * 组态接口资产最常用的就是本站管理接口，要求运维再抄一遍进白名单只会漏配。
     * 为空表示没有本站地址可信任。
     */
    val publicBaseUrl: String?

    /** 单次 HTTP 动作的请求超时。 */
    val httpActionTimeoutMillis: Long
}

/**
 * 用宿主的 `app.scada.node.executable`（`SCADA_NODE_EXECUTABLE`）覆盖共享库的默认 Node 解析，
 * 让 Node 路径也走 YAML/环境变量，不在业务库里读宿主配置。
 */
@Single(binds = [ScadaNodeSettings::class])
class ConfiguredScadaNodeSettings(
    config: ScadaHostConfigSpi,
) : ScadaNodeSettings(config.nodeExecutable)

@Single
class ApplicationConfigScadaHostConfigSpi(
    private val config: ApplicationConfig,
    private val databaseConfig: DatabaseConfigSpi,
) : ScadaHostConfigSpi {
    override val variableRuntimeEnabled: Boolean
        get() = databaseConfig.enabled && boolean(
            path = "app.scada.variableRuntime.enabled",
            environmentName = "SCADA_VARIABLE_RUNTIME_ENABLED",
            defaultValue = true,
        )

    override val nodeExecutable: String
        get() = text(
            path = "app.scada.node.executable",
            environmentName = "SCADA_NODE_EXECUTABLE",
            defaultValue = "node",
        )

    override val httpActionAllowedOrigins: Set<String>
        get() = csv(
            path = "app.scada.httpAction.allowedOrigins",
            environmentName = "SCADA_HTTP_ACTION_ALLOWED_ORIGINS",
        ).mapTo(linkedSetOf(), ::origin)

    override val publicBaseUrl: String?
        get() = text(
            path = "app.publicBaseUrl",
            environmentName = "PUBLIC_BASE_URL",
            defaultValue = "",
        ).takeIf(String::isNotEmpty)

    override val httpActionTimeoutMillis: Long
        get() = positiveLong(
            path = "app.scada.httpAction.timeoutMillis",
            environmentName = "SCADA_HTTP_ACTION_TIMEOUT_MILLIS",
            defaultValue = 10_000,
        )

    private fun text(path: String, environmentName: String, defaultValue: String): String =
        raw(path, environmentName) ?: defaultValue

    private fun boolean(path: String, environmentName: String, defaultValue: Boolean): Boolean {
        val value = raw(path, environmentName) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }

    private fun positiveLong(path: String, environmentName: String, defaultValue: Long): Long {
        val value = raw(path, environmentName) ?: return defaultValue
        val parsed = value.toLongOrNull()
            ?: throw IllegalStateException("配置 $path 必须是整数")
        require(parsed > 0) { "配置 $path 必须大于 0" }
        return parsed
    }

    private fun csv(path: String, environmentName: String): List<String> {
        val value = raw(path, environmentName) ?: return emptyList()
        return value.split(',').map(String::trim).filter(String::isNotEmpty)
    }

    /**
     * 读取原始配置文本。环境变量优先；YAML 标量和列表写法都要支持，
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

    /** 只接受无凭据、无路径、无查询的精确 HTTP(S) origin，并归一成 `scheme://host:port`。 */
    private fun origin(value: String): String {
        val uri = try {
            URI(value)
        } catch (error: Exception) {
            throw IllegalStateException("SCADA 配置的 HTTP 动作 origin 无法解析：$value（${error.message.orEmpty()}）")
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        require(
            scheme in setOf("http", "https") && !uri.host.isNullOrBlank() &&
                uri.userInfo == null && uri.query == null && uri.fragment == null &&
                (uri.path.isNullOrEmpty() || uri.path == "/"),
        ) {
            "SCADA 配置的 HTTP 动作 origin 只允许精确 origin：$value"
        }
        val port = when {
            uri.port >= 0 -> uri.port
            scheme == "https" -> 443
            else -> 80
        }
        return "$scheme://${uri.host.lowercase(Locale.ROOT)}:$port"
    }
}
