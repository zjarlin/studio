package site.addzero.starter.scada

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Single
import site.addzero.starter.database.DatabaseConfigSpi
import site.addzero.studio.scada.runtime.ScadaNodeSettings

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

    // HTTP 动作的白名单、本站地址与超时已归 `OnlineOpenApiConfigSpi`（`online-openapi` 包）：
    // 组态与其它应用共用同一份在线调用策略，这里不再重复声明。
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

    private fun text(path: String, environmentName: String, defaultValue: String): String =
        raw(path, environmentName) ?: defaultValue

    private fun boolean(path: String, environmentName: String, defaultValue: Boolean): Boolean {
        val value = raw(path, environmentName) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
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
}
