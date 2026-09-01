package site.addzero.starter.cache

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.starter.database.ApplicationConfigDatabaseConfigSpi

class CacheConfigSpiTest {
    @Test
    fun `缺少 jdbc 地址时缓存 starter 不启用`() {
        val applicationConfig = MapApplicationConfig()
        val databaseConfig = ApplicationConfigDatabaseConfigSpi(applicationConfig)
        val config = ApplicationConfigCacheConfigSpi(applicationConfig, databaseConfig)

        assertEquals(false, config.enabled)
    }

    @Test
    fun `从 Ktor 配置映射缓存清理周期`() {
        val applicationConfig = MapApplicationConfig(
            "app.database.jdbcUrl" to "jdbc:postgresql://localhost:5432/application_test",
            "app.database.username" to "postgres",
            "app.database.password" to "postgres",
            "app.cache.cleanupSchedule" to "0 30 * * * 480o",
        )
        val databaseConfig = ApplicationConfigDatabaseConfigSpi(applicationConfig)
        val config = ApplicationConfigCacheConfigSpi(applicationConfig, databaseConfig)

        assertEquals(true, config.enabled)
        assertEquals("0 30 * * * 480o", config.cleanupSchedule)
    }
}
