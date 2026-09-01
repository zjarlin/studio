package site.addzero.objectstorage.starter

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Single

/** 将应用配置映射为对象存储选择配置。 */
@Single
class ApplicationConfigObjectStorageConfigImpl(
    private val config: ApplicationConfig,
) : ObjectStorageConfigSpi {
    override val providerId: String
        get() = config.propertyOrNull("app.objectStorage.type")
            ?.getString()
            ?.trim()
            ?.lowercase()
            ?.takeIf(String::isNotEmpty)
            ?: DEFAULT_OBJECT_STORAGE_PROVIDER
}

private const val DEFAULT_OBJECT_STORAGE_PROVIDER = "pg"
