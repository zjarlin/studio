package site.addzero.starter.cache

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class CacheMigrationResourceTest {
    @Test
    fun `缓存 starter 包含 Flyway 表结构资源`() {
        val sql = requireNotNull(javaClass.classLoader.getResourceAsStream(CACHE_MIGRATION_PATH)) {
            "缺少缓存 Flyway 迁移: $CACHE_MIGRATION_PATH"
        }.bufferedReader().use { reader -> reader.readText() }

        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS platform_cache_entry"))
        assertTrue(sql.contains("idx_platform_cache_entry_expires_at"))
    }
}

private const val CACHE_MIGRATION_PATH = "db/migration/V20260730_162500__platform_pg_runtime.sql"
