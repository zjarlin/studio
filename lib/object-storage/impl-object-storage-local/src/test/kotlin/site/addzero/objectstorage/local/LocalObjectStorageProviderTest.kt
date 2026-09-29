package site.addzero.objectstorage.local

import io.ktor.server.config.ApplicationConfig
import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.koin.core.annotation.KoinApplication
import org.koin.core.annotation.Module
import org.koin.core.annotation.Property
import org.koin.core.annotation.PropertyValue
import org.koin.core.annotation.Single
import org.koin.dsl.koinApplication
import org.koin.plugin.module.dsl.withConfiguration
import site.addzero.objectstorage.ObjectStorage
import site.addzero.objectstorage.ObjectStorageProviderSpi
import site.addzero.objectstorage.starter.ObjectStorageStarterKoinModule
import java.nio.file.Path

class LocalObjectStorageProviderTest {
    @Test
    fun `Koin 编译图通过现有 starter 选择本地对象存储`(@TempDir directory: Path) {
        val application = koinApplication {
            properties(mapOf("local-storage-test-directory" to directory.resolve("objects").toString()))
            withConfiguration<LocalStorageTestGraph>()
        }
        try {
            val providers = application.koin.getAll<ObjectStorageProviderSpi>()
            assertEquals(listOf("local"), providers.map(ObjectStorageProviderSpi::id))
            val storage = application.koin.get<ObjectStorage>()
            assertInstanceOf(LocalObjectStorage::class.java, storage)
            storage.put("probe", 1, byteArrayOf(1).inputStream())
            assertEquals(true, storage.exists("probe"))
        } finally {
            application.close()
        }
    }

    @Test
    fun `目录配置仅在创建已选实现时校验`() {
        val provider = LocalObjectStorageProviderImpl(MapApplicationConfig())
        assertEquals("local", provider.id)
        assertThrows(IllegalStateException::class.java) { provider.create() }
    }
}

@KoinApplication(modules = [LocalObjectStorageProviderKoinModule::class, ObjectStorageStarterKoinModule::class, LocalStorageTestHost::class])
class LocalStorageTestGraph

@Module
class LocalStorageTestHost {
    @Single
    fun configuration(@Property("local-storage-test-directory") directory: String): ApplicationConfig =
        MapApplicationConfig(
            "app.objectStorage.type" to "local",
            "app.objectStorage.local.directory" to directory,
        )
}

// 空默认值会在 provider 创建时被拒绝，用于验证测试必须提供自己的临时目录。
@PropertyValue("local-storage-test-directory")
const val DEFAULT_LOCAL_STORAGE_TEST_DIRECTORY = ""
