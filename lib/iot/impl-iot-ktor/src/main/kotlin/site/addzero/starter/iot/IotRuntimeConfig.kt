package site.addzero.starter.iot

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Single
import site.addzero.starter.database.DatabaseConfigSpi

/** IoT 宿主运行时的配置契约。 */
interface IotRuntimeConfigSpi {
    val collectionEnabled: Boolean
    /** 推送/订阅型接入总开关；独立于 [collectionEnabled]，默认与数据库可用性一致。 */
    val pushIngestionEnabled: Boolean
    val collectionRetryDelayMillis: Long
    val simulatorEnabled: Boolean
    val simulatorReapIntervalMillis: Long
    val simulatorSerialBridgeExecutable: String
}

/** 模块专属环境变量入口，使扩展无需修改宿主配置模板。 */
interface IotRuntimeEnvironment {
    fun value(name: String): String?
}

@Single
class SystemIotRuntimeEnvironment : IotRuntimeEnvironment {
    override fun value(name: String): String? = System.getenv(name)
}

@Single
class ApplicationConfigIotRuntimeConfigSpi(
    private val config: ApplicationConfig,
    private val databaseConfig: DatabaseConfigSpi,
    private val environment: IotRuntimeEnvironment,
) : IotRuntimeConfigSpi {
    override val collectionEnabled: Boolean
        get() = databaseConfig.enabled && boolean(
            path = "app.collection.enabled",
            environmentName = "IOT_COLLECTION_ENABLED",
            defaultValue = true,
        )

    override val pushIngestionEnabled: Boolean
        get() = databaseConfig.enabled && boolean(
            path = "app.pushIngestion.enabled",
            environmentName = "IOT_PUSH_INGESTION_ENABLED",
            defaultValue = true,
        )

    override val collectionRetryDelayMillis: Long
        get() = positiveLong(
            path = "app.collection.retryDelayMillis",
            environmentName = "IOT_COLLECTION_RETRY_DELAY_MILLIS",
            defaultValue = 1_000,
        )

    override val simulatorEnabled: Boolean
        get() = databaseConfig.enabled && boolean(
            path = "app.simulator.enabled",
            environmentName = "IOT_SIMULATOR_ENABLED",
            defaultValue = true,
        )

    override val simulatorReapIntervalMillis: Long
        get() = positiveLong(
            path = "app.simulator.reapIntervalMillis",
            environmentName = "IOT_SIMULATOR_REAP_INTERVAL_MILLIS",
            defaultValue = 5_000,
        )

    override val simulatorSerialBridgeExecutable: String
        get() = valueOrNull("app.simulator.serialBridge", "IOT_SIMULATOR_SERIAL_BRIDGE") ?: "socat"

    private fun valueOrNull(path: String, environmentName: String): String? =
        environment.value(environmentName)?.trim()?.takeIf(String::isNotEmpty)
            ?: config.valueOrNull(path)

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun boolean(path: String, environmentName: String, defaultValue: Boolean): Boolean {
        val value = valueOrNull(path, environmentName) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }

    private fun positiveLong(path: String, environmentName: String, defaultValue: Long): Long {
        val value = valueOrNull(path, environmentName) ?: return defaultValue
        val parsed = value.toLongOrNull()
            ?: throw IllegalStateException("配置 $path 必须是整数")
        require(parsed > 0) { "配置 $path 必须大于 0" }
        return parsed
    }
}
