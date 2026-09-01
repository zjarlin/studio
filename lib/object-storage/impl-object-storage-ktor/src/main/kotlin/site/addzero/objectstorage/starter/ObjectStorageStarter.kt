package site.addzero.objectstorage.starter

import io.ktor.server.application.Application
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import site.addzero.objectstorage.ObjectStorage
import site.addzero.objectstorage.ObjectStorageProviderSpi
import site.addzero.starter.AppStarter

@Module
@Configuration
@ComponentScan("site.addzero.objectstorage.starter")
class ObjectStorageStarterKoinModule {
    @Single
    fun objectStorage(
        config: ObjectStorageConfigSpi,
        providers: List<ObjectStorageProviderSpi>,
    ): ObjectStorage {
        val provider = providers.singleOrNull { provider -> provider.id == config.providerId }
            ?: throw IllegalStateException(
                "对象存储实现 ${config.providerId} 不可用，可用实现: ${providers.map(ObjectStorageProviderSpi::id).sorted().joinToString()}",
            )
        return provider.create()
    }
}

/** 启动时校验并暴露对象存储实现。 */
@Named("objectStorageStarter")
@Single
class ObjectStorageStarter : AppStarter {
    override val order: Int
        get() = 16

    override fun install(target: Application) {
        target.getKoin().get<ObjectStorage>()
    }
}
