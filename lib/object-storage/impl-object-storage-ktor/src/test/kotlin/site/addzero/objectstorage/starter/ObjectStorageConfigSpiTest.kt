package site.addzero.objectstorage.starter

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class ObjectStorageConfigSpiTest {
    @Test
    fun `defaults to PostgreSQL storage`() {
        val config = ApplicationConfigObjectStorageConfigImpl(MapApplicationConfig())

        assertEquals("pg", config.providerId)
    }

    @Test
    fun `maps configured storage type without case sensitivity`() {
        val config = ApplicationConfigObjectStorageConfigImpl(
            MapApplicationConfig("app.objectStorage.type" to "MINIO"),
        )

        assertEquals("minio", config.providerId)
    }
}
