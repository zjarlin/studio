package site.addzero.starter.cache

import io.ktor.server.config.MapApplicationConfig
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.cache.KeyValueCacheStore
import site.addzero.starter.database.ApplicationConfigDatabaseConfigSpi

class PostgresCacheCleanupScheduledJobTest {
    @Test
    fun `删除 PostgreSQL 过期缓存`() = runBlocking {
        val cacheStore = RecordingCacheStore()
        val applicationConfig = MapApplicationConfig()
        val databaseConfig = ApplicationConfigDatabaseConfigSpi(applicationConfig)
        val config = ApplicationConfigCacheConfigSpi(applicationConfig, databaseConfig)

        PostgresCacheCleanupScheduledJob(cacheStore, config).execute()

        assertEquals(1, cacheStore.cleanupCount)
    }
}

private class RecordingCacheStore : KeyValueCacheStore {
    var cleanupCount: Int = 0

    override fun set(namespace: String, key: String, value: String, expiresInSeconds: Long) = Unit

    override fun get(namespace: String, key: String): String? = null

    override fun exists(namespace: String, key: String): Boolean = false

    override fun delete(namespace: String, key: String) = Unit

    override fun increment(namespace: String, key: String, amount: Long): Long = amount

    override fun expire(namespace: String, key: String, expiresInSeconds: Long) = Unit

    override fun deleteExpired(): Int {
        cleanupCount += 1
        return 0
    }
}
