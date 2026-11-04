package site.addzero.objectstorage.minio

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class MinioObjectStorageConfigTest {
    @Test
    fun `缺少 endpoint 时拒绝创建 provider`() {
        val provider = MinioObjectStorageProviderImpl(
            MapApplicationConfig(
                "app.objectStorage.minio.accessKey" to "access",
                "app.objectStorage.minio.secretKey" to "secret",
                "app.objectStorage.minio.bucket" to "objects",
            ),
        )

        assertThrows(IllegalStateException::class.java) { provider.create() }
    }
}
