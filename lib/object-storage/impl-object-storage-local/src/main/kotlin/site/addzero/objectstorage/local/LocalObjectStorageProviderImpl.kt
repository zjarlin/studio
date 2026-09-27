package site.addzero.objectstorage.local

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Single
import site.addzero.objectstorage.ObjectStorage
import site.addzero.objectstorage.ObjectStorageProviderSpi
import java.nio.file.Path

/** 本地对象存储 provider 的 Koin 入口。 */
@Module
@Configuration
@ComponentScan("site.addzero.objectstorage.local")
class LocalObjectStorageProviderKoinModule

/** 只在被宿主选中时读取目录配置，不影响同一依赖闭包中的其他 provider。 */
@Single
class LocalObjectStorageProviderImpl(
    private val applicationConfig: ApplicationConfig,
) : ObjectStorageProviderSpi {
    override val id: String = "local"

    override fun create(): ObjectStorage {
        val directory = applicationConfig.propertyOrNull("app.objectStorage.local.directory")
            ?.getString()?.takeIf(String::isNotBlank)
            ?: error("配置 app.objectStorage.local.directory 不能为空")
        val path = Path.of(directory)
        return LocalObjectStorage(path)
    }
}
